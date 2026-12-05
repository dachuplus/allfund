#!/usr/bin/env python3
"""按东方财富主列表接口原值修正 fund_scores 分类（2026-12-05 一次性数据订正）。

背景：旧脚本用关键词 map_type() 猜分类，把「指数型-股票」猜成股票型、
「QDII-混合偏股」猜成 QDII、「指数型-海外股票」猜成 QDII 等，导致 t0 与
t1_tt 前缀矛盾、promote L1 分类校验反复误拒切换。

用户 2026-12-05 明确：所有产品一律采用接口抓到的分类（截图确认
「指数型-海外股票」「QDII-混合偏股」都是接口现成原值，无需自造映射）。
因此本脚本不再保留任何白名单/例外：只要接口有分类且库里 t0 或 t1_tt
与接口原值不一致，就一并修正。接口无分类的行（新发/无匹配）保持不动。

铁律（与 promote_staging.py 一致）：
  1. 先只读体检 → 写 staging 表 fund_class_fix_staging → 校验条目数/口径 →
     分批 UPDATE 生产（每批 2000，主键 c 精确匹配，绝不整表 UPDATE）。
  2. 单写库：本脚本须在调度中心空闲窗口执行，不与夜间写库任务并发。

用法（必须用带 psycopg2 的 python）：
  PY=/Users/maoshanbo/.workbuddy/binaries/python/envs/default/bin/python3
  $PY scripts/fix_fund_t0_from_interface.py --dry-run   # 只体检+写 staging，不碰生产
  $PY scripts/fix_fund_t0_from_interface.py --apply     # 校验 staging 后分批写生产
"""
import os
import sys
import json
import re
import subprocess
import argparse

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR)


def load_env():
    env = {}
    for fn in ('.env.local', '.env'):
        p = os.path.join(ROOT, fn)
        if not os.path.exists(p):
            continue
        for line in open(p, encoding='utf-8'):
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            env.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    return env


ENV = load_env()
# _db.run_sql 从 os.environ 读 SUPABASE_DB_URL / SUPABASE_PAT；把 .env.local 注入进程环境
# （setdefault 不覆盖 shell 已有的真实环境变量）。
for _k, _v in ENV.items():
    os.environ.setdefault(_k, _v)
ANON = os.environ.get('VITE_SUPABASE_ANON_KEY') or ENV.get('VITE_SUPABASE_ANON_KEY', '')
REST = 'https://tqhtegazxykkqfcpejky.supabase.co/rest/v1'
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36'
MASTER_URL = 'https://fund.eastmoney.com/js/fundcode_search.js'
STAGING = 'public.fund_class_fix_staging'


def sql(query, timeout=300):
    """统一走项目 _db.run_sql（DB URL 直连优先，回退 Management API，自带 statement_timeout）。"""
    sys.path.insert(0, SCRIPT_DIR)
    from _db import run_sql
    return run_sql(query, timeout=timeout)


def rest_select(path):
    r = subprocess.run([
        'curl', '-sG', REST + path,
        '-H', f'apikey: {ANON}', '-H', f'Authorization: Bearer {ANON}',
    ], capture_output=True, text=True)
    try:
        return json.loads(r.stdout)
    except Exception:
        return []


def fetch_truth():
    """主列表接口 code -> (t0, t1_tt)。t0=split('-')[0]，t1_tt=接口 type 原值。

    用户 2026-12-05 确认：接口分类即权威，含「指数型-海外股票」「QDII-混合偏股」
    等，不再按关键词二次归类。
    """
    r = subprocess.run([
        'curl', '-s', '--max-time', '40',
        '-H', f'User-Agent: {UA}', '-H', 'Referer: https://fund.eastmoney.com/', MASTER_URL,
    ], capture_output=True, text=True)
    m = re.search(r'var r\s*=\s*(\[.*\]);', r.stdout, re.S)
    if not m:
        sys.exit('主列表拉取/解析失败，终止（不改任何数据）')
    raw = json.loads(m.group(1))
    truth = {}
    for row in raw:
        code = str(row[0]).strip()
        full = str(row[3] if len(row) > 3 else '').strip()
        truth[code] = (full.split('-')[0], full) if full else ('', '')
    return truth


def fetch_all_funds():
    out, last = [], ''
    while True:
        p = '/fund_scores?select=c,n,t0,t1_tt&order=c&limit=1000'
        if last:
            p += f'&c=gt.{last}'
        d = rest_select(p)
        if not isinstance(d, list) or not d:
            break
        out += d
        last = d[-1]['c']
        if len(d) < 1000:
            break
    return out


