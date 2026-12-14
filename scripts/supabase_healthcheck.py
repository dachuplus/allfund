#!/usr/bin/env python3
"""
Supabase DB 真实 SQL 探活 + 自动重启自愈（减负 C 方案 v2）。

背景：
    免费共享 Postgres 实例会间歇性卡死。2026-12-13/14 两次故障中，
    控制面 /health?services=db,rest,pooler,auth 全部显示 ACTIVE_HEALTHY，
    但真实 SQL（SELECT count(*) FROM fund_scores）返回 HTTP 544
    "Connection terminated due to connection timeout"，登录 / 基金评分表全部不可用。
    Postgres 日志里大量 SQLSTATE 57014 statement timeout，且 application_name=postgrest，
    连 user_portfolios / blocked_users 这种单行简单查询都在 PARSE/BIND 阶段超时
    ——说明卡的是 PostgREST/pooler/DB 后端整体，不是某一条慢 SQL。

v2 关键改动（2026-12-14）：
    - 判定依据改为【真实 SQL 查询】，/health 探针只作为参考信息打印，绝不参与判定。
    - 连续 N 次（默认 3 次，间隔 60s）真实 SQL 失败才重启；单次抖动不误杀。
    - 重启后必须连续 N 次真实 SQL 成功才算恢复；看到一次绿就退出是 2026-11-27 的教训。
    - SQL 查询超时默认 20s，失败快速返回，不让探活本身挂住 25 分钟的 workflow。
    - 管理 API 401/403 视为配置错误直接退出（不是 DB 故障，不能重启掩盖）。

零第三方依赖（urllib 标准库），本地和 CI 均可跑。
环境变量：SUPABASE_MGMT_TOKEN（或 SUPABASE_PAT / SUPABASE_ACCESS_TOKEN）、SUPABASE_PROJECT_REF。
用法：
    python3 scripts/supabase_healthcheck.py                  # 连续3次真实SQL失败则重启
    python3 scripts/supabase_healthcheck.py --dry-run        # 只探活不重启
    python3 scripts/supabase_healthcheck.py --once           # 只跑一次探活，返回0=健康/1=不健康
    python3 scripts/supabase_healthcheck.py --threshold 3 --interval 60 --max-wait 900
"""
import os
import sys
import json
import time
import argparse
import datetime
import urllib.request
import urllib.error

PROJECT_REF = os.environ.get("SUPABASE_PROJECT_REF", "tqhtegazxykkqfcpejky")
BASE = os.environ.get("SUPABASE_MGMT_BASE_URL", f"https://api.supabase.com/v1/projects/{PROJECT_REF}")
HEALTH_URL = BASE + "/health?services=db,rest,pooler,auth"
QUERY_URL = BASE + "/database/query"
RESTART_URL = BASE + "/restart"
# 轻量真实查询：只做一次聚合，不扫大表全字段；count 列必然返回一行，便于判断响应完整性。
HEALTH_SQL = os.environ.get(
    "SUPABASE_HEALTH_SQL",
    "SELECT count(*)::int AS cnt FROM public.fund_scores",
)


def _token():
    for k in ("SUPABASE_MGMT_TOKEN", "SUPABASE_PAT", "SUPABASE_ACCESS_TOKEN"):
        v = os.environ.get(k, "").strip().strip('"')
        if v:
            return v
    raise RuntimeError("缺少 SUPABASE_MGMT_TOKEN / SUPABASE_PAT / SUPABASE_ACCESS_TOKEN")


def _ts():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat(timespec="seconds")


def _req(url, method="GET", timeout=30, body=None):
    token = _token()
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        url, method=method, data=data,
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json",
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read().decode(errors="replace")
        return r.status, (json.loads(raw) if raw else None)


def sql_probe(timeout=20):
    """真实 SQL 探活。返回 (healthy: bool, 详情 dict)。鉴权失败抛 RuntimeError。"""
    started = time.monotonic()
    try:
        status, body = _req(QUERY_URL, method="POST", timeout=timeout, body={"query": HEALTH_SQL})
    except urllib.error.HTTPError as e:
        raw = e.read().decode(errors="replace")[:200]
        if e.code in (401, 403):
            raise RuntimeError(f"管理 API 鉴权失败 HTTP {e.code}: {raw}")
        return False, {"http": e.code, "error": raw, "ms": int((time.monotonic() - started) * 1000)}
    except Exception as e:
        return False, {"error": f"{type(e).__name__}: {str(e)[:200]}",
                       "ms": int((time.monotonic() - started) * 1000)}

    if status in (401, 403):
        raise RuntimeError(f"管理 API 鉴权失败 HTTP {status}: {str(body)[:200]}")
    elapsed = int((time.monotonic() - started) * 1000)
    if status != 200:
        return False, {"http": status, "raw": str(body)[:200], "ms": elapsed}

    cnt = None
    if isinstance(body, list) and body and isinstance(body[0], dict):
        cnt = body[0].get("cnt")
    elif isinstance(body, dict):
        cnt = body.get("cnt")
    try:
        cnt = int(cnt) if cnt is not None else None
    except (TypeError, ValueError):
        cnt = None
    if cnt is None or cnt < 0:
        return False, {"unexpected": str(body)[:200], "ms": elapsed}
    return True, {"cnt": cnt, "ms": elapsed}


