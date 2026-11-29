#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""修复 gmbd / cyrjg 9 列错误数据（东财 .OF 后缀 bug）。

背景（2026-11-18 用户实证）：
  FundArchivesDatas.aspx?type=gmbd|cyrjg&code=XXX 不认 .OF 后缀，
  带后缀会回退到同一个默认基金，返回统一错值（cyrjg 恒 0.45/99.55，
  gmbd 恒 1.51/1.68/23.89/29.19/-25.89%）。而 fetch_fund_allocation.py
  的 fetch_gmbd/fetch_cyrjg 旧版直接用生产代码（带 .OF）请求，导致全库
  约 90% 基金的这 9 列写错。fetch_zcpz 因早已用裸码，其 3 列正确。

本脚本只重抓这 9 列、强制覆盖生产（不碰 stock_pct/bond_pct/cash_pct 及评分列），
复用 fetch_fund_allocation 已修复的 fetch_gmbd/fetch_cyrjg（单一解析真源）。

链路：
  fund_scores 取代码 → 裸码请求（修复后的函数）→ 每 40 只按实际抓到的列
  批量 UPDATE 生产（只写本次成功抓到值的列，不用 NULL 覆盖已有真值）
  → 进度写 public.fix_holder_progress。
  物化视图由调度中心链尾统一刷新，本脚本不刷。

2026-11-29 减负修正：
  - --retry-null 原样重抓全部含 NULL 的行，其中大量基金确实没有 gmbd/cyrjg
    披露，重试 3 次也填不上，却每只打 6 次接口 + 退避，导致 holder-backfill
    每晚跑满 2 小时。现改为：
      1) 按 c 的哈希分 7 片（--weekday-part 1..7），每天只处理 1/7；
      2) gmbd/cyrjg 各自判断是否还有 NULL，只请求需要补齐的那一组接口；
      3) 整组无数据（6 列或 3 列全 NULL）视为该基金未披露，不再nightly重试；
         每周哈希轮到时自然覆盖一次。

用法：
  python3 scripts/fix_holder_gmbd.py --shard 0 --shards 4     # 老的二分片（全量模式）
  python3 scripts/fix_holder_gmbd.py --retry-null --weekday-part 3  # 每日 1/7 回补
  python3 scripts/fix_holder_gmbd.py --limit 100 --dry-run     # 冒烟不写库
  python3 scripts/fix_holder_gmbd.py --reset-progress          # 清空进度重跑
