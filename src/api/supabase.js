/**
 * Supabase 客户端配置
 * 在 .env 文件中填写你的 Supabase Project URL 和 anon key
 */
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || ''
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

/**
 * 带超时的 fetch：Supabase 新加坡节点偶发延迟高（实测 auth 冷启动 7~20s、REST 偶发超时），
 * 给每个请求套 45s 上限，超时即 Abort，避免前端无限"处理中…"。
 *
 * 关键兼容点：supabase-js v2 内部会给 fetch 传入自己的 AbortSignal（用于其自身的取消/重试逻辑）。
 * 绝不能把它的 signal 直接透传给 fetch —— 会导致 supabase 内部响应解析异常（返回空 error {}、耗时翻倍）。
 * 正确做法：始终用我们自己的 controller.signal 调 fetch，并把 supabase 的 signal 关联过来
 * （它一 abort 我们也 abort），这样既保留超时保护，又不破坏 supabase 内部流程。
 *
 * **认证端点双路并行 (2026-09-03)**：/auth/v1/* 同时打到「浏览器直连 Supabase」和
 * 「sb-proxy (EdgeOne overseas)」，谁先返回响应用谁的——因为 EdgeOne 出口到 Supabase Singapore
 * 的骨干网当前持续挂掉，但浏览器直连也可能偶发慢，并行 race 反而最稳。其余端点不变。
 */
// 认证冷启动实测可达 35~37s，仍保留 45s；REST 端点的上游代理自身 14s 就超时，
// 前端 45s 只是在库卡死时把失败请求挂更久、占着连接越堆越多，故REST压到18s。
const AUTH_TIMEOUT_MS = 45000
const REST_TIMEOUT_MS = 18000
const baseFetch = (typeof fetch !== 'undefined' ? fetch : (...a) => Promise.reject(new Error('no fetch')))

/**
 * 2026-12-14 客户端熔断：免费 Supabase 卡死时，页面所有 REST 请求都会挂住/超时，
 * 用户继续点筛选又叠一批请求，把 pooler/PostgREST 压到连 SELECT 1 都 57014。
 * 这里在浏览器侧做「连续 3 次 5xx/超时 → 停发非认证 REST 请求 60s」的熔断，
 * 让页面走缓存/空态降级，而不是继续打库。认证请求（/auth/v1/*）不受熔断影响，
 * 避免把「登录服务不可用」误判成永久故障。
 */
const BREAKER_FAILURES = 3
const BREAKER_OPEN_MS = 60000
let breakerFailures = 0
let breakerOpenUntil = 0

function breakerOpen() {
  return Date.now() < breakerOpenUntil
}

function breakerResponse() {
  return Promise.resolve(new Response(JSON.stringify({
    error: 'upstream temporarily unavailable (circuit breaker open)',
    proxy: 'allfund-client',
  }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'X-Allfund-Circuit': 'open' },
  }))
}

function breakerRecord(status) {
  const bad = status === 0 || status === 408 || status >= 500
  if (!bad) {
    breakerFailures = 0
    breakerOpenUntil = 0
    return
  }
  breakerFailures += 1
  if (breakerFailures >= BREAKER_FAILURES) {
    breakerOpenUntil = Date.now() + BREAKER_OPEN_MS
    breakerFailures = 0
    console.warn(`[supabase] 连续 ${BREAKER_FAILURES} 次 REST 失败，熔断 ${BREAKER_OPEN_MS / 1000}s，避免继续打满免费实例`)
  }
}

function guardRest(p) {
  return p.then(
    (res) => { breakerRecord(res && typeof res.status === 'number' ? res.status : 200); return res },
    (err) => { breakerRecord(0); throw err }
  )
}

/**
 * 2026-11-28 二次盘点：已知 SEO bot（AhrefsBot 等）会执行页面 JS，随后由浏览器
 * 直接对 supabase.co 发起 visitor_logs 写入 / feature_flags / get_visitor_count，
 * 这些请求不经过 /api/* 边缘函数，botGuard 挡不到，实测 21:03 把它们全部打 500+57014。
 * 前端这层在「请求发出前」就返回空响应，bot 拿不到数据、DB 也不再被打。
 * 与 functions/api/_bot_guard.js 的 UA 列表保持一致；只拦低价值 SEO bot，
 * Googlebot / Bingbot / Baiduspider 放行，不影响 SEO。
 */
