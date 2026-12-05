#!/usr/bin/env python3
"""
promote_staging.py — 校验 fund_scores_staging 并原子切换到生产 fund_scores

设计目标（解决"夜跑 TRUNCATE 清空生产表"的回归 + "灾难性丢失"误报）：
  1. 抓取/计算全程写入【临时表】fund_scores_staging，绝不触碰生产 fund_scores；
  2. 本脚本在临时表写入完成后做三层校验（均以"数据源全量"为基准，而非上一版生产表）：
       L1 数据拉取数量校验：staging 总量 / 各大类 是否覆盖东方财富全量主列表
                             （场内 ETF/LOF 由 sync_etfs/reconcile 直写，不进 fetch，单独扣除）；
       L2 中间表数据量/质量校验：staging 总数据量、货币型数量、k_all 非空率、等级分布；
       L3 生产表数量校验（切换后）：生产总量是否覆盖数据源全量（允许新发基金超过，只卡缺失）。
  3. 校验通过后，才把临时表原子切到生产 fund_scores，并重建 fund_combined；
  4. 任何一步失败 → 拒绝切换、保留生产数据、从备份恢复，绝不产生空表。

  切换机制（2026-11-28 修正）：由「TRUNCATE 全表 + 全量 INSERT」→
  「DELETE 仅 staging 管理的代码 + INSERT」→【按基础代码分批提交】。
  单批默认 2000 个基础代码（--batch-size / FUND_PROMOTE_BATCH 可调）：每批用一次
  独立小事务完成「删旧格式 + 插 staging 行」，批与批之间释放锁，避免 2.8 万行
  大事务长时间锁表 / 产生海量 WAL 把免费实例打挂；每批失败立即从 _fs_backup
  按相同批次回滚，生产表绝不会因中途失败留下半成品。
  保留生产表中由 sync_etfs/reconcile 直写、不进 staging 的代码（场内 ETF/LOF 等），
  天然避免误删，且使 L3 对得上全量。

  【生产写入串行铁律】调度中心 data-center-orchestrator.yml 用 needs 单链保证：
  上一个任务完整跑完（抓取 → staging → 校验 → 写生产 → 后置刷新）后，才启动下一个
  任务的写库。本脚本只负责自身分批，不与其他写库任务并行。

用法：
  python3 promote_staging.py                 # 校验 + 分批切换
  python3 promote_staging.py --dry-run       # 仅跑三层校验与结构化输出，不切换（安全验证用）
  python3 promote_staging.py --skip-combined # 跳过 fund_combined 重建
  python3 promote_staging.py --batch-size 1000  # 指定每批基础代码数
（需 SUPABASE_MGMT_TOKEN 环境变量；CI 中自动注入）
"""
import os
import sys
import json
import time
import subprocess
import argparse
import re

MGMT_TOKEN = os.environ.get('SUPABASE_MGMT_TOKEN') or os.environ.get('SUPABASE_PAT')
if not MGMT_TOKEN:
    sys.exit('请设置环境变量 SUPABASE_MGMT_TOKEN（Supabase Personal Access Token）')
MGMT_API = 'https://api.supabase.com/v1/projects/tqhtegazxykkqfcpejky/database/query'

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

# fund_scores 全部数据列（不含 id，切换时由生产表自增生成）
PROMOTE_COLS = (
    'c,n,t0,t1,t1_tt,sg,daily_change,company,fund_scale,fund_scale_prev,fund_scale_growth,manage_fee,fund_manager,'
    'share_scale,custody_fee,sale_fee,found_date,ytd,r0w,r1m,r3m,r6m,r1y,r2y,r3y,r5y,'
    'r7y,r10y,return_all,dd1y,dd2y,dd3y,dd5y,sr1y,sr2y,sr3y,sr5y,'
    'k0w,k1m,k3m,k6m,k1,k2,k3,k5,k_all,score_grade,'
    'stock_pct,bond_pct,cash_pct,inst_hold_pct,indiv_hold_pct,internal_hold_pct'
)

# 数据源全量主列表（东方财富，权威全集口径，reconcile 同源）
MASTER_URL = 'https://fund.eastmoney.com/js/fundcode_search.js'
UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36')

CANON_CATS = ['股票型', '混合型', '债券型', '指数型', 'FOF', 'QDII', '货币型']


def pg(sql, timeout=300):
    from _db import run_sql as _db_run_sql
    return _db_run_sql(sql, timeout=timeout)


# ── 分批写生产（2026-11-28）────────────────────────────────────────────────
def _sql_in(values):
    """把基础代码列表拼成安全的 SQL IN 字面量（代码均为数字，仍做转义兜底）。"""
    return ','.join("'" + str(v).replace("'", "''") + "'" for v in values)


def _batches(seq, size):
    for i in range(0, len(seq), size):
        yield seq[i:i + size]


def restore_from_backup(codes, batch_size):
    """按批次从 _fs_backup 回滚生产表里 staging 管理的代码，不 TRUNCATE 整表。"""
    cols = PROMOTE_COLS
    for idx, chunk in enumerate(_batches(codes, batch_size), 1):
        ins = _sql_in(chunk)
        pg(f"DELETE FROM fund_scores WHERE split_part(c,'.',1) IN ({ins}); "
           f"INSERT INTO fund_scores ({cols}) SELECT {cols} FROM _fs_backup "
           f"WHERE split_part(c,'.',1) IN ({ins});", timeout=300)
        if idx % 10 == 0:
            print(f'  · 回滚进度 {idx} 批', flush=True)