def esc(s):
    return str(s or '').replace("'", "''")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true', help='只体检+写 staging，不写生产')
    ap.add_argument('--apply', action='store_true', help='校验 staging 后分批写生产')
    ap.add_argument('--batch-size', type=int, default=2000)
    args = ap.parse_args()
    if not args.dry_run and not args.apply:
        ap.error('必须指定 --dry-run 或 --apply')

    print('[1/4] 拉取主列表接口权威分类...', flush=True)
    truth = fetch_truth()
    print(f'  接口映射 {len(truth)} 只', flush=True)

    print('[2/4] 全库只读体检...', flush=True)
    rows = fetch_all_funds()
    print(f'  全库 {len(rows)} 只', flush=True)
    fixes = []
    from collections import Counter
    dist = Counter()
    for r in rows:
        c = r['c']
        code = c[:-3] if c.endswith('.OF') else c
        wt0, wt1 = truth.get(code, ('', ''))
        have_t0 = (r.get('t0') or '').strip()
        have_t1 = (r.get('t1_tt') or '').strip()
        # 接口无分类：新发/无匹配，保留原值不动
        if not wt0 or not wt1:
            continue
        if have_t0 == wt0 and have_t1 == wt1:
            continue
        dist[(have_t0, wt0)] += 1
        fixes.append({'c': c, 'n': r.get('n'), 'have_t0': have_t0, 'want_t0': wt0,
                      'have_t1_tt': have_t1, 'want_t1_tt': wt1})
    print(f'  待修正 {len(fixes)} 只（t0 变化分布）：{dict(dist)}', flush=True)
    t1_diff = sum(1 for x in fixes if x['have_t1_tt'] != x['want_t1_tt'])
    print(f'  其中 t1_tt 也需修正 {t1_diff} 只', flush=True)
    if not fixes:
        print('  无待修正项，退出。', flush=True)
        return

    print('[3/4] 写 staging 表（仅 dry-run 也写，留审计痕迹）...', flush=True)
    sql(f'CREATE TABLE IF NOT EXISTS {STAGING} ('
        'c text PRIMARY KEY, n text, have_t0 text, want_t0 text, '
        'have_t1_tt text, want_t1_tt text, created_at timestamptz DEFAULT now())')
    sql(f'TRUNCATE {STAGING}')
    for i in range(0, len(fixes), 500):
        batch = fixes[i:i + 500]
        vals = ','.join(
            f"('{esc(x['c'])}','{esc(x['n'])}','{esc(x['have_t0'])}','{esc(x['want_t0'])}',"
            f"'{esc(x['have_t1_tt'])}','{esc(x['want_t1_tt'])}')"
            for x in batch
        )
        sql(f'INSERT INTO {STAGING} (c,n,have_t0,want_t0,have_t1_tt,want_t1_tt) VALUES {vals} '
            'ON CONFLICT (c) DO NOTHING')
    cnt = sql(f'SELECT count(*) AS n FROM {STAGING}')
    staged_n = cnt[0].get('n') if isinstance(cnt, list) and cnt else None
    print(f'  staging 行数 {staged_n}', flush=True)
    if staged_n != len(fixes):
        sys.exit(f'  staging 校验失败：{staged_n} != {len(fixes)}，拒绝写生产')

    if args.dry_run:
        print('\n✅ DRY-RUN 完成：staging 已就绪，未写生产。', flush=True)
        return

    print('[4/4] 校验通过，分批 UPDATE 生产（主键 c 精确匹配）...', flush=True)
    codes = [x['c'] for x in fixes]
    done = 0
    for i in range(0, len(codes), args.batch_size):
        batch = codes[i:i + args.batch_size]
        in_list = ','.join(f"'{esc(c)}'" for c in batch)
        # 用 staging 做真源，逐行取目标值，避免二次拼装出错
        # IS NOT DISTINCT FROM：生产 t1_tt 存在 NULL（实测 1 只），普通 = 在 NULL 上恒 false
        # 会让这些行漏更新；且 verify 的 <> 对 NULL 也返回 NULL 不计入统计，形成静默失败。
        upd = (
            f'UPDATE public.fund_scores f SET t0 = s.want_t0, t1_tt = s.want_t1_tt '
            f'FROM {STAGING} s WHERE f.c = s.c AND s.c IN ({in_list}) '
            f'AND f.t0 IS NOT DISTINCT FROM s.have_t0 '
            f'AND f.t1_tt IS NOT DISTINCT FROM s.have_t1_tt'
        )
        sql(upd)
        done += len(batch)
        print(f'  ✓ 已处理 {done}/{len(codes)}', flush=True)

    # 复核：staging 中所有 c 的 t0/t1_tt 应等于接口原值
    verify = sql(
        f'SELECT count(*) AS bad FROM public.fund_scores f JOIN {STAGING} s ON f.c=s.c '
        f'WHERE f.t0 IS DISTINCT FROM s.want_t0 OR f.t1_tt IS DISTINCT FROM s.want_t1_tt'
    )
    bad = verify[0].get('bad') if isinstance(verify, list) and verify else None
    print(f'\n复核：仍不一致 {bad} 只', flush=True)
    if bad:
        sys.exit('  复核未通过，请人工检查（生产已部分更新，staging 保留供回滚参考）')
    print(f'✅ 完成：{len(fixes)} 只 t0/t1_tt 已按接口原值修正，未改其它字段。', flush=True)


if __name__ == '__main__':
    main()