const BOT_UA_RE = /ahrefsbot|semrushbot|semrush|mj12bot|dotbot|linkdexbot|majesticbot|blexbot|spbot|screaming frog|petalbot|bytespider/i
export function isLowValueBot() {
  if (typeof navigator === 'undefined' || !navigator.userAgent) return false
  return BOT_UA_RE.test(navigator.userAgent)
}
function botEmptyResponse(init) {
  // 列表/计数类 GET 返回 []（supabase-js 解析为 0 行，UI 显示空但不报错）；
  // 写请求返回空 200，避免 bot 控制台报错反复重试。
  const method = ((init && init.method) || 'GET').toUpperCase()
  const isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE'
  return Promise.resolve(new Response(isWrite ? '{}' : '[]', {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }))
}

/**
 * 同域代理改写：把对本项目 Supabase 域名（*.supabase.co）的 fetch 重写为同源
 * /api/sb-proxy?path=<原路径+查询>，由 EdgeOne 海外节点函数转发到 Supabase 新加坡，
 * 绕开浏览器跨境直连的不稳定。其余域名（如实时宏观数据 macro-data 函数、第三方源）不改写。
 *
 * 用 query 携带目标路径，避免多级路由匹配问题；path 值整体 encodeURIComponent。
 */
const SUPABASE_HOST = 'tqhtegazxykkqfcpejky.supabase.co'
// 代理地址：在本站域名（www.dachu.me / 本地调试）上用**同源相对路径**，
// 避免跨域（硬编码绝对域名会产生跨域 POST，需预检、易被拦）；
// 其余环境（如非本站托管）回退到固定 www.dachu.me 代理。
const PROXY_BASE = (typeof location !== 'undefined' &&
  /^(www\.dachu\.me|localhost|127\.0\.0\.1)$/.test(location.hostname))
  ? '/api/sb-proxy'
  : 'https://www.dachu.me/api/sb-proxy'

/**
 * ⚠️ EdgeOne CDN 对带 Range 头的请求会在边缘层直接返回 416
 * （响应头 EO-Cache-Status: Return Directly，请求根本到不了 sb-proxy 函数），
 * 导致 supabase-js 的 .range(from,to) 经代理一律失败。
 * 这里把 Range 头等价改写成 PostgREST 的 offset/limit 查询参数，并删掉 Range 头。
 * 返回 { targetPath, headers }（headers 为原对象，已就地删除 Range）。
 */
function convertRangeToOffsetLimit(targetPath, headers) {
  let rangeVal = null
  try {
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      rangeVal = headers.get('range')
    } else if (Array.isArray(headers)) {
      const p = headers.find(([k]) => String(k).toLowerCase() === 'range')
      rangeVal = p ? p[1] : null
    } else if (headers && typeof headers === 'object') {
      rangeVal = headers.range || headers.Range || null
    }
  } catch (_) {
    rangeVal = null
  }
  if (!rangeVal) return { targetPath, headers }

  // 删除 Range / Range-Unit，避免 CDN 再次判 416
  try {
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      headers.delete('range')
      headers.delete('range-unit')
    } else if (Array.isArray(headers)) {
      for (let i = headers.length - 1; i >= 0; i--) {
        const k = String(headers[i][0] || '').toLowerCase()
        if (k === 'range' || k === 'range-unit') headers.splice(i, 1)
      }
    } else if (headers && typeof headers === 'object') {
      delete headers.range
      delete headers.Range
      delete headers['range-unit']
      delete headers['Range-Unit']
    }
  } catch (_) { /* 只读 headers 时忽略 */ }

  const m = /(?:items=)?\s*(\d+)\s*-\s*(\d*)/.exec(String(rangeVal).trim())
  if (!m) return { targetPath, headers }
  const from = parseInt(m[1], 10)
  const toStr = m[2]
  const to = toStr === '' || toStr == null ? null : parseInt(toStr, 10)
  if (Number.isNaN(from)) return { targetPath, headers }
  const [p, qs] = targetPath.split('?')
  const usp = new URLSearchParams(qs || '')
  usp.set('offset', String(from))
  usp.set('limit', String(to === null ? 1 : Math.max(0, to - from + 1)))
  return { targetPath: p + '?' + usp.toString(), headers }
}

/**
 * ⚠️ EdgeOne CDN 会在边缘层对携带 `Prefer: count=exact` 的入站请求直接返回 502
 * （请求根本到不了 sb-proxy 函数），PostgREST 精确计数因此不可用。
 * 这里把该头改写成自定义 query 参数 __count=exact，由 functions/api/sb-proxy.js
 * 在服务端转发时再加回 Prefer 头，从而绕开 CDN 拦截。
 */