def get_t0_counts(table):
    rows = pg(f"SELECT t0, count(*) AS cnt FROM {table} WHERE t0 IS NOT NULL GROUP BY t0")
    return {r['t0']: r['cnt'] for r in rows}


# ── 结构化输出收集 ──────────────────────────────────────────────────────────
RESULTS = {'block': [], 'warn': [], 'pass': [], 'info': []}


def check(cond, msg, layer=None):
    """阻塞级校验：失败记入 block，成功记入 pass。返回 cond。"""
    tag = f'[{layer}] ' if layer else ''
    if not cond:
        print(f'  ❌ {tag}{msg}', flush=True)
        RESULTS['block'].append(f'{tag}{msg}')
        return False
    print(f'  ✅ {tag}{msg}', flush=True)
    RESULTS['pass'].append(f'{tag}{msg}')
    return True


def warn(msg, layer=None):
    tag = f'[{layer}] ' if layer else ''
    print(f'  ⚠️  {tag}{msg}', flush=True)
    RESULTS['warn'].append(f'{tag}{msg}')


def info(msg):
    print(f'  · {msg}', flush=True)
    RESULTS['info'].append(msg)


# ── 数据源全量口径 ───────────────────────────────────────────────────────────
def is_on_exchange(code):
    """场内基金（ETF/LOF/封闭）：沪市 5xxxxx、深市 15xxxx/16xxxx。其余为场外。"""
    if not code or len(code) != 6 or not code.isdigit():
        return False
    return code.startswith('5') or code.startswith('15') or code.startswith('16')


def map_type(mt):
    """主列表 type 字段 → (t0一级, t1二级, t1_tt展示)。

    2026-12-05 修正：东财主列表 type 已是规范的「一级-二级」结构（如
    「指数型-股票」「混合型-灵活」「QDII-混合偏股」），一级就是 split('-')[0]。
    旧版按关键词 if '股票' in t / if '指数' in t 猜测，且把「股票」判断放在
    「指数」之前，导致「指数型-股票」被误判成股票型——L1 分类基准错乱、
    promote 反复误拒切换。现统一以接口原值为唯一真相，不再自造映射。"""
    t = (mt or '').strip()
    if not t:
        return ('', '', '')
    base = t.split('-')[0]
    return (base, t, t)


def fetch_master_raw():
    """拉取东方财富全量主列表，返回原始二维数组；失败返回 None。"""
    for attempt in range(1, 4):
        try:
            r = subprocess.run(
                ['curl', '-s', '--max-time', '40', '-H', f'User-Agent: {UA}',
                 '-H', 'Referer: https://fund.eastmoney.com/', MASTER_URL],
                capture_output=True, text=True, timeout=50)
            txt = r.stdout
            m = re.search(r'var r\s*=\s*(\[.*\]);', txt, re.S)
            if not m:
                print(f'  [warn] 主列表解析失败（第{attempt}/3 次），重试', flush=True)
                time.sleep(3)
                continue
            return json.loads(m.group(1))
        except Exception as e:
            print(f'  [warn] 主列表拉取异常（第{attempt}/3 次）: {e}', flush=True)
            time.sleep(3)
    return None


def get_universe():
    """返回权威全集口径：total / on_exchange / per_cat(7大类) / fetch_managed。
    场内(on_exchange)由 sync_etfs/reconcile 直写、不进 fetch，从 fetch 应覆盖的全集中扣除。"""
    raw = fetch_master_raw()
    if not raw:
        print('  ⚠️  主列表拉取失败，使用兜底常量（校验放宽，请关注数据源连通性）', flush=True)
        return {'total': 28210, 'on_exchange': 0, 'per_cat': {}, 'fetch_managed': 27000, 'fallback': True}
    total = len(raw)
    on_exchange = 0
    per_cat = {}
    for row in raw:
        code = str(row[0]).strip() if row and len(row) > 0 else ''
        # 东财 fundcode_search.js 行格式：[code, pinyin_abbr, name, type, pinyin_full]
        mtype = row[3] if row and len(row) > 3 else ''
        if is_on_exchange(code):
            on_exchange += 1
            continue
        base = map_type(mtype)[0]
        if base in CANON_CATS:
            per_cat[base] = per_cat.get(base, 0) + 1
    fetch_managed = total - on_exchange
    return {'total': total, 'on_exchange': on_exchange, 'per_cat': per_cat,
            'fetch_managed': fetch_managed, 'fallback': False}


def print_summary():
    print('\n' + '=' * 64, flush=True)
    if RESULTS['block']:
        verdict = '❌ 校验失败 · 已拒绝切换，生产 fund_scores 保持不变'
    else:
        verdict = '✅ 全部校验通过 · 允许切换'
    print(f'  校验结论：{verdict}', flush=True)
    if RESULTS['block']:
        print(f'  ── 阻塞项 ({len(RESULTS["block"])}) ──', flush=True)
        for b in RESULTS['block']:
            print(f'     • {b}', flush=True)
    if RESULTS['warn']:
        print(f'  ── 警告 ({len(RESULTS["warn"])}，已放行) ──', flush=True)
        for w in RESULTS['warn']:
            print(f'     • {w}', flush=True)
    if RESULTS['pass']:
        print(f'  ── 通过 ({len(RESULTS["pass"])}) ──', flush=True)
        for p in RESULTS['pass']:
            print(f'     • {p}', flush=True)
    print('=' * 64, flush=True)


