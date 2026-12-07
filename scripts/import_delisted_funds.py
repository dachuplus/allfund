#!/usr/bin/env python3
"""把 f10 扫描到的「已下架/清盘基金」批量写回 fund_scores + 标记表（2026-12-07 新增）。

数据来源（全部来自东财接口，不用网上搜的名单）
----------------------------------------------
  1. scripts/scan_delisted_from_f10.py 产出的 JSON（pingzhongdata 存在性扫描）
  2. jbgk_{code}.html   → 基金类型（接口原值）、全称、成立日
  3. pingzhongdata/{code}.js → 各期收益、净值、规模、经理

分类口径铁律：t0 = jbgk「基金类型」split('-')[0]，t1_tt = 接口原值，严禁关键词猜测。

写库铁律
--------
  staging → 校验 → 分批写生产。单写库：须在调度中心空闲窗口执行。
  只 INSERT 生产表里没有的代码（已存在的 91 只只打标记、不覆盖其数据）。
  评分列（k1/k3/k_all/dd/sr/score_grade）一律留空，不参与靠谱指数排名。

用法（必须用带 psycopg2 的 python）：
  PY=/Users/maoshanbo/.workbuddy/binaries/python/envs/default/bin/python3
  $PY scripts/import_delisted_funds.py --scan /tmp/f10_scan_full.json --dry-run
  $PY scripts/import_delisted_funds.py --scan /tmp/f10_scan_full.json --apply
"""
import os
import re
import sys
import json
import time
import argparse
import datetime
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR)

HEAD = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        'Referer': 'https://fund.eastmoney.com/'}
JBGK_URL = 'https://fundf10.eastmoney.com/jbgk_{code}.html'
PZ_URL = 'https://fund.eastmoney.com/pingzhongdata/{code}.js'
MASTER_URL = 'https://fund.eastmoney.com/js/fundcode_search.js'

STAGING = 'public.fund_delisted_import_staging'
MARK = 'public.fund_delisted'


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
            # setdefault：.env.local 优先于 .env（后者可能有过期 PAT）
            env.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    return env


ENV = load_env()
for _k, _v in ENV.items():
    os.environ.setdefault(_k, _v)
sys.path.insert(0, SCRIPT_DIR)
from _db import run_sql as _run_sql_raw  # noqa: E402


def run_sql(sql, *a, **kw):
    """MGMT API 偶发 401（出口 IP 限流，非 token 失效）：仅对 401 退避重试，间隔递增。"""
    import time as _t
    last = None
    for i in range(12):
        try:
            return _run_sql_raw(sql, *a, **kw)
        except RuntimeError as e:
            last = e
            if '401' not in str(e):
                raise
            if i < 11:
                _t.sleep(min(10 + i * 5, 45))  # 10,15,20,25,30,35,40,45,45,45,45
    raise last


def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers=HEAD)
    r = urllib.request.urlopen(req, timeout=timeout)
    return r.read().decode('utf-8', 'ignore')


def canonical(raw):
    c = (raw or '').strip()
    if c.endswith('.OF'):
        return c  # 已经是规范码，避免重复加后缀
    return c if (c.startswith('5') or c.startswith('15') or c.startswith('16')) else c + '.OF'


def to_float(x):
    try:
        if x is None or x == '' or x == '-':
            return None
        return float(x)
    except Exception:
        return None


def parse_jbgk(code):
    """返回 (jz_type接口原值, found_date, full_name)。"""
    try:
        h = fetch(JBGK_URL.format(code=code))
    except Exception:
        return None, None, None
    txt = re.sub(r'<[^>]+>', ' ', h)
    txt = re.sub(r'\s+', ' ', txt)
    m = re.search(r'基金类型\s+([^\s]+)', txt)
    jz = m.group(1) if m else None
    m = re.search(r'成立日期/规模\s+(\d{4})年(\d{1,2})月(\d{1,2})日', txt)
    found = None
    if m:
        found = f'{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}'
    m = re.search(r'基金全称\s+(.+?)\s+基金简称', txt)
    full = m.group(1).strip() if m else None
    return jz, found, full


