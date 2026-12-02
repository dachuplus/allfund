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
import re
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
    # 东财「传媒」行业板块（与申万一级对应，不是 801760 —— 后者在东财是「农机」）
    ('传媒（申万）', '90.BK0486'),
]

# 申万传媒二级分类只锁五个（游戏Ⅱ/广告营销/影视院线/数字媒体/出版），
# 电视广播、社交Ⅱ 进观察池，不进主面板。
# secid 经东财搜索接口实测校准：BK1046/1220/1222/1221/1218。
SUB_TARGETS = [
    ('游戏Ⅱ', '90.BK1046'),
    ('广告营销', '90.BK1220'),
    ('影视院线', '90.BK1222'),
    ('数字媒体', '90.BK1221'),
    ('出版', '90.BK1218'),
]

WATCHLIST = '电视广播、社交Ⅱ'

# 实测无免费公开源的字段：猫眼专业版 dashboard-ajax 403、灯塔需登录、
# 七麦 API 需 JS 签名、CTR/Wind/Sensor Tower/DataEye 需付费或授权。
# 这些行保留在 macro sheet，明确写「无免费公开源」，不伪造数字。
MACRO_EMPTY_ROWS = [
    {'指标': '电影备案立项数', '频率': '月', '来源': '国家电影局', '阈值/触发': '—', '本周值': '无免费公开源', '截止日': ''},
    {'指标': '微短剧备案数', '频率': '周', '来源': '广电总局网络视听司', '阈值/触发': '环比 ±30% 报警', '本周值': '无免费公开源', '截止日': ''},
    {'指标': '广告市场刊例花费同比', '频率': '季', '来源': 'CTR 媒介智讯', '阈值/触发': '转负报警', '本周值': '无免费公开源', '截止日': ''},
    {'指标': '社零-文化办公用品类', '频率': '月', '来源': '国家统计局', '阈值/触发': '—', '本周值': '无免费公开源（查询接口 403）', '截止日': ''},
    {'指标': '政策文件发布', '频率': '事件', '来源': '电影局/广电/新闻出版署', '阈值/触发': '只写文件标题', '本周值': '无免费公开源', '截止日': ''},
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


def load_sheet(sheet, week=''):
    if week:
        rows = sql(
            "SELECT data FROM public.media_dashboard WHERE week=%s AND sheet=%s",
            [week, sheet], timeout=60,
        )
    else:
        rows = sql(
            "SELECT data FROM public.media_dashboard WHERE sheet=%s ORDER BY week DESC LIMIT 1",
            [sheet], timeout=60,
        )
    return (rows[0]['data'] if rows and rows[0].get('data') else {})


def http_get(url, timeout=20):
    req = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Referer': 'https://www.taptap.cn/',
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', 'replace')


def parse_count(text):
    """'13 万' → 130000；'2.3 万' → 23000；'1234' → 1234。"""
    if not text:
        return None
    s = str(text).strip().replace(',', '')
    m = re.search(r'([\d.]+)\s*([万亿]?)', s)
    if not m:
        return None
    try:
        v = float(m.group(1))
    except ValueError:
        return None
    unit = m.group(2)
    return int(v * (10000 if unit == '万' else 100000000 if unit == '亿' else 1))


def fetch_taptap_reserve(week, today, dry=False):
    """TapTap 安卓预约榜 TOP10：JSON-LD 取榜单，详情页取预约量/供应商。"""
    html = http_get('https://www.taptap.cn/top/reserve')
    m = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    if not m:
        print('  [WARN] TapTap 预约榜未找到 JSON-LD')
        return []
    try:
        ld = json.loads(m.group(1))
    except Exception as e:
        print(f'  [WARN] TapTap JSON-LD 解析失败: {e}')
        return []
    items = [x for x in (ld.get('itemListElement') or []) if x.get('url')][:10]
    if len(items) < 5:
        print(f'  [WARN] TapTap 预约榜只有 {len(items)} 条，未达 5 条')
        return []

    prev = {} if dry else load_sheet('games')
    prev_rows = {r.get('产品'): r for r in (prev.get('taptap_reserve') or []) if isinstance(r, dict)}
    rows = []
    for item in items:
        name = item.get('name') or ''
        url = item.get('url') or ''
        app_id = url.rstrip('/').split('/')[-1]
        try:
            detail = http_get(f'https://www.taptap.cn/app/{app_id}?os=android')
        except Exception as e:
            print(f'  [WARN] TapTap 详情 {app_id} 抓取失败: {type(e).__name__}')
            detail = ''
        rm = re.search(
            r'app-basic-info__title[^>]*>\s*<span[^>]*>预约</span>\s*</div>\s*<span[^>]*app-basic-info__value[^>]*>\s*([^<]+)',
            detail, re.S)
        reserve_text = rm.group(1).strip() if rm else ''
        sm = re.search(r'供应商\s*([^<\n]+)', detail)
        supplier = sm.group(1).strip() if sm else ''
        count = parse_count(reserve_text)
        delta = ''
        old = prev_rows.get(name)
        if count is not None and old:
            old_count = parse_count(old.get('预约量'))
            if old_count is not None:
                delta = count - old_count
        rows.append({
            '产品': name,
            '公司': supplier,
            '预约量': reserve_text,
            '周增量': delta,
            '截止日': today.isoformat(),
        })
        print(f'  TapTap {name}: 预约 {reserve_text or "--"} / {supplier or "--"}')
    return rows


def count_nppa_table(html):
    """数版号公示页表格数据行（<tr ... class="item">）。"""
    return len(re.findall(r'<tr[^>]*class=["\']item["\'][^>]*>', html, re.I))


def nppa_approval_date(html):
    m = re.search(r'(\d{4})年(\d{1,2})月(\d{1,2})日', html)
    return f'{int(m.group(1))}-{int(m.group(2)):02d}-{int(m.group(3)):02d}' if m else ''


def fetch_license_counts(today):
    """国家新闻出版署：最新国产 / 进口网络游戏审批数量。"""
    base = 'https://www.nppa.gov.cn/bsfw/jggs/yxspjg/'
    out = {}
    try:
        domestic_list = http_get(base + 'gcwlyxspxx/')
        links = re.findall(r'href="([^"]+)"[^>]*>\s*(\d{4})年(\d{1,2})月份?国产网络游戏审批信息', domestic_list)
        if links:
            href, y, m = links[0]
            url = urllib.parse.urljoin(base + 'gcwlyxspxx/', href)
            detail = http_get(url)
            out['domestic'] = {
                'count': count_nppa_table(detail),
                'title': f'{y}年{int(m)}月国产网络游戏审批信息',
                'date': nppa_approval_date(detail) or f'{y}-{int(m):02d}',
            }
    except Exception as e:
        print(f'  [WARN] 国产版号抓取失败: {type(e).__name__}: {str(e)[:80]}')
    try:
        import_list = http_get(base + 'jkwlyxspxx/')
        links = re.findall(r'href="([^"]+)"[^>]*>\s*(\d{4})年进口网络游戏审批信息', import_list)
        if links:
            href, y = links[0]
            url = urllib.parse.urljoin(base + 'jkwlyxspxx/', href)
            detail = http_get(url)
            out['import'] = {
                'count': count_nppa_table(detail),
                'title': f'{y}年进口网络游戏审批信息',
                'date': nppa_approval_date(detail) or y,
            }
    except Exception as e:
        print(f'  [WARN] 进口版号抓取失败: {type(e).__name__}: {str(e)[:80]}')
    return out


def promote_sheet(week, sheet, payload, check):
    """抓数铁律：staging → 回读校验 → 才写生产。check(staged) 返回问题列表。"""
    data = json.dumps(payload, ensure_ascii=False)
    sql(
        "INSERT INTO public.media_dashboard_staging (week, sheet, data, updated_at) "
        "VALUES (%s, %s, %s::jsonb, now()) "
        "ON CONFLICT (week, sheet) DO UPDATE SET data=EXCLUDED.data, updated_at=now()",
        [week, sheet, data], timeout=120,
    )
    rows = sql(
        "SELECT data FROM public.media_dashboard_staging WHERE week=%s AND sheet=%s",
        [week, sheet], timeout=60,
    )
    staged = rows[0]['data'] if rows else {}
    problems = check(staged)
    if problems:
        print(f'[ABORT] {sheet} staging 校验失败：{"; ".join(problems)}，保留生产旧数据')
        return False
    sql(
        "INSERT INTO public.media_dashboard (week, sheet, data, updated_at) "
        "VALUES (%s, %s, %s::jsonb, now()) "
        "ON CONFLICT (week, sheet) DO UPDATE SET data=EXCLUDED.data, updated_at=now()",
        [week, sheet, data], timeout=120,
    )
    print(f'[OK] {sheet} 已写入生产')
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--week', default='')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    today = beijing_today()
    week = args.week or iso_week(today)
    print(f'[媒体看板] 周次={week} 数据截止={today.isoformat()}')

    # --dry 本地试跑不连库，避免无 psycopg2 环境直接报错
    control = {} if args.dry else load_sheet('control', week)

    board = control.get('board') or []
    index = {r.get('指数'): r for r in board if isinstance(r, dict)}
    for name, _secid in TARGETS:
        index.setdefault(name, {'指数': name, '涨跌幅(%)': '', '截止日': ''})

    subs = control.get('subindustries') or []
    sub_index = {r.get('行业'): r for r in subs if isinstance(r, dict)}
    for name, _secid in SUB_TARGETS:
        sub_index.setdefault(name, {'行业': name, '涨跌幅(%)': '', '截止日': ''})

    def fill_rows(targets, store, label):
        ok = 0
        for name, secid in targets:
            series = fetch_kline(secid)
            pct, cutoff = weekly_change(series, today)
            if pct is None:
                print(f'  {label}{name}: 未取到有效周涨跌幅，保留原值')
                continue
            store[name]['涨跌幅(%)'] = pct
            store[name]['截止日'] = cutoff
            ok += 1
            print(f'  {label}{name}: {pct}% (截止 {cutoff})')
        return ok

    fetched = fill_rows(TARGETS, index, '')
    sub_fetched = fill_rows(SUB_TARGETS, sub_index, '申万二级·')

    control['board'] = [index[n] for n, _ in TARGETS]
    control['subindustries'] = [sub_index[n] for n, _ in SUB_TARGETS]
    control['week'] = week
    control['period'] = f'{week_bounds(today)[0].isoformat()} 至 {week_bounds(today)[1].isoformat()}'
    control['cutoff'] = today.isoformat()
    control['watchlist'] = WATCHLIST

    # 校验：板块 / 五子行业各至少 2 个数值型，否则不动生产
    def numeric_count(rows, key):
        return sum(1 for r in rows if isinstance(r.get('涨跌幅(%)'), (int, float)))

    board_num = numeric_count(control['board'], '指数')
    sub_num = numeric_count(control['subindustries'], '行业')
    if fetched < 2 or board_num < 2 or sub_fetched < 2 or sub_num < 2:
        print(f'[ABORT] 有效指数 {fetched}（数值 {board_num}）/ 有效子行业 {sub_fetched}（数值 {sub_num}），未达 2 个，保留生产旧数据')
        return 2

    if args.dry:
        print('[DRY] ' + json.dumps({k: control.get(k) for k in ('week', 'period', 'cutoff', 'board', 'subindustries', 'watchlist')}, ensure_ascii=False))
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
    # staging 回读校验：键齐全 + 行数正确 + 关键字段数值有效，任一不过不写生产
    problems = []
    if staged.get('week') != week:
        problems.append(f"week={staged.get('week')!r}")
    if len(staged.get('board') or []) != len(TARGETS):
        problems.append(f"board={len(staged.get('board') or [])}")
    if len(staged.get('subindustries') or []) != len(SUB_TARGETS):
        problems.append(f"subindustries={len(staged.get('subindustries') or [])}")
    if numeric_count(staged.get('board') or [], '指数') < 2:
        problems.append('board 数值不足 2')
    if numeric_count(staged.get('subindustries') or [], '行业') < 2:
        problems.append('subindustries 数值不足 2')
    if problems:
        print(f'[ABORT] staging 校验失败：{"; ".join(problems)}，保留生产旧数据')
        return 2

    sql(
        "INSERT INTO public.media_dashboard (week, sheet, data, updated_at) "
        "VALUES (%s, 'control', %s::jsonb, now()) "
        "ON CONFLICT (week, sheet) DO UPDATE SET data=EXCLUDED.data, updated_at=now()",
        [week, payload], timeout=120,
    )
    print('[OK] 看板控制页（周次/区间/截止日/三大指数/五子行业/观察池）已写入生产')

    # 游戏 sheet：TapTap 安卓预约榜 TOP10（原始 HTML 的 JSON-LD + 详情页预约量/供应商）
    games = {} if args.dry else load_sheet('games', week)
    taptap = fetch_taptap_reserve(week, today, args.dry)
    if len(taptap) < 5:
        print(f'[ABORT] TapTap 预约榜只抓到 {len(taptap)} 条，保留 games 旧数据')
        return 2
    games['taptap_reserve'] = taptap
    if args.dry:
        print('[DRY] taptap_reserve=' + json.dumps(taptap[:2], ensure_ascii=False))
        return 0
    ok = promote_sheet(week, 'games', games, lambda s: (
        [] if len(s.get('taptap_reserve') or []) >= 5
        and sum(1 for r in s['taptap_reserve'] if r.get('预约量')) >= 5
        else ['taptap_reserve 行数或预约量不足 5']
    ))

    # 宏观 sheet：国家新闻出版署版号发放数量（国产 / 进口）
    macro = {} if args.dry else load_sheet('macro', week)
    rows = list(macro.get('macro_rows') or [])
    license_data = fetch_license_counts(today)
    if not license_data:
        print('[ABORT] 版号数据未抓到，保留 macro 旧数据')
        return 2 if not args.dry else 0
    lic = {r.get('指标'): r for r in rows if isinstance(r, dict)}
    for empty in MACRO_EMPTY_ROWS:
        lic.setdefault(empty['指标'], dict(empty))
    row = lic.setdefault('版号发放数量（国产/进口）', {
        '指标': '版号发放数量（国产/进口）', '频率': '周',
        '来源': '国家新闻出版署', '阈值/触发': '单周 >80 或 <20 报警',
    })
    domestic = license_data.get('domestic') or {}
    imported = license_data.get('import') or {}
    row['本周值'] = f"国产 {domestic.get('count', '')} / 进口 {imported.get('count', '')}"
    row['截止日'] = domestic.get('date') or ''
    row['文件标题'] = domestic.get('title') or ''
    for name, val in (('国产版号文件', domestic), ('进口版号文件', imported)):
        if val.get('title'):
            other = dict(row)
            other['指标'] = name
            other['本周值'] = val.get('count', '')
            other['截止日'] = val.get('date', '')
            other['文件标题'] = val.get('title')
            lic.setdefault(name, other)
    macro['macro_rows'] = [lic[k] for k in [
        '版号发放数量（国产/进口）', '国产版号文件', '进口版号文件',
        '电影备案立项数', '微短剧备案数', '广告市场刊例花费同比',
        '社零-文化办公用品类', '政策文件发布',
    ] if k in lic]
    if args.dry:
        print('[DRY] macro_rows=' + json.dumps(macro['macro_rows'][:3], ensure_ascii=False))
        return 0
    ok2 = promote_sheet(week, 'macro', macro, lambda s: (
        [] if len(s.get('macro_rows') or []) >= 3
        and any('国产' in str(r.get('本周值', '')) for r in s['macro_rows'])
        else ['macro_rows 未包含国产版号数量']
    ))
    return 0 if (ok and ok2) else 2


if __name__ == '__main__':
    sys.exit(main())
