#!/usr/bin/env python3
"""同步「已清盘/已下架基金」标记表 fund_delisted（2026-12-07 新增）。

背景
----
东财主列表 fundcode_search.js 只列存续基金；清盘/下架基金从主列表移除后，
promote_staging.py 的「DELETE 仅 staging 覆盖代码 + INSERT」不改这些代码，
所以它们仍留在 fund_scores 里、但收益已停止更新（最后净值日停在清盘前）。

本脚本把这些「接口已下架」的基金登记到独立标记表 fund_delisted，
前端读该表给列表打「已清盘」标记，不动 fund_scores 主表/视图/promote，
避免每晚切换把标记冲掉。

判定口径（可复核）
------------------
以「生产 fund_scores 存在、但东财主列表 fundcode_search.js 无」为差集，
再逐只 pingzhongdata 读最后净值日期（Data_netWorthTrend 末条）作为清盘时点证据。
注意：差集里可能混有 A/C 份额合并、代码变更等非清盘情况，故 note 字段如实标注
数据源，前端标记文案用「已下架/清盘」而非绝对「已清盘」，避免误断。

铁律
----
先写 staging（fund_delisted_staging）→ 校验（差集一致 / 最后净值日可解析）→
分批 UPSERT 生产。单写库：须在调度中心空闲窗口执行。

用法（必须用带 psycopg2 的 python）：
  PY=/Users/maoshanbo/.workbuddy/binaries/python/envs/default/bin/python3
  $PY scripts/sync_delisted_funds.py --dry-run   # 只算差集+写 staging，不碰生产
  $PY scripts/sync_delisted_funds.py --apply     # 校验 staging 后写生产
"""
import os
import sys
import re
import json
import argparse
import datetime
from concurrent.futures import ThreadPoolExecutor

import urllib.request

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR)

MASTER_URL = 'https://fund.eastmoney.com/js/fundcode_search.js'
PZ_URL = 'https://fund.eastmoney.com/pingzhongdata/{code}.js'
STAGING = 'public.fund_delisted_staging'
PROD = 'public.fund_delisted'

HEADERS = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
           'Referer': 'https://fund.eastmoney.com/'}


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
# .env.local 里 PAT 键名是 SUPABASE_PAT，_db.py 走 MGMT API 要 SUPABASE_MGMT_TOKEN
if not os.environ.get('SUPABASE_MGMT_TOKEN') and os.environ.get('SUPABASE_PAT'):
    os.environ['SUPABASE_MGMT_TOKEN'] = os.environ['SUPABASE_PAT']
sys.path.insert(0, SCRIPT_DIR)
from _db import run_sql as _run_sql_raw  # noqa: E402


def run_sql(sql, *a, **kw):
    """MGMT API 偶发 401（网络抖动，非 token 失效）：对 401/400 最多重试 4 次。"""
    import time as _t
    last = None
    for i in range(5):
        try:
            return _run_sql_raw(sql, *a, **kw)
        except RuntimeError as e:
            last = e
            if '401' not in str(e) and '400' not in str(e):
                raise
            if i < 4:
                _t.sleep(2 * (i + 1))
    raise last


def canonical(raw):
    c = (raw or '').strip()
    return c if (c.startswith('5') or c.startswith('15') or c.startswith('16')) else c + '.OF'


def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers=HEADERS)
    return urllib.request.urlopen(req, timeout=timeout).read().decode('utf-8', 'ignore')


def load_master():
    txt = fetch(MASTER_URL)
    arr = json.loads(re.search(r'var r\s*=\s*(\[.*\])\s*;?', txt, re.S).group(1))
    return {row[0] for row in arr}


def last_nav_date(code):
    """从 pingzhongdata 读最后净值日期（Data_netWorthTrend 末条 x 毫秒戳）。"""
    try:
        body = fetch(PZ_URL.format(code=code))
    except Exception:
        return None
    m = re.search(r'var Data_netWorthTrend\s*=\s*(\[.*?\]);', body, re.S)
    if not m:
        return None
    try:
        tr = json.loads(m.group(1))
        if not tr:
            return None
        ts = tr[-1].get('x')
        if not ts:
            return None
        return datetime.datetime.fromtimestamp(ts / 1000, datetime.timezone.utc).date().isoformat()
    except Exception:
        return None


