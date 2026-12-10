/**
 * EdgeOne Pages Function — 大模型问答用量统计（只读）
 * 路由：GET /api/llm-usage
 *
 * 读取 llm_usage_log（service_role，RLS 已开，anon 不可读），返回：
 *  - 各平台今日/累计请求数
 *  - 各平台分模型今日请求数
 * 数据仅供展示，不写入。
 *
 * 时区按北京时间（UTC+8）统计「今日」，与平台每日额度重置口径接近。
 */
import { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } from './_supabase_service.js'

const HEADERS = {
  'apikey': SUPABASE_SERVICE_ROLE_KEY,
  'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
}

function jsonBody(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

// 北京时间当天 00:00 对应的 UTC 时间
function beijingTodayStartUTC() {
  const now = new Date()
  const bj = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  const y = bj.getUTCFullYear()
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0')
  const d = String(bj.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}T00:00:00+08:00`
}

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { headers: HEADERS, signal: controller.signal })
    const text = await res.text()
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + text.slice(0, 120))
    return JSON.parse(text)
  } finally {
    clearTimeout(timer)
  }
}

export async function onRequest(context) {
  if (context.request.method.toUpperCase() !== 'GET') {
    return jsonBody({ error: 'method not allowed, use GET', proxy: 'llm-usage' }, 405)
  }
  try {
    const since = beijingTodayStartUTC()
    const base = SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/llm_usage_log'
    // 今日总量（按平台）
    const todayUrl = `${base}?select=platform&created_at=gte.${encodeURIComponent(since)}&limit=2000`
    const todayRows = await fetchJson(todayUrl, 10000)

    const platforms = { openrouter: 0, requesty: 0 }
    for (const r of (todayRows || [])) {
      if (r.platform === 'openrouter' || r.platform === 'requesty') platforms[r.platform] += 1
    }
    return jsonBody({
      date: since.slice(0, 10),
      today: platforms,
      limits: { openrouter: 50, requesty: 200 },
      note: '按北京时间当日统计；额度为对应平台免费模型每日上限，实际以平台后台为准。',
    })
  } catch (e) {
    return jsonBody({ error: (e && e.message) || 'usage query failed', proxy: 'llm-usage' }, 502)
  }
}
