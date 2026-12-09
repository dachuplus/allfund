#!/usr/bin/env python3
"""
构建基金经理跳转映射 public/manager_ids.json

用途：
    基金评分表（/tools/fund）的「基金经理」列当前跳站内图鉴（/tools/manager?name=），
    用户要求改为直接跳天天基金经理页 https://fund.eastmoney.com/manager/{id}.html。
    本脚本生成静态映射，供前端按 (基金代码, 经理姓名) 查 ID。

数据源与消歧：
    1) 线上边缘函数 /api/fund-managers?ft=all&full=1 —— 返回全量约 4400 位经理，
       每位含 id / name / fundCodes[]，已归一化，无需重写东财 JSONP 解析。
    2) 生产 fund_scores(c, fund_manager) —— 每只基金当前显示的管理人姓名。
    按 fundCodes 把每位经理挂到其管理的所有基金代码下；再用 fund_scores 的
    fund_manager 姓名与该基金代码下的候选经理姓名精确比对，消歧同名（选姓名一致者）。

产物结构：
    { "基金代码": { "经理姓名": "经理ID", ... }, ... }
    - 代码用 6 位裸码（去 .OF 后缀），与前端 fund.c.split('.')[0] 对齐。
    - 多经理基金（fund_manager 含顿号）按 UI 显示整串无法匹配时，前端降级到图鉴。

运行：
    python3 scripts/build_manager_ids.py [--api https://www.dachu.me/api/fund-managers]
产物：
    public/manager_ids.json（vite build 自动拷入 dist/）
"""
import os
import sys
import json
import argparse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "manager_ids.json")

DEFAULT_API = "https://www.dachu.me/api/fund-managers?ft=all&full=1"


def load_env():
    """env.setdefault：.env.local 优先，绝不覆盖已有环境变量（铁律）。"""
    path = os.path.join(ROOT, ".env.local")
    if not os.path.exists(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k, v.strip().strip('"').strip("'"))


def bare_code(c):
    """基金代码归一为 6 位裸码（去 .OF 等后缀）。"""
    return str(c or "").strip().split(".")[0]


def fetch_managers(api):
    print(f"拉取全量经理：{api}", flush=True)
    req = urllib.request.Request(api, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.loads(r.read().decode("utf-8"))
    if not data.get("ok"):
        raise RuntimeError("经理接口返回 ok=false: " + str(data.get("error")))
    arr = data.get("data") or []
    print(f"  经理数：{len(arr)}", flush=True)
    return arr


def build_mapping(managers, fund_rows):
    # code -> [(name, id), ...]
    candidates = {}
    for m in managers:
        mid = str(m.get("id") or "").strip()
        name = str(m.get("name") or "").strip()
        if not mid or not name:
            continue
        for c in (m.get("fundCodes") or []):
            code = bare_code(c)
            if not code:
                continue
            candidates.setdefault(code, []).append((name, mid))

    # 用生产 fund_manager 姓名消歧：同名多选一时，取姓名完全一致者
    mapping = {}
    for row in fund_rows:
        code = bare_code(row.get("c"))
        fm = str(row.get("fund_manager") or "").strip()
        if not code or not fm:
            continue
        cands = candidates.get(code, [])
        if not cands:
            continue
        id_by_name = {}
        for name, mid in cands:
            id_by_name.setdefault(name, mid)
        # fund_manager 可能含顿号多经理；整串匹配不到时，逐段匹配能匹配的
        if fm in id_by_name:
            mapping.setdefault(code, {})[fm] = id_by_name[fm]
        else:
            parts = [p.strip() for p in fm.replace("，", "、").split("、") if p.strip()]
            hit = False
            for p in parts:
                if p in id_by_name:
                    mapping.setdefault(code, {})[p] = id_by_name[p]
                    hit = True
            if not hit:
                # 姓名完全对不上（历史经理已变更）：取候选首位作为兜底
                first_name, first_id = cands[0]
                mapping.setdefault(code, {})[fm] = first_id
    return mapping


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default=DEFAULT_API)
    args = ap.parse_args()

    load_env()
    managers = fetch_managers(args.api)

    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    from _db import run_sql
    fund_rows = run_sql(
        "SELECT c, fund_manager FROM public.fund_scores "
        "WHERE fund_manager IS NOT NULL AND fund_manager <> ''"
    )
    print(f"  生产基金（有经理）：{len(fund_rows)}", flush=True)

    mapping = build_mapping(managers, fund_rows)
    print(f"生成映射基金代码：{len(mapping)}", flush=True)

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(mapping, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(OUT)
    print(f"已写入 {OUT}（{size} 字节）", flush=True)


if __name__ == "__main__":
    main()