function convertCountExactToParam(targetPath, headers) {
  let preferVal = null
  try {
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      preferVal = headers.get('prefer')
    } else if (Array.isArray(headers)) {
      const p = headers.find(([k]) => String(k).toLowerCase() === 'prefer')
      preferVal = p ? p[1] : null
    } else if (headers && typeof headers === 'object') {
      preferVal = headers.prefer || headers.Prefer || null
    }
  } catch (_) { /* 只读 headers 时忽略 */ }
  if (!preferVal || !String(preferVal).includes('count=exact')) return targetPath

  // 去掉 Prefer 头中的 count=exact（保留其它 prefer 值），避免 CDN 502
  try {
    const rest = String(preferVal).split(',').map(s => s.trim())
      .filter(s => s && s !== 'count=exact').join(', ')
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      if (rest) headers.set('prefer', rest)
      else headers.delete('prefer')
    } else if (Array.isArray(headers)) {
      for (let i = headers.length - 1; i >= 0; i--) {
        if (String(headers[i][0] || '').toLowerCase() === 'prefer') {
          if (rest) headers[i][1] = rest
          else headers.splice(i, 1)
        }
      }
    } else if (headers && typeof headers === 'object') {
      if (rest) { headers.prefer = rest; headers.Prefer = rest }
      else { delete headers.prefer; delete headers.Prefer }
    }
  } catch (_) { /* 只读 headers 时忽略 */ }

  const [p, qs] = targetPath.split('?')
  const usp = new URLSearchParams(qs || '')
  usp.set('__count', 'exact')
  return p + '?' + usp.toString()
}

function rewriteToProxy(input, init) {
  let str
  if (typeof input === 'string') str = input
  else if (input && typeof input.url === 'string') str = input.url
  else return input
  if (str.indexOf(SUPABASE_HOST) === -1) return input
  let u
  try {
    u = new URL(str)
  } catch (_) {
    return input
  }
  let targetPath = u.pathname + u.search
  if (init && init.headers) {
    targetPath = convertRangeToOffsetLimit(targetPath, init.headers).targetPath
    targetPath = convertCountExactToParam(targetPath, init.headers)
  }
  return `${PROXY_BASE}?path=${encodeURIComponent(targetPath)}`
}

/**
 * 供直接 fetch Supabase 端点（如各 Edge Function）的前端代码复用，
 * 把 *.supabase.co URL 改写成同源 /api/sb-proxy?path=...。
 */
export const rewriteSupabaseUrl = rewriteToProxy

/**
 * 解析 fetch 入参为最终 URL 字符串（统一处理 string / Request）。
 */
function urlOf(input) {
  if (typeof input === 'string') return input
  if (input && typeof input.url === 'string') return input.url
  return ''
}

/**
 * 对 /auth/v1/* 同时打到「直接 Supabase」和「sb-proxy」两条路。
 *
 * ⚠️ 2026-10-28 修复（登录一直失败的真凶之一）：
 * 原实现用 Promise.any —— 而 fetch 只在「网络层失败」时才 reject，
 * **HTTP 502 也算 fulfilled**。于是 sb-proxy 那个
 * `{"error":"upstream timeout after 14000ms"}` 的 502 响应会在第 15 秒"胜出"，
 * 抢在更慢但真正成功的浏览器直连之前被采纳 → supabase-js 拿到 502，
 * 解析出空错误 → UI 显示「登录服务暂时不可用」。
 * 实测：POST /auth/v1/token 经代理 5/5 全部 502；GET /auth/v1/settings（不查库）却 200。
 *
 * 现改为「可用响应优先」：
 *   1. 任一条路返回 status < 500（含 400 密码错误这类业务错误）→ 立即采纳；
 *   2. 5xx（代理超时 / 网关错误）**不采纳**，继续等另一条；
 *   3. 两条都 settle 后仍无可用响应 → 退回第一个到达的响应（让上层看到真实错误），
 *      若两条都是网络层失败则 reject。
 *
 * 两条路的 fetch 共享同一个 AbortSignal：上游 controller 超时或被 abort 时两条同时终止。
 */
function raceAuthFetch(input, init, signal) {
  const directUrl = urlOf(input)
  const proxyUrl = rewriteToProxy(input)
  const raceInit = { ...init, signal }
  if (!proxyUrl || proxyUrl === directUrl) return baseFetch(directUrl || input, raceInit)

  return new Promise((resolve, reject) => {
    let done = false
    let pending = 2
    const responses = [] // 已到达但不可用（5xx）的响应，按到达顺序
    let firstNetErr = null

    const finish = (res) => {
      if (done) return
      done = true
      resolve(res)
    }
    const onResponse = (res) => {
      if (done) return
      if (res && typeof res.status === 'number' && res.status < 500) {
        finish(res) // 真正的业务响应（200 成功 / 400 密码错等）
        return
      }
      responses.push(res)
      settled()
    }
    const onError = (err) => {
      if (done) return
      if (!firstNetErr) firstNetErr = err
      settled()
    }
    const settled = () => {
      pending -= 1
      if (pending > 0 || done) return
      // 两条路都结束且没有可用响应：优先把真实 HTTP 响应交给上层解析，
      // 全都是网络层失败才 reject（supabase-js 会包装成 AuthApiError）
      if (responses.length) finish(responses[0])
      else reject(firstNetErr || new Error('auth request failed on both routes'))
    }

    baseFetch(directUrl, raceInit).then(onResponse, onError)
    baseFetch(proxyUrl, raceInit).then(onResponse, onError)
  })
}