"""
import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_fund_allocation as fa  # 复用已修复的 fetch_gmbd / fetch_cyrjg（解析单一真源）

# 纯 urllib 走 Management API，不依赖 psycopg2（fetch_fund_allocation.pg 依赖 _db.py 的 psycopg2）
_PAT = os.environ.get('SUPABASE_PAT') or os.environ.get('SUPABASE_MGMT_TOKEN')
if not _PAT:
    _env = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '.env.local')
    if os.path.isfile(_env):
        for _l in open(_env):
            if _l.strip().startswith('SUPABASE_PAT='):
                _PAT = _l.split('=', 1)[1].strip().strip('"').strip("'")
                break
if not _PAT:
    sys.exit('ERROR: 需 SUPABASE_PAT')
_MGMT = 'https://api.supabase.com/v1/projects/tqhtegazxykkqfcpejky/database/query'


def PG(sql, timeout=300, retries=5):
    """Management API SQL，带指数退避重试（沙箱代理偶发 502 / 隧道失败）。
    写库语句（UPDATE/INSERT）幂等，重试安全。"""
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                _MGMT, data=json.dumps({'query': sql}).encode('utf-8'),
                headers={'Authorization': f'Bearer {_PAT}', 'Content-Type': 'application/json',
                         'User-Agent': 'Mozilla/5.0'}, method='POST')
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode('utf-8')
            return json.loads(raw) if raw else []
        except Exception as e:
            last = e
            if attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
    raise last

PROGRESS_TABLE = 'public.fix_holder_progress'


def ensure_progress():
    PG(f"""
    CREATE TABLE IF NOT EXISTS {PROGRESS_TABLE} (
      c text PRIMARY KEY,
      ok boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE {PROGRESS_TABLE} ENABLE ROW LEVEL SECURITY;
    """, timeout=120)


def get_codes():
    rows = PG("SELECT c FROM fund_scores ORDER BY c", timeout=120)
    return [r['c'] for r in rows]


def get_done():
    rows = PG(f"SELECT c FROM {PROGRESS_TABLE} WHERE ok = true", timeout=120)
    return {r['c'] for r in rows}


def mark_done(codes, ok=True):
    if not codes:
        return
    vals = ','.join(f"('{c.replace(chr(39), chr(39)*2)}',{str(ok).lower()})" for c in codes)
    PG(f"INSERT INTO {PROGRESS_TABLE}(c,ok) VALUES {vals} "
       f"ON CONFLICT(c) DO UPDATE SET ok=EXCLUDED.ok, updated_at=now()", timeout=120)


G_KEYS = ('sub_purchase', 'sub_redemption', 'net_sub_share',
          'total_share_end', 'net_asset_end', 'nav_change_rate')
C_KEYS = ('inst_hold_pct', 'indiv_hold_pct', 'internal_hold_pct')
FIX_COLS = list(G_KEYS) + list(C_KEYS)


def _flush_group(items, cols):
    """items: list[(code, data)]。只 UPDATE cols 这些列，抓到 NULL 的列不写。"""
    if not items or not cols:
        return True
    set_clause = ', '.join(f'{c} = t.{c}' for c in cols)
    vals = []
    for code, data in items:
        safe = code.replace("'", "''")
        parts = [f"'{safe}'"] + [str(data[c]) for c in cols]
        vals.append('(' + ', '.join(parts) + ')')
    sql = (f'UPDATE fund_scores f SET {set_clause} '
           f'FROM (VALUES {", ".join(vals)}) AS t(c, {", ".join(cols)}) '
           f'WHERE f.c = t.c')
    try:
        PG(sql, timeout=300)
        return True
    except Exception as e:
        print(f'  [WARN] 批量写库失败（下批重试）: {str(e)[:200]}', flush=True)
        return False


def flush(batch):
    """batch: list[(code, dict, cols)]。按实际抓到的列分组写，
    不再用 NULL 覆盖已有真值（历史 .OF bug 默认值早已清理完毕）。"""
    groups = {}
    for code, data, cols in batch:
        cols = tuple(c for c in cols if data.get(c) is not None)
        if not cols:
            continue
        groups.setdefault(cols, []).append((code, data))
    ok = True
    for cols, items in groups.items():
        if not _flush_group(items, cols):
            ok = False
    return ok


def _fetch_endpoint(fn, keys, code, attempts):
    """每类接口独立重试并保留字段最全的一次结果。返回 (best, 是否抓到任何字段)。"""
    best, best_n = None, 0
    for attempt in range(attempts):
        data = None
        try:
            data = fn(code)
        except Exception:
            data = None
        n = sum(1 for k in keys if data and data.get(k) is not None)
        if n > best_n:
            best, best_n = data, n
        if best_n == len(keys):
            break
        if attempt < attempts - 1:
            time.sleep(0.15 * (attempt + 1))
    return best, best_n > 0


def fetch_one(code, attempts=3, need_g=True, need_c=True):
    """抓一只基金。返回 (row, meta)；row 只含本次成功抓到且非 NULL 的列。"""
    row = {}
    meta = {'gmbd_ok': False, 'cyrjg_ok': False}
    if need_g:
        g, meta['gmbd_ok'] = _fetch_endpoint(fa.fetch_gmbd, G_KEYS, code, attempts)
        if g:
            for k in G_KEYS:
                if g.get(k) is not None:
                    row[k] = g[k]
    if need_c:
        c, meta['cyrjg_ok'] = _fetch_endpoint(fa.fetch_cyrjg, C_KEYS, code, attempts)
        if c:
            for k in C_KEYS:
                if c.get(k) is not None:
                    row[k] = c[k]
    return row, meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--shard', type=int, default=None)
    ap.add_argument('--shards', type=int, default=1)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--batch', type=int, default=50)
    ap.add_argument('--delay', type=float, default=0.1)
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--reset-progress', action='store_true')
    ap.add_argument('--retry-null', action='store_true',
                    help='忽略进度，按列组重抓当前仍存在 NULL 的基金')
    ap.add_argument('--weekday-part', type=int, default=0, choices=range(0, 8),
                    help='1..7 表示按 c 哈希只处理周历 1/7（周一=1），0=不按星期分片')
    args = ap.parse_args()

    print('=' * 60, flush=True)
    print(' 修复 gmbd/cyrjg 9 列（裸码重抓，强制覆盖）', flush=True)
    print('=' * 60, flush=True)
    ensure_progress()
    if args.reset_progress:
        PG(f'TRUNCATE TABLE {PROGRESS_TABLE}', timeout=120)
        print('  进度表已清空', flush=True)
    if args.dry_run:
        for code in ['023800.OF', '110022.OF', '161725.OF']:
            row, meta = fetch_one(code)
            print(f'  {code}: {row} meta={meta}', flush=True)
        print('  DRY-RUN 完成，未写库', flush=True)
        return

    g_null = ' or '.join(f'{c} is null' for c in G_KEYS)
    c_null = ' or '.join(f'{c} is null' for c in C_KEYS)
    weekday_sql = ''
    if args.weekday_part:
        # hashtext 可能返回负数；先按位与清符号位，避免 abs(INT_MIN) 溢出。
        weekday_sql = f' AND ((hashtext(f.c) & 2147483647) % 7 = {args.weekday_part - 1})'
    if args.retry_null:
        # 只选本次仍可能有值的列组：整组全 NULL 视为该基金未披露，
        # 不再每天重试 3 次（每周哈希轮到时自然再覆盖一次）。
        sql = f'''
          SELECT f.c, ({g_null}) AS need_g, ({c_null}) AS need_c
          FROM fund_scores f
          WHERE (({g_null}) OR ({c_null})) {weekday_sql}
          ORDER BY f.c
        '''
        rows = PG(sql, timeout=180)
        codes = [(r['c'], bool(r['need_g']), bool(r['need_c'])) for r in rows]
        done = set()  # 回补模式忽略旧进度，只看当前列状态
        print(f'  回补候选：整组全空已跳过；gmbd组={sum(1 for _,g,_ in codes if g)} '
              f'cyrjg组={sum(1 for _,_,c in codes if c)}', flush=True)
    else:
        codes = [(c, True, True) for c in get_codes()]
        done = get_done()
    todo = [x for x in codes if x[0] not in done]
    if args.shard is not None:
        todo = [x for i, x in enumerate(todo) if i % args.shards == args.shard]
    if args.limit > 0:
        todo = todo[:args.limit]
    print(f'  总 {len(codes)} / 已完成 {len(done)} / 本周当日待抓 {len(todo)}', flush=True)

    stats = {'ok': 0, 'empty': 0, 'written': 0}
    batch_results = []
    for i, (code, need_g, need_c) in enumerate(todo, 1):
        row, _meta = fetch_one(code, need_g=need_g, need_c=need_c)
        cols = [c for c in FIX_COLS if c in row]
        batch_results.append((code, row, cols))
        if row:
            stats['ok'] += 1
        else:
            stats['empty'] += 1
        if len(batch_results) >= args.batch:
            if flush(batch_results):
                stats['written'] += len(batch_results)
            mark_done([c for c, _, _ in batch_results])
            batch_results = []
        if i % 200 == 0:
            print(f'  [{i}/{len(todo)}] ok={stats["ok"]} empty={stats["empty"]} '
                  f'written={stats["written"]}', flush=True)
        time.sleep(args.delay)
    # 收尾
    if batch_results:
        if flush(batch_results):
            stats['written'] += len(batch_results)
        mark_done([c for c, _, _ in batch_results])
    print(f'  完成：ok={stats["ok"]} empty={stats["empty"]} written={stats["written"]}', flush=True)


if __name__ == '__main__':
    main()
