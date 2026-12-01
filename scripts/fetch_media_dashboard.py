#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
fetch_media_dashboard.py — 传媒研究看板「控制页」指数涨跌幅抓取（调度中心专用）

抓数铁律：先写 media_dashboard_staging → 校验 → 才写生产 media_dashboard。
只覆盖能稳定抓到的指数行（沪深300 / 创业板指 / 申万传媒），其余手工字段
从生产表读回后原样合并，不会被本脚本清空。抓取失败的行保持原值。

用法：
  SUPABASE_DB_URL=... python3 scripts/fetch_media_dashboard.py
  python3 scripts/fetch_media_dashboard.py --week 2026-W49 --dry
"""
import os
import sys
import json
import time
import argparse
import datetime as dt
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def sql(query, params=None, timeout=60):
    """延迟导入：--dry 本地试跑时无需 psycopg2 环境。"""
    from _db import run_sql
    return run_sql(query, params, timeout=timeout)

TARGETS = [
    ('沪深300', '1.000300'),
    ('创业板指', '0.399006'),
    # 申万传媒在东财 secid 不稳定，抓不到就保留手工值
    ('传媒（申万）', '90.801760'),
]

KLINE_URL = 'https://push2his.eastmoney.com/api/qt/stock/kline/get'
HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    'Referer': 'https://quote.eastmoney.com/',
}


def beijing_today():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date()


def iso_week(d):
    y, w, _ = d.isocalendar()
    return f'{y}-W{w:02d}'


def week_bounds(d):
    return d - dt.timedelta(days=d.weekday()), d - dt.timedelta(days=d.weekday()) + dt.timedelta(days=6)


def fetch_kline(secid, days=40):
    qs = urllib.parse.urlencode({
        'secid': secid, 'fields1': 'f1,f2,f3', 'fields2': 'f51,f53',
        'klt': '101', 'fqt': '1', 'beg': (beijing_today() - dt.timedelta(days=days)).strftime('%Y%m%d'),
        'end': '20500101', 'lmt': str(days),
    })
    for attempt in range(3):
        try:
            req = urllib.request.Request(KLINE_URL + '?' + qs, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=20) as r:
                data = json.loads(r.read().decode('utf-8'))
            rows = (data.get('data') or {}).get('klines') or []
            out = []
            for line in rows:
                d, close = line.split(',')[:2]
                try:
                    out.append((dt.date.fromisoformat(d), float(close)))
                except ValueError:
                    continue
            return out
        except Exception as e:
            if attempt == 2:
                print(f'  [WARN] {secid} 抓取失败: {type(e).__name__}: {str(e)[:100]}')
                return []
            time.sleep(2 + attempt * 2)
    return []


def weekly_change(series, today):
    if not series:
        return None, None
    start, end = week_bounds(today)
    cur = [c for d, c in series if start <= d <= end]
    prev = [c for d, c in series if (start - dt.timedelta(days=7)) <= d < start]
    if not cur or not prev:
        return None, None
    pct = round((cur[-1] - prev[-1]) / prev[-1] * 100, 2) if prev[-1] else None
    return pct, max(d for d, _ in series if start <= d <= end).isoformat()


def load_control(week):
    rows = sql(
        "SELECT data FROM public.media_dashboard WHERE week=%s AND sheet='control'",
        [week], timeout=60,
    )
    return (rows[0]['data'] if rows and rows[0].get('data') else {})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--week', default='')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    today = beijing_today()
    week = args.week or iso_week(today)
    print(f'[媒体看板] 周次={week} 数据截止={today.isoformat()}')

    # --dry 本地试跑不连库，避免无 psycopg2 环境直接报错
    control = {} if args.dry else load_control(week)
    board = control.get('board') or []
    index = {r.get('指数'): r for r in board if isinstance(r, dict)}
    for name, _secid in TARGETS:
        index.setdefault(name, {'指数': name, '涨跌幅(%)': '', '截止日': ''})

    fetched = 0
    for name, secid in TARGETS:
        series = fetch_kline(secid)
        pct, cutoff = weekly_change(series, today)
        if pct is None:
            print(f'  {name}: 未取到有效周涨跌幅，保留原值')
            continue
        index[name]['涨跌幅(%)'] = pct
        index[name]['截止日'] = cutoff
        fetched += 1
        print(f'  {name}: {pct}% (截止 {cutoff})')

    control['board'] = [index[n] for n, _ in TARGETS]
    control.setdefault('week', week)
    control.setdefault('period', f'{week_bounds(today)[0].isoformat()} 至 {week_bounds(today)[1].isoformat()}')

    # 校验：至少抓到 2 个指数，且都是数值；否则不动生产
    values = [r.get('涨跌幅(%)') for r in control['board']]
    numeric = [v for v in values if isinstance(v, (int, float))]
    if fetched < 2 or len(numeric) < 2:
        print(f'[ABORT] 有效指数 {fetched} 个（数值 {len(numeric)} 个），未达 2 个，保留生产旧数据')
        return 2

    if args.dry:
        print('[DRY] ' + json.dumps(control.get('board'), ensure_ascii=False))
        return 0

    payload = json.dumps(control, ensure_ascii=False)
    sql(
        "INSERT INTO public.media_dashboard_staging (week, sheet, data, updated_at) "
        "VALUES (%s, 'control', %s::jsonb, now()) "
        "ON CONFLICT (week, sheet) DO UPDATE SET data=EXCLUDED.data, updated_at=now()",
        [week, payload], timeout=120,
    )
    rows = sql(
        "SELECT data FROM public.media_dashboard_staging WHERE week=%s AND sheet='control'",
        [week], timeout=60,
    )
    staged = rows[0]['data'] if rows else {}
    staged_board = staged.get('board') or []
    if len(staged_board) != len(TARGETS):
        print(f'[ABORT] staging 校验失败：board 行数 {len(staged_board)}，保留生产旧数据')
        return 2

    sql(
        "INSERT INTO public.media_dashboard (week, sheet, data, updated_at) "
        "VALUES (%s, 'control', %s::jsonb, now()) "
        "ON CONFLICT (week, sheet) DO UPDATE SET data=EXCLUDED.data, updated_at=now()",
        [week, payload], timeout=120,
    )
    print('[OK] 看板控制页指数涨跌幅已写入生产')
    return 0


if __name__ == '__main__':
    sys.exit(main())