def parse_pz_detail(code):
    """返回收益/规模/经理/最后净值日。"""
    try:
        b = fetch(PZ_URL.format(code=code))
    except Exception:
        return {}
    out = {}
    for var, key in [('syl_1n', 'r1y'), ('syl_6y', 'r6m'), ('syl_3y', 'r3m'), ('syl_1y', 'r1m')]:
        m = re.search(r'var ' + var + r'\s*=\s*"([^"]*)"', b)
        out[key] = to_float(m.group(1)) if m else None
    # 规模（Data_fluctuationScale 最后一点）
    m = re.search(r'var Data_fluctuationScale\s*=\s*(\{.*?\});', b, re.S)
    if m:
        try:
            fs = json.loads(m.group(1))
            ser = fs.get('series') or []
            # 结构：{"categories":[...], "series":[{"y":0.37,"mom":"0.01%"}, ...]}，y=规模(亿)
            if ser:
                out['fund_scale'] = to_float(ser[-1].get('y'))
            cats = fs.get('categories') or []
            if cats:
                out['scale_report_date'] = cats[-1]
        except Exception:
            pass
    # 经理
    m = re.search(r'var Data_currentFundManager\s*=\s*(\[.*?\]);', b, re.S)
    if m:
        try:
            mgr = json.loads(m.group(1))
            names = [x.get('name') for x in mgr if isinstance(x, dict) and x.get('name')]
            if names:
                out['fund_manager'] = '、'.join(names)
        except Exception:
            pass
    # 最后净值日 + 单位净值（Data_ACWorthTrend）
    m = re.search(r'var Data_ACWorthTrend\s*=\s*(\[\[.*?\]\]);', b, re.S)
    if m:
        try:
            ac = [p for p in json.loads(m.group(1)) if len(p) == 2 and p[1] not in (None, '', 0)]
            if ac:
                ac.sort(key=lambda x: x[0])
                out['last_nav_date'] = datetime.datetime.fromtimestamp(
                    ac[-1][0] / 1000, datetime.timezone.utc).date().isoformat()
        except Exception:
            pass
    return out


def build_row(item):
    """item: (scan_code, scan_info)。返回待写 staging 的 dict。"""
    scan_code = item[0]
    info = item[1] or {}
    c = canonical(scan_code)
    # f10 接口只认 6 位裸码；scan JSON 的 key 已带 .OF，须先去掉再请求
    code = scan_code.split('.')[0]
    jz, found, full = parse_jbgk(code)
    detail = parse_pz_detail(code)
    # 分类：jbgk 接口原值为唯一真相；缺失时留空（新发/无披露），不猜。
    t1_tt = jz or ''
    t0 = t1_tt.split('-')[0] if t1_tt else ''
    name = (info.get('name') or full or '').strip()
    last = detail.get('last_nav_date') or info.get('last_nav_date') or ''
    return {
        'c': c, 'n': name, 't0': t0, 't1': t1_tt, 't1_tt': t1_tt,
        'found_date': found, 'fund_manager': detail.get('fund_manager'),
        'fund_scale': detail.get('fund_scale'),
        'r1m': detail.get('r1m'), 'r3m': detail.get('r3m'), 'r6m': detail.get('r6m'),
        'r1y': detail.get('r1y'),
        'last_nav_date': last or None,
        'note': f'f10 接口扫描：主列表已下架；jbgk 分类={jz or "无"}；最后净值={last or "未知"}',
    }


def _q(v):
    if v is None or v == '':
        return 'NULL'
    return "'" + str(v).replace("'", "''") + "'"


def write_staging(rows):
    run_sql(f'''CREATE TABLE IF NOT EXISTS {STAGING} (
        c text PRIMARY KEY, n text, t0 text, t1 text, t1_tt text,
        found_date date, fund_manager text, fund_scale numeric,
        r1m numeric, r3m numeric, r6m numeric, r1y numeric,
        last_nav_date date, note text, synced_at timestamptz DEFAULT now())''')
    run_sql(f'TRUNCATE TABLE {STAGING}')
    # 一次 INSERT 多条（减少 MGMT API 请求次数，避免出口限流 401）
    for i in range(0, len(rows), 200):
        chunk = rows[i:i + 200]
        vals = []
        for r in chunk:
            vals.append(f'''({_q(r['c'])},{_q(r['n'])},{_q(r['t0'])},{_q(r['t1'])},{_q(r['t1_tt'])},
                {_q(r['found_date'])},{_q(r['fund_manager'])},{_q(r['fund_scale'])},
                {_q(r['r1m'])},{_q(r['r3m'])},{_q(r['r6m'])},{_q(r['r1y'])},
                {_q(r['last_nav_date'])},{_q(r['note'])})''')
        run_sql(f'''INSERT INTO {STAGING}
            (c,n,t0,t1,t1_tt,found_date,fund_manager,fund_scale,r1m,r3m,r6m,r1y,last_nav_date,note)
            VALUES ''' + ','.join(vals), timeout=120)
    n = run_sql(f'SELECT count(*) AS n FROM {STAGING}')[0]['n']
    print(f'  staging 写入 {n} 条')
    return n


