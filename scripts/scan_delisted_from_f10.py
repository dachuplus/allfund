#!/usr/bin/env python3
"""从东财 f10（pingzhongdata）扫描全市场基金代码，找出已下架/清盘基金（2026-12-07 新增）。

用户要求（2026-12-07）
----------------------
不依赖网上搜的行业统计名单，全部从数据接口拉。
核心事实（实测）：
  - pingzhongdata/{code}.js 对「全市场存在过的基金」（含已清盘）都返回 200 + 完整历史数据；
  - 对不存在的代码返回 301（空）。
  - 主列表 fundcode_search.js 只列存续基金。
故：扫描 pingzhongdata 得到「全市场代码全集」，减去主列表 = 已下架/清盘基金代码。

扫描范围（控制请求量）
----------------------
公募场外代码集中在 000000-029999（约 3 万）+ 03xxxx；场内 15xxxx/16xxxx；
老代码 10-97xxxx 各前缀散布（多为分级/封闭/理财，量小）。
默认扫 000000-029999 + 150000-169999（约 4.6 万请求），覆盖绝大多数基金。
可用 --range/--codes 调整。并发默认 32（实测 f10 可承受，100 请求/20 并发无失败）。

输出
----
  --out <json>  写出扫描结果 {code: {name, last_nav_date, has_data}}
  --dry-run     只扫描不写库
脚本不做任何生产写库；写库由 sync_delisted_funds.py 完成（保持 staging→校验→生产铁律）。

用法：
  PY=/Users/maoshanbo/.workbuddy/binaries/python/envs/default/bin/python3
  $PY scripts/scan_delisted_from_f10.py --range 000000-029999 --out /tmp/f10_scan.json
  $PY scripts/scan_delisted_from_f10.py --range 018900-018999 --dry-run   # 小段验证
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

HEAD = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        'Referer': 'https://fund.eastmoney.com/'}
PZ_URL = 'https://fund.eastmoney.com/pingzhongdata/{code}.js'
MASTER_URL = 'https://fund.eastmoney.com/js/fundcode_search.js'

# 进程级连接统计
_stat = {'ok': 0, 'miss': 0, 'err': 0, 'total': 0}


def fetch(url, timeout=12):
    req = urllib.request.Request(url, headers=HEAD)
    r = urllib.request.urlopen(req, timeout=timeout)
    return r.status, r.read()


def parse_pz(body):
    """返回 (name, last_nav_date)。"""
    name = ''
    last = ''
    m = re.search(r'var fS_name\s*=\s*"([^"]*)"', body)
    if m:
        name = m.group(1)
    m = re.search(r'var Data_netWorthTrend\s*=\s*(\[.*?\]);', body, re.S)
    if m:
        try:
            tr = json.loads(m.group(1))
            if tr and tr[-1].get('x'):
                last = datetime.datetime.fromtimestamp(tr[-1]['x'] / 1000, datetime.timezone.utc).date().isoformat()
        except Exception:
            pass
    return name, last


def probe(code):
    _stat['total'] += 1
    try:
        status, raw = fetch(PZ_URL.format(code=code))
        if status == 200 and raw:
            body = raw.decode('utf-8', 'ignore')
            # 排除重定向到首页的空壳（某些不存在代码返回 200 但是 HTML）
            if 'fS_name' not in body:
                _stat['miss'] += 1
                return (code, None)
            name, last = parse_pz(body)
            _stat['ok'] += 1
            return (code, {'name': name, 'last_nav_date': last, 'has_data': True})
        _stat['miss'] += 1
        return (code, None)
    except urllib.error.HTTPError as e:
        _stat['miss'] += 1
        return (code, None)
    except Exception:
        _stat['err'] += 1
        return (code, None)


def expand_range(spec):
    a, b = spec.split('-')
    ai, bi = int(a), int(b)
    if bi < ai:
        raise ValueError(f'范围倒置: {spec}')
    return [f'{i:06d}' for i in range(ai, bi + 1)]


def load_master():
    _, raw = fetch(MASTER_URL, timeout=30)
    txt = raw.decode('utf-8-sig', 'ignore')
    arr = json.loads(re.search(r'var r\s*=\s*(\[.*\])\s*;?', txt, re.S).group(1))
    return {row[0]: row[2] for row in arr}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--range', help='扫描代码段，如 000000-029999（可多次）', action='append', default=[])
    ap.add_argument('--codes', help='代码清单文件（每行一个），与 --range 合并')
    ap.add_argument('--out', help='扫描结果 JSON 路径')
    ap.add_argument('--workers', type=int, default=32)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    codes = []
    for r in args.range:
        codes.extend(expand_range(r))
    if args.codes:
        with open(args.codes) as fh:
            codes.extend([x.strip() for x in fh if x.strip() and x.strip().isdigit()])
    codes = sorted(set(codes))
    if not codes:
        ap.print_help()
        sys.exit(0)
    print(f'待扫描代码 {len(codes)} 个，并发 {args.workers}', flush=True)

    t0 = time.time()
    found = {}
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(probe, c) for c in codes]
        for i, fut in enumerate(as_completed(futs), 1):
            code, info = fut.result()
            if info:
                found[code] = info
            if i % 2000 == 0:
                el = time.time() - t0
                print(f'  {i}/{len(codes)}  命中 {len(found)}  有数据 {_stat["ok"]}  '
                      f'无数据 {_stat["miss"]}  错误 {_stat["err"]}  {el:.0f}s', flush=True)

    print(f'\n扫描完成: {len(codes)} 个代码，pingzhongdata 有数据 {len(found)} 个，'
          f'耗时 {time.time()-t0:.0f}s', flush=True)

    master = load_master()
    # 代码归一化：场内裸码，场外 .OF（与 canonical_fund_code 一致）
    def canonical(c):
        return c if (c.startswith('5') or c.startswith('15') or c.startswith('16')) else c + '.OF'
    master_c = set(canonical(c) for c in master)

    delisted = {}
    for code, info in found.items():
        key = canonical(code)
        if key not in master_c:
            delisted[key] = {
                'name': info['name'],
                'last_nav_date': info['last_nav_date'],
                'master_name': master.get(code, ''),
            }
    print(f'主列表存续 {len(master)}；f10 扫描命中 {len(found)}；'
          f'其中主列表已下架/清盘 {len(delisted)} 只', flush=True)

    payload = {
        'scanned_at': datetime.datetime.now(datetime.timezone.utc).astimezone().isoformat(),
        'scan_ranges': args.range,
        'scanned_codes': len(codes),
        'f10_has_data': len(found),
        'master_count': len(master),
        'delisted_count': len(delisted),
        'delisted': delisted,
    }
    if args.out:
        with open(args.out, 'w', encoding='utf-8') as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
        print(f'结果已写 {args.out}', flush=True)

    if args.dry_run:
        print('\n[dry-run] 前 20 只下架基金:', flush=True)
        for k, v in list(delisted.items())[:20]:
            print(f'  {k:<12} {v["name"][:24]:<26} 最后净值 {v["last_nav_date"]}', flush=True)


if __name__ == '__main__':
    main()