function timeoutFetch(input, init = {}) {
  // bot 的请求在发出前就短路，不经代理也不直连 DB（21:03 打挂库的根因防线）
  if (isLowValueBot()) return botEmptyResponse(init)
  const str = urlOf(input)
  const isAuth = str.indexOf('/auth/v1/') !== -1
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), isAuth ? AUTH_TIMEOUT_MS : REST_TIMEOUT_MS)
  // 若 supabase 自带 signal，把它和我们的 controller 关联：它取消时我们也取消
  if (init.signal && typeof init.signal.addEventListener === 'function') {
    init.signal.addEventListener('abort', () => controller.abort())
  }
  // 始终用我们自己的 signal 调底层 fetch（绝不用 supabase 的 signal 直接透传）
  let p
  if (isAuth) {
    // 认证端点：浏览器直连 + sb-proxy 同时打，谁先返回用谁；不参与 REST 熔断
    p = raceAuthFetch(input, init, controller.signal)
  } else {
    if (breakerOpen()) {
      clearTimeout(timer)
      return breakerResponse()
    }
    // 其他端点：继续走代理（沿用之前的优化链路，等 EdgeOne→Supabase 骨干网恢复）
    // 传 init 以便把 supabase-js 的 Range 头改写为 offset/limit（CDN 会拦截 Range 返 416）
    const rewritten = rewriteToProxy(input, init)
    p = guardRest(baseFetch(rewritten, { ...init, signal: controller.signal }))
  }
  return p.finally(() => clearTimeout(timer))
}

export const supabase = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: timeoutFetch },
      // 会话由 LoginDialog 手写进 storage（edge function 直接签发 user），不走 supabase-js 刷新。
      // 若开启 autoRefreshToken，多个标签页会并发刷新同一个 refresh_token：一次成功一次失败，
      // 失败方 _removeSession() 清空共享 localStorage → 表现为「新开标签页掉线且无法再登录」。
      auth: { autoRefreshToken: false },
    })
  : null

/**
 * 直连 Supabase 客户端：不走 /api/sb-proxy 代理，用于只读查询。
 * 背景：sb-proxy 近期对 GET /rest/v1/* 返回 502，导致股票评分等页面拿不到数据；
 * 浏览器直连新加坡 PostgREST 实测可达，读取端点用直连更稳。
 */
function directTimeoutFetch(input, init = {}) {
  // bot 直连客户端同样短路：visitor_logs / feature_flags 等走直连时不打 DB
  if (isLowValueBot()) return botEmptyResponse(init)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REST_TIMEOUT_MS)
  if (init.signal && typeof init.signal.addEventListener === 'function') {
    init.signal.addEventListener('abort', () => controller.abort())
  }
  if (breakerOpen()) {
    clearTimeout(timer)
    return breakerResponse()
  }
  return guardRest(baseFetch(input, { ...init, signal: controller.signal }))
    .finally(() => clearTimeout(timer))
}

export const supabaseDirect = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: directTimeoutFetch },
      // ⚠️ 关键：只读客户端必须隔离 auth 存储，不能与主客户端共用 session。
      // 此前直连客户端与主客户端共用默认 storageKey（sb-<ref>-auth-token），
      // 同一浏览器上下文出现两个 GoTrueClient 争抢同一份会话（控制台实测告警：
      // "Multiple GoTrueClient instances ... under the same storage key"）。
      // 两者会各自 _recoverAndRefresh 并**并发刷新同一个 refresh_token**，
      // 其中一次刷新失败即触发 _removeSession()，把刚登录的会话清掉
      // → 表现为「提示登录成功，但实际未登录 / 会话很快失效」。
      // 只读查询本就不需要登录态：关闭持久化 + 独立 storageKey，彻底与主客户端解耦。
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        storageKey: 'sb-allfund-direct-readonly',
      },
    })
  : null

export const isSupabaseReady = () => !!supabase
export const isSupabaseDirectReady = () => !!supabaseDirect

/**
 * 暴露 anon key（供直接 fetch Edge Function 时作为 apikey header 用）
 */
export const getSupabaseAnonKey = () => SUPABASE_ANON_KEY