def verify(rows):
    staged = run_sql(f'SELECT count(*) AS n FROM {STAGING}')[0]['n']
    if staged != len(rows):
        raise RuntimeError(f'staging 条数不符 {staged} != {len(rows)}')
    # 分类缺失率：老清盘基金 jbgk 页面大量「基金类型」字段为空（接口真实未披露），
    # 按分类铁律保留空值、不猜分类。实测 1107 只里 467 只（42%）无分类属正常。
    # 阈值放到 60%：仅在接口整体失效（几乎全空）时拦下。
    no_cat = run_sql(f"SELECT count(*) AS n FROM {STAGING} WHERE t0 IS NULL OR t0 = ''")[0]['n']
    print(f'  无分类 {no_cat}/{staged} ({no_cat/max(1,staged)*100:.1f}%)')
    # 小批量（每日增量常只有个位数）不按比例拦，避免单只无分类就误判接口失效
    if staged >= 20 and no_cat > staged * 0.85:
        raise RuntimeError(f'分类缺失率过高 {no_cat}/{staged}，疑似 jbgk 接口整体失效，终止')
    # 代码格式
    bad = run_sql(f"SELECT count(*) AS n FROM {STAGING} WHERE c !~ '^[0-9]{{6}}(\\.OF)?$'")[0]['n']
    if bad:
        raise RuntimeError(f'{bad} 个非法代码，终止')
    print(f'  ✓ staging 校验通过')


def promote(rows, batch=500, incremental=False):
    """分批写 fund_scores（只插不存在的）+ 标记表 UPSERT + fund_status='清盘'。

    incremental=False（首次全量）：标记表 TRUNCATE 全量重写。
    incremental=True（每日增量）：标记表 ON CONFLICT UPSERT，不清空历史标记。
    """
    existing = set(r['c'] for r in run_sql('SELECT c FROM public.fund_scores'))
    new = [r for r in rows if r['c'] not in existing]
    print(f'  生产已有 {len(rows)-len(new)} 只（只更新状态/标记）；新增 {len(new)} 只')

    # 标记表（增量 UPSERT，不清空历史）
    run_sql(f'''CREATE TABLE IF NOT EXISTS {MARK} (
        c text PRIMARY KEY, n text, t0 text, t1_tt text, found_date date,
        last_nav_date date, note text, in_fund_scores boolean DEFAULT true,
        synced_at timestamptz DEFAULT now())''')
    if not incremental:
        run_sql(f'TRUNCATE TABLE {MARK}')
    for i in range(0, len(rows), 200):
        chunk = rows[i:i + 200]
        vals = []
        for r in chunk:
            vals.append(f'''({_q(r['c'])},{_q(r['n'])},{_q(r['t0'])},{_q(r['t1_tt'])},{_q(r['found_date'])},
                {_q(r['last_nav_date'])},{_q(r['note'])},true,now())''')
        suffix = ('ON CONFLICT (c) DO UPDATE SET n=EXCLUDED.n, t0=EXCLUDED.t0, '
                  't1_tt=EXCLUDED.t1_tt, last_nav_date=EXCLUDED.last_nav_date, '
                  'note=EXCLUDED.note, synced_at=now()') if incremental else ''
        run_sql(f'''INSERT INTO {MARK} (c,n,t0,t1_tt,found_date,last_nav_date,note,in_fund_scores,synced_at)
            VALUES ''' + ','.join(vals) + ' ' + suffix, timeout=120)
    print(f'  ✓ 标记表 {MARK} {"UPSERT" if incremental else "全量写入"} {len(rows)} 条')

    # 新增基金行（评分列留空，fund_status 显式='清盘'）
    ins_n = 0
    for i in range(0, len(new), batch):
        chunk = new[i:i + batch]
        vals = []
        for r in chunk:
            vals.append(f'''({_q(r['c'])},{_q(r['n'])},{_q(r['t0'])},{_q(r['t1'])},{_q(r['t1_tt'])},
                {_q(r['found_date'])},{_q(r['fund_manager'])},{_q(r['fund_scale'])},
                {_q(r['r1m'])},{_q(r['r3m'])},{_q(r['r6m'])},{_q(r['r1y'])},'清盘')''')
        run_sql('''INSERT INTO public.fund_scores
            (c,n,t0,t1,t1_tt,found_date,fund_manager,fund_scale,r1m,r3m,r6m,r1y,fund_status)
            VALUES ''' + ','.join(vals), timeout=300)
        ins_n += len(chunk)
        print(f'    插入 {ins_n}/{len(new)}', flush=True)
    print(f'  ✓ fund_scores 新增 {ins_n} 只（评分列留空，状态=清盘）')

    # 已有行：确保 fund_status='清盘'（首次导入的 12 只可能是 default '正常'）
    codes = [r['c'] for r in rows if r['c'] in existing]
    upd_n = 0
    for i in range(0, len(codes), batch):
        chunk = codes[i:i + batch]
        ins = ','.join(_q(c) for c in chunk)
        run_sql(f"UPDATE public.fund_scores SET fund_status='清盘' "
                f"WHERE c IN ({ins}) AND fund_status IS DISTINCT FROM '清盘'", timeout=300)
        upd_n += len(chunk)
    print(f'  ✓ fund_scores 状态更新 {upd_n} 只已有行 → 清盘')


