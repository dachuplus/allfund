#!/usr/bin/env python3
"""每日清盘基金检测（纯 f10 判据，不依赖东财主列表）—— 2026-12-07 新增。

用户要求（2026-12-07）：不要靠「主列表 vs 生产差集」判断清盘（那是绕一圈、
且主列表更新滞后会漏检），要直接从 f10 接口拉数据判断。

判据（实测干净）
----------------
  pingzhongdata/{code}.js 的 Data_netWorthTrend 末条时间戳 = 最后净值日：
    清盘基金：停在停产当日（实测 95 / 116 / 3045 天前）
    存续基金：距今 4 天（跟进交易日）
  故：最后净值日距今 > STALE_DAYS(30) = 已清盘/停止更新。

  注意：f10 没有明确「基金状态」字段（jbgk 全文无 终止/清算/状态），
  净值是唯一可靠信号，且对清盘与存续区分度极大（95天 vs 4天）。

流程（单写库铁律：由调度中心串行调用，本脚本不刷新物化视图）
------------------------------------------------------------
  1. 读生产 fund_scores 中 fund_status<>'清盘' 的代码（活跃基金）
  2. 并发抓 pingzhongdata 最后净值日（低并发 8，带网络重试 + 错误率硬校验）
  3. 距今 > 30 天 → 写 staging → 校验 → UPSERT 标记表 + UPDATE fund_status='清盘'
  4. 不刷新物化视图（由调度中心链尾 refresh-main-view 统一做）

用法（CI / 本地均可）：
  PY=/Users/maoshanbo/.workbuddy/binaries/python/envs/default/bin/python3
  $PY scripts/sync_delisted_daily.py --dry-run
  $PY scripts/sync_delisted_daily.py --apply
  $PY scripts/sync_delisted_daily.py --apply --limit 100   # 调试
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
PZ_URL = 'https://fund.eastmoney.com/pingzhongdata/{code}.js'
STALE_DAYS = 30          # 净值停滞阈值：>30 天判为清盘
STAGING = 'public.fund_delisted_daily_staging'
MARK = 'public.fund_delisted'

_stat = {'ok': 0, 'miss': 0, 'err': 0, 'total': 0}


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
for _k, _v in ENV.items():
    os.environ.setdefault(_k, _v)
sys.path.insert(0, SCRIPT_DIR)
from _db import run_sql as _run_sql_raw  # noqa: E402


def run_sql(sql, *a, **kw):
    """MGMT API 偶发 401/5xx（出口抖动）：退避重试。"""
    last = None
    for i in range(9):
        try:
            return _run_sql_raw(sql, *a, **kw)
        except RuntimeError as e:
            last = e
            if '401' not in str(e) and '5xx' not in str(e) and '500' not in str(e):
                raise
            if i < 8:
                time.sleep(min(6 + i * 4, 30))
    raise last


def fetch(url, timeout=15):
    req = urllib.request.Request(url, headers=HEAD)
    r = urllib.request.urlopen(req, timeout=timeout)
    return r.status, r.read()


def last_nav_date(code):
    """返回最后净值日 YYYY-MM-DD，或 None（真不存在/无净值）。网络错误抛异常由调用方重试。"""
    for attempt in range(4):
        try:
            status, raw = fetch(PZ_URL.format(code=code))
            if status != 200 or not raw:
                return None
            body = raw.decode('utf-8', 'ignore')
            if 'fS_name' not in body:
                return None  # 空壳页=不存在
            m = re.search(r'var Data_netWorthTrend\s*=\s*(\[.*?\]);', body, re.S)
            if not m:
                return None
            tr = json.loads(m.group(1))
            if not tr or not tr[-1].get('x'):
                return None
            return datetime.datetime.fromtimestamp(
                tr[-1]['x'] / 1000, datetime.timezone.utc).date().isoformat()
        except urllib.error.HTTPError as e:
            if e.code in (301, 404):
                return None
            if attempt < 3:
                time.sleep(1 + attempt)
                continue
            raise
        except Exception:
            if attempt < 3:
                time.sleep(1 + attempt)
                continue
            raise
    return None


def probe(code):
    _stat['total'] += 1
    try:
        last = last_nav_date(code)
        _stat['ok'] += 1
        return (code, last)
    except Exception:
        _stat['err'] += 1
        return (code, None)


def _q(v):
    if v is None or v == '':
        return 'NULL'
    return "'" + str(v).replace("'", "''") + "'"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--workers', type=int, default=8)
    ap.add_argument('--limit', type=int, default=0, help='只处理前 N 只（调试）')
    ap.add_argument('--stale-days', type=int, default=STALE_DAYS)
    args = ap.parse_args()
    if not args.apply and not args.dry_run:
        ap.print_help()
        sys.exit(0)

    print('[1] 读生产活跃基金代码（fund_status<>清盘）...', flush=True)
    rows = run_sql("SELECT c, n FROM public.fund_scores WHERE fund_status <> '清盘'")
    codes = [r['c'].split('.')[0] for r in rows]
    name_by_code = {r['c'].split('.')[0]: r['n'] for r in rows}
    if args.limit:
        codes = codes[:args.limit]
    print(f'  活跃基金 {len(codes)} 只', flush=True)

    print(f'[2] 并发抓 f10 最后净值日（并发 {args.workers}）...', flush=True)
    t0 = time.time()
    last_by_code = {}
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(probe, c) for c in codes]
        for i, fut in enumerate(as_completed(futs), 1):
            c, last = fut.result()
            if last:
                last_by_code[c] = last
            if i % 2000 == 0:
                print(f'  {i}/{len(codes)}  有净值 {len(last_by_code)}  '
                      f'错误 {_stat["err"]}  {time.time()-t0:.0f}s', flush=True)
    err_rate = _stat['err'] / max(1, len(codes))
    print(f'  抓取完成：{time.time()-t0:.0f}s，错误 {_stat["err"]} ({err_rate*100:.1f}%)', flush=True)
    if err_rate > 0.05:
        raise RuntimeError(f'网络错误率 {err_rate*100:.1f}% 过高，结果不可信，终止')

    print(f'[3] 判定净值停滞 > {args.stale_days} 天...', flush=True)
    today = datetime.date.today()
    stale = []
    for c, last in last_by_code.items():
        lag = (today - datetime.date.fromisoformat(last)).days
        if lag > args.stale_days:
            stale.append({'code': c, 'name': name_by_code.get(c, ''),
                          'last_nav_date': last, 'lag': lag})
    print(f'  新发现清盘 {len(stale)} 只', flush=True)
    for s in stale[:20]:
        print(f'    {s["code"]} {s["name"][:20]:<22} 停在 {s["last_nav_date"]} ({s["lag"]}天)', flush=True)

    if not stale:
        print('\n✅ 无新清盘基金，生产未改动')
        return

    print('[4] 写 staging + 校验...', flush=True)
    run_sql(f'''CREATE TABLE IF NOT EXISTS {STAGING} (
        c text PRIMARY KEY, n text, last_nav_date date, lag_days int, detected_at timestamptz DEFAULT now())''')
    run_sql(f'TRUNCATE TABLE {STAGING}')
    for i in range(0, len(stale), 200):
        chunk = stale[i:i + 200]
        vals = [f"({_q(s['code'])},{_q(s['name'])},{_q(s['last_nav_date'])},{s['lag']})" for s in chunk]
        run_sql(f'INSERT INTO {STAGING} (c,n,last_nav_date,lag_days) VALUES ' + ','.join(vals), timeout=120)
    n = run_sql(f'SELECT count(*) AS n FROM {STAGING}')[0]['n']
    if n != len(stale):
        raise RuntimeError(f'staging 条数不符 {n} != {len(stale)}')
    print(f'  ✓ staging {n} 条', flush=True)

    if not args.apply:
        print('\n✅ dry-run 完成，生产未改动')
        return

    print('[5] 写生产...', flush=True)
    # 标记表 UPSERT（不清空历史）
    run_sql(f'''CREATE TABLE IF NOT EXISTS {MARK} (
        c text PRIMARY KEY, n text, t0 text, t1_tt text, found_date date,
        last_nav_date date, note text, in_fund_scores boolean DEFAULT true,
        synced_at timestamptz DEFAULT now())''')
    for i in range(0, len(stale), 200):
        chunk = stale[i:i + 200]
        vals = []
        for s in chunk:
            code = s['code']
            c = code if code.startswith(('5', '15', '16')) else code + '.OF'
            vals.append(f'''({_q(c)},{_q(s['name'])},NULL,NULL,NULL,
                {_q(s['last_nav_date'])},'f10 净值停滞>30天判定清盘，detected {today.isoformat()}',true,now())''')
        run_sql(f'''INSERT INTO {MARK} (c,n,t0,t1_tt,found_date,last_nav_date,note,in_fund_scores,synced_at)
            VALUES ''' + ','.join(vals) + ''' ON CONFLICT (c) DO UPDATE SET
            last_nav_date=EXCLUDED.last_nav_date, note=EXCLUDED.note, synced_at=now()''', timeout=120)

    # fund_scores 状态更新（只 UPDATE 已有行，不新增——净值停滞的都是生产已有基金）
    upd = 0
    for i in range(0, len(stale), 500):
        chunk = stale[i:i + 500]
        ins = ','.join(_q(s['code']) for s in chunk)
        run_sql(f"UPDATE public.fund_scores SET fund_status='清盘' "
                f"WHERE split_part(c,'.',1) IN ({ins}) AND fund_status IS DISTINCT FROM '清盘'", timeout=300)
        upd += len(chunk)
    print(f'  ✓ 标记表 UPSERT {len(stale)} 条；fund_scores 状态更新 {upd} 只', flush=True)
    print('\n✅ 完成（物化视图由调度中心链尾统一刷新）')


if __name__ == '__main__':
    main()