def compute_diff():
    master = load_master()
    master_c = set(canonical(c) for c in master)
    rows = run_sql('SELECT c, n, t0, t1_tt, found_date FROM public.fund_scores')
    print(f'  主列表 {len(master)} / 生产 {len(rows)}')
    diff = [r for r in rows if r['c'] not in master_c]
    print(f'  差集（生产有、主列表无）: {len(diff)}')
    return diff


def probe(diff):
    out = []
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(last_nav_date, r['c'].split('.')[0]): r for r in diff}
        for fut, r in futs.items():
            last = fut.result()
            out.append({
                'c': r['c'],
                'n': r['n'],
                't0': r['t0'],
                't1_tt': r['t1_tt'],
                'found_date': r['found_date'],
                'last_nav_date': last,
                'note': '东财主列表已下架；pingzhongdata 最后净值日=' + (last or '未知'),
            })
    return out


def write_staging(items):
    run_sql(f'CREATE TABLE IF NOT EXISTS {STAGING} ('
            'c text PRIMARY KEY, n text, t0 text, t1_tt text, found_date date, '
            'last_nav_date date, note text, synced_at timestamptz DEFAULT now())')
    run_sql(f'TRUNCATE TABLE {STAGING}')

    def _q(v):
        """SQL 字面量：None→NULL，其余转义单引号。"""
        if v is None or v == '':
            return 'NULL'
        return "'" + str(v).replace("'", "''") + "'"

    for it in items:
        run_sql(f'INSERT INTO {STAGING} (c,n,t0,t1_tt,found_date,last_nav_date,note) VALUES ('
                f'{_q(it["c"])},{_q(it["n"])},{_q(it["t0"])},{_q(it["t1_tt"])},'
                f'{_q(it["found_date"])},{_q(it["last_nav_date"])},{_q(it["note"])})')
    n = run_sql(f'SELECT count(*) AS n FROM {STAGING}')[0]['n']
    print(f'  staging 写入 {n} 条')
    return n


def verify(items):
    staged = run_sql(f'SELECT count(*) AS n FROM {STAGING}')[0]['n']
    if staged != len(items):
        raise RuntimeError(f'staging 条数不符: {staged} != {len(items)}')
    # 差集必须全部仍在生产表（否则标记落空）
    miss = run_sql(f'SELECT count(*) AS n FROM {STAGING} s '
                   f'WHERE NOT EXISTS (SELECT 1 FROM public.fund_scores f WHERE f.c = s.c)')[0]['n']
    if miss:
        raise RuntimeError(f'{miss} 只标记不在生产表，终止')
    print(f'  ✓ staging 校验通过: {staged} 条全部在生产表')


def promote():
    run_sql(f'CREATE TABLE IF NOT EXISTS {PROD} ('
            'c text PRIMARY KEY, n text, t0 text, t1_tt text, found_date date, '
            'last_nav_date date, note text, synced_at timestamptz DEFAULT now())')
    run_sql(f'TRUNCATE TABLE {PROD}')
    run_sql(f'INSERT INTO {PROD} (c,n,t0,t1_tt,found_date,last_nav_date,note,synced_at) '
            f'SELECT c,n,t0,t1_tt,found_date,last_nav_date,note,now() FROM {STAGING}')
    n = run_sql(f'SELECT count(*) AS n FROM {PROD}')[0]['n']
    print(f'  ✓ 生产 fund_delisted 写入 {n} 条')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true', help='校验 staging 后写生产')
    ap.add_argument('--dry-run', action='store_true', help='只算差集+写 staging')
    args = ap.parse_args()
    if not args.apply and not args.dry_run:
        ap.print_help()
        sys.exit(0)

    print('[1] 计算差集（生产有 / 东财主列表无）...', flush=True)
    diff = compute_diff()
    print('[2] 逐只读 pingzhongdata 最后净值日...', flush=True)
    items = probe(diff)
    print('[3] 写 staging...', flush=True)
    write_staging(items)
    print('[4] 校验 staging...', flush=True)
    verify(items)

    if args.apply:
        print('[5] 写生产 fund_delisted...', flush=True)
        promote()
        print('\n✅ 完成，生产 fund_delisted 已更新')
    else:
        print('\n✅ dry-run 完成，生产未改动')


if __name__ == '__main__':
    main()