def control_plane_health():
    """仅用于日志参考：已知 db 卡死时这里仍可能是 ACTIVE_HEALTHY，绝不参与判定。"""
    try:
        status, body = _req(HEALTH_URL, timeout=15)
        if status != 200 or not isinstance(body, list):
            return {"http": status, "raw": str(body)[:120]}
        return {row.get("name"): {"healthy": row.get("healthy"), "status": row.get("status")}
                for row in body if isinstance(row, dict)}
    except Exception as e:
        return {"error": f"{type(e).__name__}: {str(e)[:120]}"}


def probe(sql_timeout=20):
    ok, detail = sql_probe(timeout=sql_timeout)
    return ok, {"sql": detail, "control_plane_only": control_plane_health()}


def restart():
    status, body = _req(RESTART_URL, method="POST", timeout=60)
    return status, body


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--threshold", type=int, default=3, help="连续 N 次真实 SQL 失败才重启（默认 3）")
    ap.add_argument("--interval", type=int, default=60, help="探测间隔秒（默认 60）")
    ap.add_argument("--sql-timeout", type=int, default=20, help="单次真实 SQL 探活超时秒（默认 20）")
    ap.add_argument("--max-wait", type=int, default=900, help="重启后等待恢复最长秒（默认 900）")
    ap.add_argument("--stable-checks", type=int, default=3, help="重启后连续 N 次真实 SQL 成功才判恢复（默认 3）")
    ap.add_argument("--verify-interval", type=int, default=30, help="重启后每次复检间隔秒（默认 30）")
    ap.add_argument("--dry-run", action="store_true", help="只探活，不执行重启")
    ap.add_argument("--once", action="store_true", help="只探活一次：0=健康，1=不健康")
    args = ap.parse_args()

    print(f"[DB探活] {_ts()} 开始：判定依据=真实SQL({HEALTH_SQL})，"
          f"连续 {args.threshold} 次失败才重启，dry_run={args.dry_run}", flush=True)

    consecutive = 0
    for i in range(args.threshold if not args.once else 1):
        ok, info = probe(args.sql_timeout)
        print(f"[DB探活] {_ts()} 第 {i+1} 次: real_sql={ok} "
              f"详情={json.dumps(info, ensure_ascii=False)}", flush=True)
        if ok:
            print(f"[DB探活] {_ts()} 真实 SQL 通过，无需重启，退出。", flush=True)
            return 0
        if args.once:
            return 1
        consecutive += 1
        if i < (args.threshold - 1):
            time.sleep(args.interval)

    if consecutive < args.threshold:
        print(f"[DB探活] 连续失败次数 {consecutive} < 阈值 {args.threshold}，不重启。", flush=True)
        return 0

    print(f"[DB探活] {_ts()} 连续 {consecutive} 次真实 SQL 失败，判定数据面卡死"
          f"（注意：控制面可能仍显示健康）。", flush=True)
    if args.dry_run:
        print("[DB探活] dry-run 模式，跳过重启。", flush=True)
        return 1

    print(f"[DB探活] {_ts()} 调用 POST {RESTART_URL} ...", flush=True)
    try:
        status, body = restart()
        print(f"[DB探活] 重启请求 HTTP {status} 响应={str(body)[:200]}", flush=True)
    except urllib.error.HTTPError as e:
        print(f"[DB探活] 重启请求失败 HTTP {e.code}: {e.read().decode()[:300]}", flush=True)
        return 2
    except Exception as e:
        print(f"[DB探活] 重启请求异常 {type(e).__name__}: {str(e)[:200]}", flush=True)
        return 2

    # 必须连续 N 次真实 SQL 成功才算恢复。2026-11-27 教训：单次绿后 1 分钟又挂。
    waited = 0
    step = max(1, args.verify_interval)
    streak = 0
    while waited < args.max_wait:
        time.sleep(step)
        waited += step
        ok, info = probe(args.sql_timeout)
        streak = streak + 1 if ok else 0
        print(f"[DB探活] {_ts()} 重启后 +{waited}s: real_sql={ok} "
              f"详情={json.dumps(info, ensure_ascii=False)} 连续成功={streak}/{args.stable_checks}", flush=True)
        if streak >= args.stable_checks:
            print(f"[DB探活] {_ts()} 真实 SQL 连续 {streak} 次通过，自愈成功（耗时 {waited}s）。", flush=True)
            return 0
    print(f"[DB探活] {_ts()} 重启后等待 {args.max_wait}s 仍未稳定恢复，需人工介入。", flush=True)
    return 3


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RuntimeError as e:
        print(f"[DB探活] 配置错误，退出：{e}", file=sys.stderr, flush=True)
        sys.exit(2)
