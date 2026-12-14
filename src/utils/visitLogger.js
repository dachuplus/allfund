/**
 * 访问日志统一入口（2026-12-14）
 *
 * 背景：此前 App.vue 每次挂载写一条 visitor_logs，router.afterEach 又写一条，
 * 同路径只做了 5s 节流；每次写之前还各自拉一遍 ipify / ipwho.is。
 * 免费 Supabase 卡死时，这些非关键写入会和真正的查询抢连接池，
 * Postgres 日志里反复出现 postgrest 对 visitor_logs INSERT 的 57014 timeout。
 *
 * 现在：所有访问日志都走这里，同路径 30s 内只写一次、每个页面会话最多 12 条，
 * IP/地区查询整个会话只做一次；写入失败静默降级，绝不阻塞页面。
 */
import { supabase, isLowValueBot } from '../api/supabase'

const DEDUPE_MS = 30 * 1000
const MAX_WRITES_PER_SESSION = 12

let lastPath = ''
let lastAt = 0
let writeCount = 0
let geoPromise = null
let geoCache = null

function formatRegion(d) {
  const loc = [d.region, d.city].filter(Boolean).join(' ')
  const region = (d.country === 'China' || d.country_code === 'CN')
    ? (loc || d.country || '')
    : (loc ? `${loc}, ${d.country || ''}` : (d.country || ''))
  return String(region || '').trim()
}

function getGeo() {
  if (geoCache) return Promise.resolve(geoCache)
  if (!geoPromise) {
    geoPromise = (async () => {
      let ip = null
      let region = ''
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 4000)
        try {
          const r = await fetch('https://ipwho.is/', { signal: ctrl.signal })
          if (r.ok) {
            const d = await r.json()
            if (d && d.success !== false) {
              ip = d.ip || null
              region = formatRegion(d)
            }
          }
        } finally {
          clearTimeout(timer)
        }
      } catch (_) { /* 地区仅用于统计，失败留空 */ }
      geoCache = { ip, region }
      return geoCache
    })()
  }
  return geoPromise
}

/**
 * 记录一次页面访问。非关键写入：失败只返回 false，不抛错、不阻塞。
 * @param {string} path 页面路径
 * @returns {Promise<boolean>} 是否真的写入了数据库
 */
export function logVisit(path) {
  const p = String(path || '/')
  if (!supabase || isLowValueBot()) return Promise.resolve(false)

  const now = Date.now()
  if (p === lastPath && now - lastAt < DEDUPE_MS) return Promise.resolve(false)
  if (writeCount >= MAX_WRITES_PER_SESSION) return Promise.resolve(false)
  lastPath = p
  lastAt = now
  writeCount += 1

  const task = (async () => {
    try {
      const geo = await getGeo()
      let authenticated = false
      try {
        // getSession 只读本地存储，不会像 auth.getUser() 那样每次发网络请求
        const { data } = await supabase.auth.getSession()
        authenticated = !!(data && data.session && data.session.user)
      } catch (_) { /* 未登录按匿名处理 */ }

      const { error } = await supabase.from('visitor_logs').insert({
        ip_address: geo.ip,
        email: authenticated ? 'authenticated' : 'anonymous',
        region: geo.region || '',
        page_path: p,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        visit_time: new Date().toISOString(),
      })
      if (error) throw error
      return true
    } catch (e) {
      console.warn('[visitor_logs] 上报失败（已忽略）', e && e.message ? e.message : e)
      return false
    }
  })()

  // 调用方多为 fire-and-forget，避免未捕获 Promise 污染控制台
  task.catch(() => {})
  return task
}
