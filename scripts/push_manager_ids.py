#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把基金经理跳转映射推送到独立数据分支 manager-data（不碰 main，避开字节一致对账）。

目标路径（manager-data 分支）：
  manager_ids.json   前端优先读这份（同源代理 /api/manager-ids → jsDelivr → raw）

前端读取顺序：同源代理 → jsDelivr CDN → raw CDN → 本地 public 基线。
CI 每晚 build_manager_ids.py 生成本地文件后调用本脚本推送，推完前端即时读到最新，
无需重新部署前端（与 category-data 同款模式）。

用法：
  python3 scripts/push_manager_ids.py --src public/manager_ids.json
  GITHUB_TOKEN=<pat> python3 scripts/push_manager_ids.py --src public/manager_ids.json
"""
import argparse
import base64
import json
import os
import sys
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError

API = "https://api.github.com"
OWNER = "dachuplus"
REPO = "allfund"
BRANCH = "manager-data"
TARGET = "manager_ids.json"


def load_token():
    t = os.environ.get("GITHUB_TOKEN", "").strip()
    if t:
        return t
    env = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env.local")
    if os.path.exists(env):
        for line in open(env, encoding="utf-8"):
            if line.strip().startswith("GITHUB_TOKEN="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


TOKEN = load_token()
if not TOKEN:
    sys.exit("缺少 GITHUB_TOKEN")
H = {"Authorization": f"token {TOKEN}", "Accept": "application/vnd.github.v3+json",
     "Content-Type": "application/json", "User-Agent": "allfund-manager-ids-push"}


def api(method, path, body=None, retries=4):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = Request(f"{API}{path}", data=data, headers=H, method=method)
    for i in range(retries):
        try:
            with urlopen(req, timeout=60) as r:
                raw = r.read().decode()
                return json.loads(raw) if raw else None
        except HTTPError as e:
            if e.code in (400, 502, 503, 504) and i < retries - 1:
                time.sleep(1.5 * (i + 1)); continue
            raise
        except Exception:
            if i < retries - 1:
                time.sleep(1.5 * (i + 1)); continue
            raise


def ensure_branch():
    """manager-data 是独立数据分支，首次运行时不存在，需基于默认分支创建。"""
    try:
        api("GET", f"/repos/{OWNER}/{REPO}/git/ref/heads/{BRANCH}")
        return
    except HTTPError as e:
        if e.code != 404:
            raise
    repo = api("GET", f"/repos/{OWNER}/{REPO}")
    base = repo.get("default_branch") or "main"
    ref = api("GET", f"/repos/{OWNER}/{REPO}/git/ref/heads/{base}")
    sha = ref.get("object", {}).get("sha", "")
    if not sha:
        sys.exit(f"建分支失败：取不到 {base} 的 sha")
    api("POST", f"/repos/{OWNER}/{REPO}/git/refs", {
        "ref": f"refs/heads/{BRANCH}",
        "sha": sha,
    })
    print(f"已创建分支 {BRANCH}（基于 {base} {sha[:8]}）")


def put_file(path, content_bytes, message):
    """用 Contents API 写文件（存在则更新，需 sha）。"""
    b64 = base64.b64encode(content_bytes).decode()
    try:
        cur = api("GET", f"/repos/{OWNER}/{REPO}/contents/{path}?ref={BRANCH}")
        sha = cur.get("sha")
    except HTTPError as e:
        if e.code == 404:
            sha = None
        else:
            raise
    body = {"message": message, "content": b64, "branch": BRANCH}
    if sha:
        body["sha"] = sha
    r = api("PUT", f"/repos/{OWNER}/{REPO}/contents/{path}", body)
    return r.get("content", {}).get("sha", "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="本地 manager_ids.json 路径")
    args = ap.parse_args()

    raw = open(args.src, "rb").read()
    payload = json.loads(raw.decode("utf-8"))
    # 推送前校验：结构完整性，避免脏数据上 CDN
    if not isinstance(payload, dict):
        sys.exit("校验失败：映射不是对象，拒绝推送")
    if len(payload) < 10000:
        sys.exit(f"校验失败：基金代码数仅 {len(payload)}（<10000），拒绝推送")
    sample_key = next(iter(payload))
    sample_val = payload[sample_key]
    # 结构：{基金代码: {姓名: 经理ID字符串}}
    if not isinstance(sample_val, dict) or not all(
        isinstance(k, str) and isinstance(v, str) and v.isdigit()
        for k, v in sample_val.items()
    ):
        sys.exit("校验失败：结构异常（期望 {code:{name:'数字ID'}}），拒绝推送")

    ensure_branch()
    sha = put_file(TARGET, raw, f"经理跳转映射 {len(payload)} 只基金")
    print(f"推送完成: {BRANCH}/{TARGET} sha={sha[:12]}")
    print(f"CDN: https://cdn.jsdelivr.net/gh/{OWNER}/{REPO}@{BRANCH}/{TARGET}")


if __name__ == "__main__":
    main()