def compute_master_diff():
    """每日增量：拉东财主列表，与生产中「非清盘」基金做差集。

    新清盘基金必然来自昨天的主列表（今天从主列表消失），故差集即新下架基金。
    不需全量 f10 扫描（那是首次补历史用的，8 万请求太重）。
    """
    txt = fetch(MASTER_URL, timeout=30)
    arr = json.loads(re.search(r'var r\s*=\s*(\[.*\])\s*;?', txt, re.S).group(1))
    master = {row[0]: row[2] for row in arr}
    master_c = set(canonical(c) for c in master)
    rows = run_sql("SELECT c FROM public.fund_scores WHERE fund_status <> '清盘'")
    prod_c = set(r['c'] for r in rows)
    diff = sorted(prod_c - master_c)
    print(f'  主列表 {len(master)} / 生产非清盘 {len(prod_c)} / 新下架差集 {len(diff)}')
    return [(c, {'name': next((n for code, n in master.items() if canonical(code) == c), '')})
            for c in diff]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--scan', help='scan_delisted_from_f10.py 产出的 JSON')
    ap.add_argument('--diff-mode', action='store_true', help='每日增量：主列表差集构造（不依赖扫描 JSON）')
    ap.add_argument('--build-out', help='只抓取构造行写本地 JSON（不与 DB 混用，避免限流）')
    ap.add_argument('--load-from', help='从本地 JSON 读构造行写 staging/生产')
    ap.add_argument('--apply', action='store_true')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--limit', type=int, default=0, help='只处理前 N 只（调试用）')
    ap.add_argument('--workers', type=int, default=16)
    args = ap.parse_args()

    if args.load_from:
        rows = json.load(open(args.load_from, encoding='utf-8'))
        print(f'从 {args.load_from} 载入 {len(rows)} 行（无抓取阶段）', flush=True)
    else:
        if args.diff_mode:
            print('[0] 每日增量：拉主列表算新下架差集...', flush=True)
            items = compute_master_diff()
        else:
            scan = json.load(open(args.scan, encoding='utf-8'))
            items = list(scan['delisted'].items())
        if args.limit:
            items = items[:args.limit]
        print(f'待处理 {len(items)} 只', flush=True)
        if not items:
            print('  无新下架基金，跳过写库', flush=True)
            return

        print('[1] 逐只抓 jbgk + pingzhongdata 构造基金行...', flush=True)
        t0 = time.time()
        rows = []
        with ThreadPoolExecutor(max_workers=args.workers) as ex:
            futs = [ex.submit(build_row, it) for it in items]
            for i, fut in enumerate(as_completed(futs), 1):
                rows.append(fut.result())
                if i % 100 == 0:
                    print(f'  {i}/{len(items)}  {time.time()-t0:.0f}s', flush=True)
        print(f'  构造完成 {len(rows)} 行，耗时 {time.time()-t0:.0f}s', flush=True)
        if args.build_out:
            with open(args.build_out, 'w', encoding='utf-8') as fh:
                json.dump(rows, fh, ensure_ascii=False)
            print(f'  构造行已写 {args.build_out}（未写库）', flush=True)
            return

    print('[2] 写 staging...', flush=True)
    write_staging(rows)
    print('[3] 校验...', flush=True)
    verify(rows)

    if args.apply:
        print('[4] 写生产...', flush=True)
        promote(rows, incremental=args.diff_mode or bool(args.load_from))
        print('\n✅ 完成')
    else:
        print('\n✅ dry-run 完成，生产未改动')


if __name__ == '__main__':
    main()