def main():
    parser = argparse.ArgumentParser(description='校验并原子切换 fund_scores_staging → fund_scores')
    parser.add_argument('--skip-combined', action='store_true',
                        help='跳过 fund_combined 重建（仅切换 fund_scores）')
    parser.add_argument('--force-combined', action='store_true',
                        help='忽略覆盖率守卫，强制重建 fund_combined（手动全量刷新用）')
    parser.add_argument('--dry-run', action='store_true',
                        help='仅跑三层校验与结构化输出，不执行切换（安全验证用）')
    parser.add_argument('--batch-size', type=int,
                        default=int(os.environ.get('FUND_PROMOTE_BATCH', '2000')),
                        help='每批写生产的基础代码数（默认 2000，越大越快但锁越久）')
    args = parser.parse_args()
    if args.batch_size < 1 or args.batch_size > 10000:
        sys.exit('--batch-size 必须在 1~10000 之间')
    BATCH = args.batch_size

    print('=' * 64, flush=True)
    print(f' 校验并分批切换 fund_scores_staging → fund_scores（每批 {BATCH} 个基础代码）', flush=True)
    if args.dry_run:
        print('  模式：--dry-run（不切换，仅校验）', flush=True)
    print('=' * 64, flush=True)

    # ── 0. 前置检查：staging 是否存在且有数据 ─────────────────────────────
    print('\n[0] 前置检查', flush=True)
    try:
        st = pg("SELECT to_regclass('fund_scores_staging') AS t")
    except Exception as e:
        print(f'  [ERR] 无法访问数据库: {e}', flush=True)
        sys.exit(1)
    staging_table = st[0]['t'] if st and len(st) > 0 else None
    if not staging_table:
        print('  ✗ fund_scores_staging 不存在，请先运行 import_via_rest.py --staging', flush=True)
        sys.exit(1)

    # 0a. 归一化 staging.t0 → 天天 7 大类命名
    print('\n[0a] 归一化 fund_scores_staging.t0 → 天天 7 大类命名', flush=True)
    pg("""UPDATE fund_scores_staging
        SET t0 = CASE
            WHEN t0 IN ('QDII', 'QDII基金') OR t1_tt LIKE '%QDII%' OR t1_tt LIKE '%海外%' THEN 'QDII'
            WHEN t1_tt LIKE '指数型%' THEN '指数型'
            WHEN t1_tt IS NOT NULL THEN split_part(t1_tt, '-', 1)
            ELSE t0 END
        WHERE t0 IS DISTINCT FROM (
            CASE WHEN t0 IN ('QDII', 'QDII基金') OR t1_tt LIKE '%QDII%' OR t1_tt LIKE '%海外%' THEN 'QDII'
                 WHEN t1_tt LIKE '指数型%' THEN '指数型'
                 WHEN t1_tt IS NOT NULL THEN split_part(t1_tt, '-', 1)
                 ELSE t0 END
        )""")
    print('  ✓ staging.t0 已归一化', flush=True)

    # 0b. 【最高风控：分类不可漂移】以生产表既有分类为准回钉 staging 分类
    print('\n[0b] 分类回钉（防漂移）：以生产表既有分类覆盖 staging 同代码分类', flush=True)
    drift = pg("""SELECT s.t0 AS staging_t0, p.t0 AS prod_t0, count(*) AS n
                  FROM fund_scores_staging s JOIN fund_scores p ON s.c = p.c
                  WHERE s.t0 IS DISTINCT FROM p.t0
                  GROUP BY s.t0, p.t0 ORDER BY n DESC""")
    if drift:
        print('  ⚠️  检测到分类漂移（已被回钉消除），明细：', flush=True)
        for d in drift:
            print(f'     staging[{d["staging_t0"]}] → 生产[{d["prod_t0"]}]: {d["n"]} 只', flush=True)
        pg("""UPDATE fund_scores_staging s
              SET t0 = p.t0
              FROM fund_scores p
              WHERE s.c = p.c AND s.t0 IS DISTINCT FROM p.t0""")
        print(f'  ✓ 已回钉 {sum(d["n"] for d in drift)} 只基金分类（消除漂移）', flush=True)
    else:
        print('  ✓ 无分类漂移', flush=True)

    # 0b-2. 指数基金子类归一化证据（仅诊断，不影响流程）
    try:
        idx = pg("""SELECT count(*) AS n FROM fund_scores_staging WHERE t1_tt LIKE '指数型-%'""")[0]['n']
        if idx:
            print(f'  ⓘ 指数基金子类归一化: staging 共 {idx} 只 t1_tt=指数型-*（正常子类重分类，非真实类型变更）', flush=True)
    except Exception as e:
        print(f'  [WARN] 指数子类诊断失败（不影响切换）: {e}', flush=True)

    staging_counts = get_t0_counts('fund_scores_staging')
    staging_total = sum(staging_counts.values())
    prod_counts = get_t0_counts('fund_scores')
    prod_total = sum(prod_counts.values())

    print(f'  staging 总数: {staging_total}，生产总数: {prod_total}', flush=True)
    print(f'  staging t0 分布: {staging_counts}', flush=True)
    print(f'  prod    t0 分布: {prod_counts}', flush=True)

    # 拉取数据源全量口径（L1 基准 + 页面接口总量展示；L3 回滚护栏见切换后）
    print('\n[U] 拉取东方财富全量主列表（数据源全量基准）', flush=True)
    uni = get_universe()
    U = uni['total']
    oe = uni['on_exchange']
    per_cat = uni['per_cat']
    fm = uni['fetch_managed']
    # fetch 责任全集 = 主列表 7 大类期望之和（不含场内 ETF/LOF，也不含主列表里"其他场外"
    # 如商品/Reits/定开/保本等——这些不在 fetch_and_import_funds 的 5 大类中，由 reconcile 回填）。
    fetch_universe = sum(per_cat.values()) if per_cat else (fm if not uni['fallback'] else 27000)
    if uni['fallback']:
        warn('主列表拉取失败，使用兜底常量（L1/L3 校验放宽）', 'U')
    print(f'  数据源全量 U={U}（场内 {oe} 只由 sync_etfs/reconcile 直写、不进 fetch）', flush=True)
    print(f'  fetch 责任全集(主列表 7 大类之和) = {fetch_universe}', flush=True)
    if per_cat:
        print(f'  主列表各大类期望数: {per_cat}', flush=True)

    ok = True

    # ── Layer 1：数据拉取数量校验（基准=数据源全量主列表）────────────────────
    # 2026-12-05 重写（用户明确要求）：「抓完数据落中间表，核对的是中间表和数据源
    # 是否一致、确认抓完；然后写生产即可，不用核对中间表和生产的对应关系——基金
    # 每天有清盘/新发，数量本就不同。」因此：
    #   1) 抓取脚本 fetch_and_import_funds.py 已在写入 staging 前做过「实际 vs 上游
    #      声明数」的 1.5 完整性校验，未拉满直接 sys.exit、根本不会产出 staging。
    #      这是唯一权威的「抓全了没」校验，promote 不再重复用主列表静态总数卡总量。
    #   2) promote 这层只保留 staging 基本体量兜底（防止空表/半表误切），以及
    #      staging 与主列表的「分类口径一致性」（两侧都用 split('-')[0]，同口径）。
    # 总量参考仍打印，但 86% 这类口径差异不再阻断切换。
    print('\n[Layer 1] 数据拉取数量校验（基准=数据源全量主列表）', flush=True)
    cov = staging_total / fetch_universe if fetch_universe else 0
    print(f'  staging 总量 {staging_total} / 主列表 7 类 {fetch_universe} = {cov*100:.1f}%'
          f'（抓取完整性由 fetch_and_import_funds.py 的「实际 vs 声明」校验把关，此处仅参考）', flush=True)
    ok &= check(staging_total >= 19000,
                f'staging 基本体量兜底 (>=19000): {staging_total}', 'L1')
    # 逐大类对比用新口径（split('-')[0]，与 staging 的 t0 同源）。
    # 只拦截「灾难性缺失」(<50%)：那意味着某一大类整批没抓到，是真事故；
    # 50%~95% 的差额来自新发未进 staging、reconcile 回填的非本脚本分类等，仅告警。
    for cat in CANON_CATS:
        sc = staging_counts.get(cat, 0)
        exp = per_cat.get(cat, 0)
        if exp == 0:
            continue
        ratio = sc / exp if exp else 0
        if sc < exp * 0.50:
            ok &= check(False,
                        f'分类[{cat}] 灾难性缺失: staging {sc} < 50%×主列表 {exp}（实际 {ratio*100:.1f}%）', 'L1')
        elif sc < exp * 0.95:
            warn(f'分类[{cat}] 部分覆盖 ({ratio*100:.1f}%)，新发/回填差异，抓取已确认拉满则不阻断', 'L1')
        else:
            print(f'  ✅ [L1] 分类[{cat}] 充足 ({ratio*100:.1f}%)，与主列表一致', flush=True)

    # 场内覆盖（非阻塞）：staging 内场内 ETF/LOF 数 vs 主列表场内数
    # 场内基金现已并入主拉取（fetch_etf_full），staging 应覆盖主列表场内全集；
    # 仅作监测展示，偏低仅警告不阻断切换。
    try:
        oe_staging = pg("SELECT count(*) AS cnt FROM fund_scores_staging WHERE c NOT LIKE '%.OF'")[0]['cnt']
        if oe > 0:
            oer = oe_staging / oe if oe else 0
            if oer < 0.80:
                warn(f'场内 ETF/LOF 覆盖偏低 ({oer*100:.1f}%): staging 场内 {oe_staging} / 主列表场内 {oe}（已并入主拉取，请检查拉取）', 'L1')
            else:
                info(f'场内 ETF/LOF 已并入主拉取: staging 场内 {oe_staging} / 主列表场内 {oe} ({oer*100:.1f}%)')
    except Exception as e:
        info(f'场内覆盖统计跳过: {e}')

    # ── Layer 2：中间表(staging)数据量与评分质量校验 ────────────────────────
    print('\n[Layer 2] 中间表(staging)数据量与评分质量校验', flush=True)
    ok &= check(staging_total >= 19000, f'staging 数据量充足 (>=19000): {staging_total}', 'L2')

    hb_staging = staging_counts.get('货币型', 0)
    ok &= check(hb_staging >= 900, f'货币型数量充足 (>=900): {hb_staging}', 'L2')

    kall = pg("SELECT count(*) AS tot, count(k_all) AS scored FROM fund_scores_staging")[0]
    kall_rate = (kall['scored'] / kall['tot']) if kall['tot'] else 0
    ok &= check(kall_rate >= 0.90, f'整体 k_all 非空率 >=90%: {kall_rate*100:.1f}% ({kall["scored"]}/{kall["tot"]})', 'L2')

    hb = pg("SELECT count(*) AS tot, count(k_all) AS scored FROM fund_scores_staging WHERE t0='货币型'")[0]
    hb_rate = (hb['scored'] / hb['tot']) if hb['tot'] else 0
    ok &= check(hb['tot'] > 0 and hb_rate >= 0.90,
                f'货币型 k_all 非空率 >=90%: {hb_rate*100:.1f}% ({hb["scored"]}/{hb["tot"]})', 'L2')

    hb_ret = pg("SELECT count(*) AS tot, count(r1y) AS has_ret FROM fund_scores_staging WHERE t0='货币型'")[0]
    ok &= check(hb_ret['has_ret'] >= hb_ret['tot'] * 0.90,
                f'货币型 r1y 阶段收益非空率 >=90%: {hb_ret["has_ret"]}/{hb_ret["tot"]}', 'L2')

    grades = pg("SELECT score_grade, count(*) AS cnt FROM fund_scores_staging GROUP BY score_grade")
    gmap = {r['score_grade']: r['cnt'] for r in grades}
    print(f'  grade 分布: {gmap}', flush=True)
    ok &= check((gmap.get('green', 0) + gmap.get('blue', 0) + gmap.get('orange', 0)) > 0,
                '评分等级分布非空（green/blue/orange 均存在）', 'L2')

    # ── 汇总前置校验结论 ──────────────────────────────────────────────────
    if not ok:
        print_summary()
        print('\n❌ 前置校验（L1/L2）未通过，拒绝切换，生产 fund_scores 保持不变。', flush=True)
        sys.exit(1)

    if args.dry_run:
        print_summary()
        print('\n🔍 DRY-RUN：前置校验通过，跳过实际切换（未改动生产）。', flush=True)
        sys.exit(0)

    print('\n✅ 前置校验通过，开始原子切换...', flush=True)

    # ── 1. 切换前备份当前生产 fund_scores ────────────────────────────────
    print('\n[1] 备份当前生产 fund_scores → _fs_backup', flush=True)
    pg('CREATE TABLE IF NOT EXISTS _fs_backup (LIKE fund_scores INCLUDING ALL)')
    pg('TRUNCATE TABLE _fs_backup')
    backup_codes = [r['code'] for r in pg(
        "SELECT DISTINCT split_part(c,'.',1) AS code FROM fund_scores ORDER BY 1")]
    for idx, chunk in enumerate(_batches(backup_codes, BATCH), 1):
        ins = _sql_in(chunk)
        pg(f"INSERT INTO _fs_backup SELECT * FROM fund_scores "
           f"WHERE split_part(c,'.',1) IN ({ins})", timeout=300)
    backup_n = pg('SELECT count(*) AS cnt FROM _fs_backup')[0]['cnt']
    print(f'  ✓ 备份 {backup_n} 条', flush=True)

    # ── 2. 原子切换：仅替换 staging 管理的代码，保留生产表其他代码 ──────────
    # 2026-10-30 修正：由「TRUNCATE + 全量 INSERT」改为「DELETE 仅 staging 覆盖代码 + INSERT」，
    # 保留场内 ETF/LOF（sync_etfs 直写）、reconcile 回填桩等不进 staging 的代码，天然防误删。
    # 2026-11-09 追加修正：DELETE 改按「基础代码」（剥掉 .OF 后缀）匹配。
    # 起因：canonical_fund_code() 改版后场内基金（5/15/16 开头）以裸 6 位码写入 staging，
    # 而历史生产表还留着同基金的 .OF 旧行；精确 c 匹配删不掉，导致同名两行、评分不同，
    # 前端出现「重复基金」。按基础码删除可同时清掉旧格式残留，且不会误伤不进 staging 的代码。
    print('\n[2] 分批切换 fund_scores ← fund_scores_staging（UPSERT 式：仅替换 staging 管理的代码）', flush=True)
    # 2026-11-28：不再一次 DELETE/INSERT 2.8 万行。按基础代码分批，每批一个小事务；
    # 批间释放锁与连接，避免长事务 + 海量 WAL 把 Supabase 免费实例打挂。
    promo_codes = [r['code'] for r in pg(
        "SELECT DISTINCT split_part(c,'.',1) AS code FROM fund_scores_staging ORDER BY 1")]
    if not promo_codes:
        print('  [ERR] staging 基础代码为空，拒绝切换', flush=True)
        sys.exit(1)
    print(f'  · staging 覆盖 {len(promo_codes)} 个基础代码，分 '
          f'{(len(promo_codes) + BATCH - 1) // BATCH} 批写入（每批 {BATCH}）', flush=True)

    applied = 0
    for idx, chunk in enumerate(_batches(promo_codes, BATCH), 1):
        ins = _sql_in(chunk)
        batch_sql = (
            f"DELETE FROM fund_scores WHERE split_part(c,'.',1) IN ({ins}); "
            f'INSERT INTO fund_scores ({PROMOTE_COLS}) SELECT {PROMOTE_COLS} '
            f"FROM fund_scores_staging WHERE split_part(c,'.',1) IN ({ins});"
        )
        try:
            pg(batch_sql, timeout=300)
        except Exception as e:
            print(f'  [ERR] 第 {idx} 批切换失败: {e}', flush=True)
            print('  按批次从 _fs_backup 回滚已写入的生产行...', flush=True)
            try:
                restore_from_backup(promo_codes, BATCH)
            except Exception as e2:
                print(f'  [FATAL] 回滚失败，需人工从 _fs_backup 恢复: {e2}', flush=True)
            sys.exit(1)
        applied += len(chunk)
        if idx % 5 == 0 or idx == (len(promo_codes) + BATCH - 1) // BATCH:
            print(f'  ✓ 已写 {applied}/{len(promo_codes)} 个基础代码（第 {idx} 批）', flush=True)

    # ── 3. 切换后校验 ────────────────────────────────────────────────────
    new_total = pg('SELECT count(*) AS cnt FROM fund_scores')[0]['cnt']
    # 切换后生产应 = (原生产 − staging 管理代码) + staging ≈ 全量，行数应 ≥ staging 总量
    if new_total < staging_total:
        print(f'  [ERR] 切换后数量异常 (生产 {new_total} < staging {staging_total})，从备份恢复', flush=True)
        restore_from_backup(promo_codes, BATCH)
        sys.exit(1)
    print(f'  ✓ 切换成功，fund_scores 现有 {new_total} 条', flush=True)

    # ── 2.1 代码格式护栏（2026-11-09）──────────────────────────────────────
    # 同一基础代码不允许同时存在「裸 6 位码」与「.OF 后缀」两种格式。上面 DELETE 已按基础码
    # 清理；这里做切换后统计，若仍有历史残留则自动删除旧格式行（不阻断流水线）。
    try:
        dup_fmt = pg("""SELECT count(*) AS cnt FROM (
            SELECT split_part(c,'.',1) code FROM fund_scores GROUP BY 1
            HAVING count(*) FILTER (WHERE c LIKE '%.%') > 0
               AND count(*) FILTER (WHERE c NOT LIKE '%.%') > 0) x""")[0]['cnt']
        if dup_fmt:
            print(f'  [WARN] 仍有 {dup_fmt} 个基础代码并存新旧双格式，清理遗留后缀行', flush=True)
            pg("""DELETE FROM fund_scores s WHERE s.c LIKE '%.%'
                  AND EXISTS (SELECT 1 FROM fund_scores p
                    WHERE p.c = split_part(s.c,'.',1) AND p.n = s.n)""", timeout=300)
        else:
            print('  ✓ 代码格式护栏：无新旧双格式重复', flush=True)
    except Exception as e:
        print(f'  [WARN] 代码格式护栏执行失败（不阻断切换）: {e}', flush=True)

    # ── 2.2 中间刷新已移除（2026-11-28 减负）──────────────────────────────
    # 旧实现在这里刷一次 fund_scores_main，[2.5] 的 apply_fund_tag_funds 内部再刷一次，
    # [2.6] 最终又刷一次 —— 同一晚对 1.5 万行物化视图做 3 次全量重建 + AccessExclusiveLock，
    # 是免费实例的高风险点。[2.2] 之后到 [2.6] 之间没有任何读取该视图的步骤，
    # 中间刷新完全冗余；保留 [2.5] 内部刷新与 [2.6] 最终刷新，数据口径不变。

    # ── Layer 3：切换前后数量校验（基准=切换前生产备份 + staging）──────────
    # 2026-12-04 修正：U（东财主列表）会随数据源扩容单日大幅上涨，新增基金本轮
    # 尚未进入 staging 时不能被当成「切换写丢」。回滚只针对真实丢失：切换后
    # 生产不应少于切换前备份或 staging 的 95%；U 仅作覆盖参考与接口总量展示。
    l3_base = max(backup_n, staging_total)
    print('\n[Layer 3] 生产表数量校验（基准=max(切换前生产备份, staging)）', flush=True)
    ok3 = check(new_total >= l3_base * 0.95,
                f'生产表数量校验: 生产 {new_total} ≥ 95%×{l3_base} ({l3_base*0.95:.0f})', 'L3')
    if U:
        coverage = new_total / U * 100
        cover_note = '通过' if new_total >= U * 0.95 else '提示：数据源扩容/新基金未进本轮 staging，不作为回滚条件'
        print(f'  ⓘ 数据源覆盖参考: {new_total}/{U} = {coverage:.1f}%（{cover_note}）', flush=True)
    if not ok3:
        print('  [ERR] 切换后生产显著少于切换前基线，从备份恢复', flush=True)
        restore_from_backup(promo_codes, BATCH)
        sys.exit(1)

    # 货币型评分确认
    hb_after = pg("SELECT count(*) AS tot, count(k_all) AS scored FROM fund_scores WHERE t0='货币型'")[0]
    print(f'  ✓ 货币型评分: {hb_after["scored"]}/{hb_after["tot"]} 有 k_all', flush=True)

    # ── 2.2 保护配置/规模/持有人列 + 基本信息列：用备份恢复非空值 ─────────
    print('\n[2.2] 保护配置/持有人 6 列 + 基本信息 8 列（COALESCE 备份回填）', flush=True)
    _alloc_cols = ['stock_pct', 'bond_pct', 'cash_pct',
                   'inst_hold_pct', 'indiv_hold_pct', 'internal_hold_pct',
                   'fund_manager', 'manage_fee', 'company',
                   'found_date', 'share_scale', 'custody_fee', 'sale_fee',
                   # 投资风格（2026-11-13）：每周独立流水线写入，不由评分 staging 抓取，
                   # 切换后必须像配置列一样从备份 COALESCE 回填，否则每晚被清成 NULL。
                   'invest_style', 'style_period']
    _set = ', '.join([f'{c} = COALESCE(f.{c}, b.{c})' for c in _alloc_cols])
    # 规模三列（2026-11-29 修正）：权威来源是独立的 refresh_fund_scale_growth.py
    # （pingzhongdata 主体合并口径），每晚在评分之后运行。评分抓取脚本 staging 里也带
    # fund_scale，但那是东财旧口径且明显滞后（实测 17.6672 vs 权威 24.2658），且不含
    # prev/growth。旧版把这三列放进 _alloc_cols 用 COALESCE(f,b) → f 非空就取 staging
    # 旧值，把规模脚本写好的当季规模覆盖掉，而 prev/growth 因 staging 是 NULL 才从备份
    # 保住新值，结果三列口径被拆散（当季旧 + 上季新 + 增长率新 = 增长率对不上规模）。
    # 改为备份优先 COALESCE(b,f)：权威值在切换前生产表（已由规模脚本写好）里，只在
    # 备份缺失（新基金）时才用 staging 值兜底。
    _scale_cols = ['fund_scale', 'fund_scale_prev', 'fund_scale_growth']
    _set += ', ' + ', '.join([f'{c} = COALESCE(b.{c}, f.{c})' for c in _scale_cols])
    try:
        for idx, chunk in enumerate(_batches(promo_codes, BATCH), 1):
            ins = _sql_in(chunk)
            pg(f"UPDATE fund_scores f SET {_set} FROM _fs_backup b "
               f"WHERE f.c = b.c AND split_part(f.c,'.',1) IN ({ins})", timeout=300)
        print('  ✓ 配置类列已用备份保护（分批）', flush=True)
    except Exception as e:
        print(f'  [WARN] 配置类列备份回填失败（不影响评分切换）: {e}', flush=True)

    # ── 2.3 重算异常收益标注 ret_anomaly ─────────────────────────────────
    print('\n[2.3] 重算异常收益标注 ret_anomaly', flush=True)
    try:
        pg("ALTER TABLE fund_scores ADD COLUMN IF NOT EXISTS ret_anomaly boolean NOT NULL DEFAULT false", timeout=120)
        # 这里覆盖的是生产表全部代码（含 staging 不管理的场内 ETF/LOF），保持原口径
        prod_codes = [r['code'] for r in pg(
            "SELECT DISTINCT split_part(c,'.',1) AS code FROM fund_scores ORDER BY 1")]
        for idx, chunk in enumerate(_batches(prod_codes, BATCH), 1):
            ins = _sql_in(chunk)
            pg(f"""UPDATE fund_scores SET ret_anomaly = COALESCE(
                      (r1m > 100) OR (r1m < -60)
                      OR (t0 = '债券型' AND (r1m > 15 OR r3m > 25 OR r6m > 35 OR r1y > 50))
                      OR (r1y > 50 AND r1m IS NOT NULL AND (r1y - r1m) < 10), false)
                  WHERE split_part(c,'.',1) IN ({ins})""", timeout=300)
        _anom = pg("SELECT count(*) AS cnt FROM fund_scores WHERE ret_anomaly")[0]['cnt']
        print(f'  ✓ 异常收益标注完成，当前 {_anom} 只被标记', flush=True)
    except Exception as e:
        print(f'  [WARN] ret_anomaly 重算失败（不影响评分切换）: {e}', flush=True)

    # ── 2.5 重新应用标签（tags）到 fund_scores ──────────────────────────
    # 2026-11-14 架构改造：改调数据库函数 public.apply_fund_tag_funds(false)，
    # 在【单事务 + pg_advisory_xact_lock】内一次性完成 tags / has_concept /
    # has_industry 全量重算与物化视图刷新。标签每日同步调用同一函数
    # （p_from_staging=true），两边写入被同一把事务级锁串行化，
    # 不再依赖「把 cron 错开 21:30」来防止互相清空；事务提交前外部只能看到旧快照。
    # 函数真源 scripts/tag_apply_function.sql，由 sync_tag_funds_full.py 每次运行
    # 幂等创建。若函数尚未部署则回退原分步逻辑，保证评分流水线不被标签侧阻断。
    print('\n[2.5] 重新应用标签到 fund_scores（单事务统一落地）', flush=True)
    tag_fallback_used = False
    try:
        _r = pg('SELECT public.apply_fund_tag_funds(false, false) AS r;', timeout=1200)
        print(f'  ✓ 统一落地函数返回: {_r}', flush=True)
    except Exception as e:
        print(f'  [WARN] 统一落地函数不可用，回退原有分步重贴: {e}', flush=True)
        try:
            pg("ALTER TABLE fund_scores ADD COLUMN IF NOT EXISTS tags text[];", timeout=120)
            # 2026-11-28 减负：回退路径原来 3 条无分批全表 UPDATE（2.8 万行/条），
            # 现按基础代码分小事务执行，口径不变；正常路径仍走统一函数，不会到这里。
            tag_codes = [r['code'] for r in pg(
                "SELECT DISTINCT split_part(c,'.',1) AS code FROM fund_scores ORDER BY 1")]
            for idx, chunk in enumerate(_batches(tag_codes, BATCH), 1):
                ins = _sql_in(chunk)
                pg(f"UPDATE fund_scores SET tags = NULL "
                   f"WHERE split_part(c,'.',1) IN ({ins})", timeout=300)
                pg(f"""UPDATE fund_scores fs
                      SET tags = sub.tags
                      FROM (SELECT fund_code, array_agg(DISTINCT tag_name) AS tags
                            FROM fund_tag_funds GROUP BY fund_code) sub
                      WHERE (fs.c = sub.fund_code OR fs.c = sub.fund_code || '.OF')
                        AND split_part(fs.c,'.',1) IN ({ins})""", timeout=300)
            tagged = pg("SELECT count(*) AS cnt FROM fund_scores WHERE tags IS NOT NULL")[0]['cnt']
            print(f'  ✓ 已为 {tagged} 只基金标记标签', flush=True)
            # 「未分类」按维度判定（2026-11-14）：把「本维度一个标签都没有」固化为布尔列，
            # 供基金评分页概念 / 行业筛选走短查询串（避免把上百个中文标签名拼进 URL，
            # 经同域代理会被 4095 上限拒绝）。tags 刚重新应用完，此处紧接着重算最准确。
            pg("ALTER TABLE fund_scores ADD COLUMN IF NOT EXISTS has_concept boolean;", timeout=120)
            pg("ALTER TABLE fund_scores ADD COLUMN IF NOT EXISTS has_industry boolean;", timeout=120)
            for idx, chunk in enumerate(_batches(tag_codes, BATCH), 1):
                ins = _sql_in(chunk)
                pg(f"""UPDATE fund_scores fs SET
                        has_concept = EXISTS (
                          SELECT 1 FROM unnest(COALESCE(fs.tags, '{{}}'::text[])) x
                          JOIN fund_tags t ON t.name = x WHERE t.tag_type = 'concept'),
                        has_industry = EXISTS (
                          SELECT 1 FROM unnest(COALESCE(fs.tags, '{{}}'::text[])) x
                          JOIN fund_tags t ON t.name = x WHERE t.tag_type = 'industry')
                    WHERE split_part(fs.c,'.',1) IN ({ins})""", timeout=300)
            print('  ✓ 已重算 has_concept / has_industry（分批）', flush=True)
            # 回退路径不走统一函数，物化视图未被刷新，[2.6] 必须补刷一次。
            tag_fallback_used = True
        except Exception as e2:
            print(f'  [WARN] 标签重新应用失败（不影响评分切换）: {e2}', flush=True)
            # 标签写失败但主切换已完成，[2.6] 仍需刷新以同步配置列/投资风格。
            tag_fallback_used = True

    # ── 2.6 物化视图刷新已统一收口到调度中心链尾（2026-11-28）──────────────
    # 以前每个写库任务都各自刷新一次 fund_scores_main（评分 2 次、规模 1 次、
    # 配置 1 次、标签 1 次、投资风格 9 次），同一张视图每夜重建 5 次、周日 14 次。
    # 现在所有写库任务的视图刷新统一由 data-center-orchestrator.yml 最后一个 job
    # 执行，整链只重建一次；本脚本（含分步回退路径 tag_fallback_used）不再刷新。
    if tag_fallback_used:
        print('  ✓ 回退路径完成；物化视图由调度中心链尾统一刷新', flush=True)

    # ── 2.9 覆盖率守卫：季度评分刷新完整性 ──────────────────────────────
    print('\n[2.9] 季度评分覆盖率守卫（防 fund_combined 半成品污染）', flush=True)
    cov = pg("""SELECT
        (SELECT count(*) FROM fund_scores) AS tot,
        (SELECT count(*) FROM fund_quarterly_scores WHERE quarterly_data IS NOT NULL) AS covered,
        (SELECT count(*) FROM fund_quarterly_scores WHERE updated_at >= now() - interval '24 hours') AS fresh
    """)[0]
    total_c = cov['tot'] or 0
    covered_rate = (cov['covered'] / total_c) if total_c else 0
    fresh_rate = (cov['fresh'] / total_c) if total_c else 0
    print(f'  覆盖率(有季度数据): {covered_rate*100:.1f}% ({cov["covered"]}/{total_c})')
    print(f'  新鲜度(近24h刷新): {fresh_rate*100:.1f}% ({cov["fresh"]}/{total_c})')
    skip_combined = args.skip_combined
    if fresh_rate < 0.80 and not args.force_combined:
        print(f'  ⚠️  季度评分新鲜度 {fresh_rate*100:.1f}% < 80%，跳过 fund_combined 重建（防污染）', flush=True)
        print(f'    fund_combined 保留上一轮完整状态，下一轮补齐后自动重建。', flush=True)
        skip_combined = True
    elif args.force_combined:
        print('  [--force-combined] 已强制重建（忽略新鲜度守卫）', flush=True)

    # ── 3. 重建 fund_combined ──────────────────────────────────────────
    if not skip_combined:
        print('\n[3] 重建 fund_combined（复用 sync_fund_combined_scores.py）', flush=True)
        rc = subprocess.run(
            [sys.executable, os.path.join(SCRIPT_DIR, 'sync_fund_combined_scores.py')],
            cwd=SCRIPT_DIR
        ).returncode
        if rc != 0:
            print(f'  [WARN] fund_combined 同步返回非零 ({rc})，但 fund_scores 已切换成功', flush=True)
    else:
        print('\n[3] 跳过 fund_combined 重建（--skip-combined）', flush=True)

    # ── 3.5 更新 fund_scores_meta 时间戳 + 接口全量 ──────────────────────
    # interface_total = 东方财富全量主列表总量（数据源包含的全部基金），供基金评分页
    # 说明行展示「接口包含的基金总量」；total_count = 本平台实际覆盖数（覆盖数量）。
    print('\n[3.5] 更新 fund_scores_meta 时间戳 + 接口全量（页面"更新时间/接口总量"来源）', flush=True)
    try:
        pg("ALTER TABLE fund_scores_meta ADD COLUMN IF NOT EXISTS interface_total integer;")
        pg(f"""INSERT INTO fund_scores_meta (tsq, update_time, total_count, scored_count, interface_total)
              SELECT now(), now()::text, count(*), count(k_all), {int(U)} FROM fund_scores""")
        mm = pg("SELECT tsq, total_count, scored_count, interface_total FROM fund_scores_meta ORDER BY tsq DESC LIMIT 1")[0]
        print(f"  ✓ fund_scores_meta 已更新: tsq={mm['tsq']}, 总数={mm['total_count']}, 已评分={mm['scored_count']}, 接口全量={mm['interface_total']}", flush=True)
    except Exception as e:
        print(f'  [WARN] fund_scores_meta 时间戳更新失败（不影响评分切换）: {e}', flush=True)

    # ── 4. 清理备份 ────────────────────────────────────────────────────
    print('\n[4] 清理备份表 _fs_backup', flush=True)
    pg('DROP TABLE IF EXISTS _fs_backup')
    print('  ✓ 已清理', flush=True)

    print_summary()
    print('\n✅ 切换完成！生产 fund_scores 已更新，fund_combined 已同步。', flush=True)


if __name__ == '__main__':
    main()
