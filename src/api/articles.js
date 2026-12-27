/**
 * 文章数据层（我的内容 / 类公众号）
 *
 * 封装文章 CRUD、作者、封面图上传、阅读量自增。
 * 发文合规：前端预检（ArticleEditorPage 调 checkCompliance）+ 数据库触发器 guard_article_compliance 兜底。
 *
 * 权限边界（后端 RLS 为准）：
 *  - 公开只读已发布文章；作者可读/写/删自己的全部（含草稿）。
 *  - article_authors 白名单中的邮箱，或被授予「内容」权限的用户（has_content_permission()）可写。
 */
import { supabase, rewriteSupabaseUrl, getSupabaseAnonKey } from './supabase.js'
import { useAuth } from '../composables/useAuth.js'

/** 当前登录邮箱（发文 author_email 必须与此一致） */
function currentEmail() {
  try {
    return useAuth().user.value?.email || null
  } catch (e) {
    return null
  }
}

import { checkCompliance } from '../utils/markdown.js'
export { checkCompliance }

/* ========== 网络超时工具 ========== */

/** 单次 supabase 调用超时（毫秒）。国内→新加坡偶尔延迟高，给 60s 足够覆盖极端弱网 */
const REQ_TIMEOUT = 60000

/**
 * 给任意 Promise 加超时。
 * 超时后原 Promise 不会被取消（浏览器限制），但调用方会立刻拿到错误继续走重试/报错逻辑。
 * @param {number} [timeoutMs] 覆盖默认超时（默认 REQ_TIMEOUT=60s）
 */
function withTimeout(promise, label, timeoutMs) {
  const ms = timeoutMs || REQ_TIMEOUT
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(label + ' 请求超时（>' + (ms / 1000) + 's），请检查网络')), ms)
    )
  ])
}

/**
 * 网络抖动自动重试：超时/网络错误时按指数退避重试最多 maxAttempts 次。
 * 业务错误（如 RLS 拒绝、合规拦截）立即抛出，不重试。
 * @param {() => Promise<any>} fn 实际执行函数（每次都重新调用，避免重发幂等性问题需自行处理）
 * @param {number} maxAttempts 总尝试次数（含首次）
 * @param {(attempt:number, err:Error) => void} onRetry 重试时的回调（用于显示「重试中」提示）
 */
async function withRetry(fn, maxAttempts, onRetry) {
  let lastErr
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (e) {
      lastErr = e
      const msg = (e && e.message) || String(e)
      // 只对网络类错误重试：超时/连接失败/5xx；业务错误（合规、RLS、参数错）立刻抛
      const isNetErr = msg.indexOf('请求超时') !== -1
        || msg.indexOf('Failed to fetch') !== -1
        || msg.indexOf('NetworkError') !== -1
        || msg.indexOf('网络') !== -1
        || msg.indexOf('aborted') !== -1
      if (!isNetErr || attempt >= maxAttempts) throw e
      const delay = 800 * attempt // 0.8s, 1.6s, 2.4s ...
      if (onRetry) onRetry(attempt + 1, maxAttempts, e)
      await new Promise((r) => setTimeout(r, delay))
    }
  }
  throw lastErr
}

/* ========== 瞬时网络故障统一提示 ========== */

/** 504/超时/断网等瞬时网络故障的统一友好提示语 */
export const NETWORK_SLOW_MSG = '网络速度慢，请稍后再试。'

/**
 * 把任意错误形态归一为可读文本，杜绝 [object Object] 这类不可读文案。
 * 覆盖：Error / {error:'...'} / {error:{message:'...'}} / 字符串 / fetch Response / 其他。
 */
export function toErrorMessage(e) {
  if (!e) return '未知错误'
  if (typeof e === 'string') return e
  if (e.message) return String(e.message)
  if (typeof e.error === 'string') return e.error
  if (e.error && typeof e.error === 'string') return e.error
  if (e.error && e.error.message) return String(e.error.message)
  if (e.statusText) return String(e.statusText)
  if (typeof e.toString === 'function') {
    const s = e.toString()
    if (s && s !== '[object Object]') return s
  }
  try { return JSON.stringify(e) } catch { return '未知错误' }
}

/**
 * 判断错误是否为瞬时网络类故障（边缘函数 502/504、上游中断、请求超时、断网等）。
 * 命中后统一提示「网络速度慢，请稍后再试。」。
 */
export function isNetworkError(e) {
  const msg = toErrorMessage(e)
  return (
    msg.indexOf('504') !== -1 ||
    msg.indexOf('502') !== -1 ||
    msg.indexOf('upstream') !== -1 ||
    msg.indexOf('超时') !== -1 ||
    msg.indexOf('timeout') !== -1 ||
    msg.indexOf('Failed to fetch') !== -1 ||
    msg.indexOf('NetworkError') !== -1 ||
    msg.indexOf('网络') !== -1 ||
    msg.indexOf('aborted') !== -1 ||
    msg.indexOf('edge-timeout') !== -1
  )
}

/* ========== 文章列表浏览器缓存 ========== */

/** 缓存 TTL：5 分钟。Supabase（新加坡）偶发延迟高时，缓存命中 = 零等待 */
const CACHE_TTL_MS = 5 * 60 * 1000
const CACHE_KEY_PREFIX = 'allfund_articles_'

/**
 * 从 localStorage 读缓存。
 * 用 localStorage 而非 sessionStorage：关闭标签页后仍保留，半小时内重访秒开。
 */
function readCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_KEY_PREFIX + key)
    if (!raw) return null
    const { ts, data } = JSON.parse(raw)
    if (Date.now() - ts > CACHE_TTL_MS) { // 过期则清理
      localStorage.removeItem(CACHE_KEY_PREFIX + key)
      return null
    }
    return data
  } catch { return null }
}

function writeCache(key, data) {
  try {
    localStorage.setItem(CACHE_KEY_PREFIX + key, JSON.stringify({ ts: Date.now(), data }))
  } catch { /* storage full / private mode: silently skip */ }
}

/** 根据查询参数生成缓存 key */
function cacheKey(opts) {
  return 'list_' + (opts.status || 'all') + '_' + (opts.authorEmail || '') + '_' + (opts.tag || '') + '_' + (opts.category || 'all')
}

const FORCE_FRESH_KEY = 'allfund_articles_force_fresh'
/**
 * 发布/更新文章成功后调用：清掉本机所有文章列表 localStorage 缓存 + 打 60s 强制回源标记。
 * 背景（2026-12-04 用户反馈「发完文章要刷新好几次才看得到」）：列表有三层缓存——
 *  localStorage(5min) → 静态 articles-list.json（部署时烘焙、不含新文章）→ /api/articles 边缘缓存(5min)。
 * 后台 SWR 刷新走国内→新加坡 60s 慢链路且常超时失败，导致新文章迟迟不出现。
 * 标记后本窗口内列表强制绕过静态快照与边缘缓存直接回源，作者发完立刻可见。
 */
export function markArticlesStale() {
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.indexOf(CACHE_KEY_PREFIX + 'list_') === 0) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
    sessionStorage.setItem(FORCE_FRESH_KEY, String(Date.now()))
  } catch { /* 隐私模式/存储不可用：静默忽略，不影响发布 */ }
}
/** 发布后 60s 内视为强制回源窗口；不消费标记，窗口内任意次列表请求都走最新 */
function shouldForceFresh() {
  try {
    const ts = Number(sessionStorage.getItem(FORCE_FRESH_KEY) || 0)
    if (ts && Date.now() - ts < 60 * 1000) return true
  } catch { /* 忽略 */ }
  return false
}

/**
 * 列表文章（带缓存，SWR 模式）。
 * 命中缓存/静态 JSON → 瞬间返回旧数据，同时后台静默刷新；
 * 刷新完成后若列表有变化（如新发布文章），通过 onRefresh 回调实时更新当前页面。
 * （2026-10-11 修复：此前后台刷新只写缓存"供下次打开用"，导致新文章必须手动刷新一次才可见。）
 *
 * 提速链路（按优先级）：
 *  1) localStorage 缓存（5 分钟内）
 *  2) /articles-list.json（部署时预生成的静态 JSON，EdgeOne CDN 毫秒级返回）
 *     → 拿到后立刻显示 + 触发后台静默刷新（保证下次或换设备后也是新的）
 *  3) /api/articles（同域边缘函数，15s 超时）→ 边缘偶尔抽风时回退
 *  4) 直连 Supabase（15s 超时兜底，迫使慢路径快速失败而非白屏60s+）
 */
export async function listArticles({ status = 'published', authorEmail = null, limit = 50, offset = 0, tag = null, category = null, onRefresh = null, forceFresh = false } = {}) {
  const ck = cacheKey({ status, authorEmail, tag, category })
  // 发布后强制回源：跳过 localStorage / 静态快照 / 带缓存的边缘接口，直接拿最新
  const mustFresh = forceFresh || shouldForceFresh()
  const hasCat = !!category && category !== 'all'
  // 后台刷新回来后与"当前展示的列表"比对，有变化才回调（避免无意义重渲染）。
  // fresh 与 cached 均按 is_pinned desc + published_at desc + updated_at desc 排序，故逐 id 比对前缀即可。
  const notifyIfChanged = (shown, fresh) => {
    if (!onRefresh || !Array.isArray(fresh) || !fresh.length) return
    const sig = (arr) => arr.map((a) => a.id).join(',')
    if (sig(fresh) !== sig(shown.slice(0, fresh.length))) onRefresh(fresh.slice(0, limit))
  }

  // ===== 1. localStorage 缓存命中（最快） =====
  const cached = mustFresh ? null : readCache(ck)
  if (cached && offset === 0) {
    // 后台静默刷新（不阻塞 UI）；完成后实时更新当前页面
    refreshListInBackground({ status, authorEmail, limit, tag, category }, ck)
      .then((fresh) => notifyIfChanged(cached, fresh))
    return cached.slice(0, limit)
  }

  // ===== 2. 已发布公开列表：部署时预生成的静态 JSON（毫秒级 CDN 返回） =====
  //    适用于「已发布 + 无作者/标签过滤」的所有视图，含按分类查看（如博客页）。
  //    静态文件含 category 字段，按分类在客户端过滤即可，无需精确回源 Supabase。
  //    EdgeOne→Supabase 链路偶发 10-16s 慢速时，这个静态文件是用户的救命稻草。
  if (status === 'published' && !authorEmail && !tag && offset === 0) {
    // mustFresh（发布后 60s）：跳过部署时烘焙的静态快照——它永远不含新文章
    if (!mustFresh) {
      try {
        const staticRes = await fetch('/articles-list.json?t=' + Date.now(), {
          headers: { Accept: 'application/json' },
        })
        if (staticRes.ok) {
          const payload = await staticRes.json()
          if (payload && Array.isArray(payload.articles) && payload.articles.length) {
            let list = payload.articles
            if (hasCat) list = list.filter((a) => a.category === category)
            if (list.length) {
              writeCache(ck, list)
              const shown = list.slice(0, limit)
              // 静态 JSON 是部署时烘焙的，可能不含刚发布的文章 → 后台刷新回来后实时补上
              refreshListInBackground({ status, authorEmail, limit, tag, category }, ck)
                .then((fresh) => notifyIfChanged(shown, fresh))
              return shown
            }
          }
        }
        // 静态文件不存在/格式异常 → 走边缘函数
      } catch (e) {
        // 静态文件失败（极少，CDN 不可达）→ 走边缘函数
      }
    }

    // ===== 3. 同域边缘函数（EdgeOne 境外节点就近回源，15s 内超时即走兜底） =====
    //    /api/articles 返回全量已发布文章（含 category），客户端按分类过滤。
    //    mustFresh 时带时间戳：边缘函数以完整 URL 作缓存 key，可绕过 5min 边缘缓存。
    try {
      const res = await Promise.race([
        fetch('/api/articles' + (mustFresh ? '?t=' + Date.now() : ''), { headers: { Accept: 'application/json' } }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('edge-timeout')), 12000)),
      ])
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data) && data.length) {
          let list = data
          if (hasCat) list = list.filter((a) => a.category === category)
          if (list.length) {
            if (offset === 0) writeCache(ck, list)
            return list.slice(0, limit)
          }
        }
      }
      // 502 / 空数组 → 走下方直连兜底
    } catch (e) {
      // 边缘超时或异常 → 忽略，走兜底
    }
  }

  // ===== 4. 兜底：直连 Supabase（列表只查必要字段，不取大字段 content）。
  //    单独 15s 超时：边缘已挂 12s 后，兜底再等 60s 用户体感极差，15s 总 ≤ 27s 即报错。 =====
  if (!supabase) throw new Error('未连接数据库')

  const FIELDS = 'id,title,summary,status,published_at,updated_at,views,tags,cover_image,author_email,is_pinned,scheduled_at,category,wechat_pushed_to'
  let q = supabase.from('articles').select(FIELDS)
  if (status) q = q.eq('status', status)
  if (authorEmail) q = q.eq('author_email', authorEmail)
  if (hasCat) q = q.eq('category', category)
  if (tag) q = q.contains('tags', [tag])
  // 置顶文章排最前，其次按发布时间倒序；同发布时间或无发布时间（草稿）按最后编辑时间倒序
  q = q.order('is_pinned', { ascending: false })
  q = q.order('published_at', { ascending: false, nullsFirst: false })
  q = q.order('updated_at', { ascending: false, nullsFirst: false })
  q = q.range(offset, Math.max(offset, offset + limit - 1))
  try {
    const { data, error } = await withTimeout(q, '文章列表', 15000)
    if (error) throw error
    const result = data || []
    if (offset === 0) writeCache(ck, result)
    return result
  } catch (e) {
    // 瞬时网络故障（504/超时/断网）→ 统一友好提示
    if (isNetworkError(e)) throw new Error(NETWORK_SLOW_MSG)
    throw e
  }
}

/** 后台静默刷新：成功返回最新列表（已排序），失败静默返回 null，不弹错误 */
async function refreshListInBackground(opts, ck) {
  try {
    const FIELDS = 'id,title,summary,status,published_at,updated_at,views,tags,cover_image,author_email,is_pinned,scheduled_at,category,wechat_pushed_to'
    let q = supabase.from('articles').select(FIELDS)
    if (opts.status) q = q.eq('status', opts.status)
    if (opts.authorEmail) q = q.eq('author_email', opts.authorEmail)
    if (opts.category && opts.category !== 'all') q = q.eq('category', opts.category)
    if (opts.tag) q = q.contains('tags', [opts.tag])
    // 置顶文章排最前，其次按发布时间倒序；同发布时间或无发布时间（草稿）按最后编辑时间倒序
    q = q.order('is_pinned', { ascending: false })
    q = q.order('published_at', { ascending: false, nullsFirst: false })
    q = q.order('updated_at', { ascending: false, nullsFirst: false })
    q = q.range(0, Math.max(0, (opts.limit || 50) - 1))
    const { data, error } = await withTimeout(q, '文章列表(后台刷新)')
    if (!error && data) {
      writeCache(ck, data)
      return data
    }
  } catch { /* 静默：缓存仍有效，下次再试 */ }
  return null
}

/**
 * 取单篇文章。
 * 提速优化：已发布文章优先走同域边缘缓存接口 /api/article/:id（EdgeOne 境外节点就近返回，免跨境直连新加坡）。
 * 兜底：边缘 8s 内未响应/返 404（未发布/草稿）→ 回退直连 Supabase，保证作者可读自己草稿。
 * 超时由 5s 放宽到 8s：边缘冷缓存实测曾达 4.84s，5s 余量过薄，误触发兜底（跨境链路更易失败）。
 */
export async function getArticle(id) {
  const numId = Number(id)
  if (!Number.isFinite(numId)) throw new Error('文章 ID 无效')

  // 1. 优先走边缘缓存接口（8s 超时，避免偶发慢回源拖白屏）
  try {
    const res = await Promise.race([
      fetch(`/api/article/${numId}`, { headers: { Accept: 'application/json' } }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('edge-timeout')), 8000)),
    ])
    if (res.ok) {
      const data = await res.json()
      if (data && data.id === numId) return data
    }
    // 404 / 非预期 → 走下方直连兜底
  } catch (e) {
    // 边缘超时或异常 → 忽略，走兜底
  }

  // 2. 兜底：直连 Supabase
  if (!supabase) throw new Error('未连接数据库')
  try {
    const { data, error } = await withTimeout(
      supabase.from('articles').select('*').eq('id', numId).maybeSingle(),
      '文章详情'
    )
    if (error) throw error
    return data
  } catch (e) {
    // 瞬时网络故障（504/超时/断网）→ 统一友好提示
    if (isNetworkError(e)) throw new Error(NETWORK_SLOW_MSG)
    throw e
  }
}

/** 取作者信息（公开） */
export async function getAuthor(email) {
  if (!supabase || !email) return null
  const { data, error } = await withTimeout(
    supabase.from('article_authors').select('*').eq('email', email).maybeSingle(),
    '作者信息'
  )
  if (error) throw error
  return data
}

/** 取全部作者（公开） */
export async function listAuthors() {
  if (!supabase) return []
  const { data, error } = await withTimeout(
    supabase.from('article_authors').select('*'),
    '作者列表'
  )
  if (error) throw error
  return data || []
}

/**
 * 分块上传：把长文切成小块逐块传到 Supabase（新加坡节点），
 * 避免单次大请求在弱网/高延迟链路上超时或失败。
 * 每块插入 article_chunks，最后由 assemble_article_content() 合并回 articles.content。
 */

/** 每块字符数（中文约 3 字节/字 → 约 3KB/块，足够小且可靠） */
const CHUNK_SIZE = 1000

function splitChunks(text) {
  const out = []
  const s = text || ''
  for (let i = 0; i < s.length; i += CHUNK_SIZE) {
    out.push(s.slice(i, i + CHUNK_SIZE))
  }
  if (out.length === 0) out.push('') // 至少一块，保证能拼出空内容
  return out
}

/** 逐块上传，带进度回调与单块失败重试 */
async function uploadChunks(articleId, content, onProgress) {
  const parts = splitChunks(content)
  const total = parts.length
  // 先清旧块（编辑场景）——带超时
  await withTimeout(
    supabase.from('article_chunks').delete().eq('article_id', articleId),
    '清理旧分块'
  )
  for (let seq = 0; seq < total; seq++) {
    let lastErr = null
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { error } = await withTimeout(
          supabase.from('article_chunks').insert({ article_id: articleId, seq, part: parts[seq] }),
          '上传第' + (seq + 1) + '块'
        )
        if (!error) {
          lastErr = null
          break
        }
        lastErr = error
      } catch (e) {
        // 超时报错也计入重试
        lastErr = e
      }
      await new Promise((r) => setTimeout(r, 400 * attempt))
    }
    if (lastErr) throw new Error('分块上传失败（第 ' + (seq + 1) + '/' + total + ' 块）：' + (lastErr.message || lastErr))
    if (onProgress) onProgress(seq + 1, total)
  }
}

/* ========== Edge Function 代理写入 ========== */

/**
 * 文章发布 Edge Function 端点。
 * 浏览器只需一次 HTTP 调用，函数在服务端完成：建文章→分块→拼装→发布。
 * 解决国内直连新加坡 PostgREST 超时问题。
 */
const PUBLISH_FN_URL = 'https://tqhtegazxykkqfcpejky.supabase.co/functions/v1/publish-article'

/**
 * 压缩请求体（gzip）。中文文本压缩率 60-70%，大幅缩短国内→海外上传时间。
 * 返回 { body: Blob, contentEncoding: string } 或原始 JSON 字符串（降级）。
 */
async function compressBody(obj) {
  const json = JSON.stringify(obj)
  // 小于 512B 不值得压缩（gzip 头本身 ~20B）
  if (json.length < 512) return { body: json, encoding: null }
  try {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(json))
        controller.close()
      }
    })
    const compressed = stream.pipeThrough(new CompressionStream('gzip'))
    const blob = await new Response(compressed).blob()
    return { body: blob, encoding: 'gzip' }
  } catch (e) {
    // 浏览器不支持 CompressionStream 时降级为明文
    return { body: json, encoding: null }
  }
}

/** 从 Supabase 内部存储同步读取完整 session（零网络开销）
 *
 * supabase-js v2 用 auth.storageKey 作为 localStorage key（如 sb-xxx-auth-token）。
 * 本项目 session 由 LoginDialog 手写为顶层结构 {access_token, refresh_token, expires_at, user}
 * （见 LoginDialog.vue:351），兼容旧 {current:{...}} 结构。
 */
function readSession() {
  try {
    const raw = supabase.auth.storage.getItem(supabase.auth.storageKey)
    if (!raw) return null
    const data = JSON.parse(raw)
    return data?.current || data || null
  } catch { return null }
}

/**
 * 取一个「有效」的 access_token：临近过期/已过期时用 refresh_token 换新。
 *
 * 背景（2026-12-10 根因）：主客户端 autoRefreshToken=false（防多标签页并发刷新清空会话），
 * 而发布只从 localStorage 同步读静态 token、从不刷新。Supabase access_token 约 1 小时过期，
 * 写文章超过 1 小时后发布必失败（表现为"跟服务端断开"）。这里主动刷新，不开启 autoRefreshToken。
 *
 * 刷新走同源 /api/sb-proxy 转发 Supabase /auth/v1/token（绕 GFW，已实测可达），
 * 成功后把新 session 写回 storage（保持 LoginDialog 的顶层结构），下次读取即为新 token。
 * @returns {Promise<string>} 可用 access_token；失败抛错（提示重新登录）
 */
async function getValidAccessToken() {
  const session = readSession()
  if (session?.access_token) {
    const nowSec = Math.floor(Date.now() / 1000)
    const exp = Number(session.expires_at || 0)
    // 还有 60 秒以上有效则直接用，避免每次发布都刷新
    if (exp && exp - nowSec > 60) return session.access_token
    // 已过期/即将过期：尝试用 refresh_token 换新
    if (session.refresh_token) {
      try {
        const refreshed = await refreshAccessToken(session.refresh_token)
        if (refreshed?.access_token) {
          // 写回 storage：保留原 user，更新 token/expires（与 LoginDialog 结构一致）
          const next = {
            ...session,
            current: undefined, // 去掉可能的旧 v1 嵌套结构，统一顶层（readSession 优先读 current）
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token || session.refresh_token,
            token_type: refreshed.token_type || session.token_type || 'bearer',
            expires_in: refreshed.expires_in || 3600,
            expires_at: refreshed.expires_at || (nowSec + (refreshed.expires_in || 3600)),
          }
          delete next.current
          supabase.auth.storage.setItem(supabase.auth.storageKey, JSON.stringify(next))
          return next.access_token
        }
      } catch (e) {
        // 刷新失败（refresh_token 也过期/被轮换）→ 落到下方统一提示
        console.warn('[articles] token refresh failed:', e && e.message)
      }
    }
  }
  throw new Error('登录已过期，请退出后重新登录再发布（文章正文已保留）')
}

/** 用 refresh_token 经同源代理换取新 access_token */
async function refreshAccessToken(refreshToken) {
  const anonKey = getSupabaseAnonKey()
  const fnUrl = rewriteSupabaseUrl('https://tqhtegazxykkqfcpejky.supabase.co/auth/v1/token?grant_type=refresh_token')
  const res = await withTimeout(
    fetch(fnUrl, {
      method: 'POST',
      headers: {
        'apikey': anonKey,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    }),
    '刷新登录状态'
  )
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body?.access_token) {
    throw new Error(body?.msg || body?.error_description || body?.error || 'refresh HTTP ' + res.status)
  }
  return body
}

/** 调用 publish-article Edge Function（带超时保护 + gzip 压缩） */
async function callPublishFn(payload) {
  // 取有效 token：本地未过期直接用；临近/已过期则用 refresh_token 换新（防写久了发布失败）
  // 内部失败会抛"登录已过期，请重新登录"，不再静默降级到会超时的 getSession() 网络请求。
  const accessToken = await getValidAccessToken()
  const { body, encoding } = await compressBody(payload)
  // Edge Function 内部做 4-5 次 DB 操作，给 120 秒总超时（压缩后应远快于此）
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120000)
  try {
    const headers = {
      'Authorization': `Bearer ${accessToken}`,
    }
    if (encoding) {
      headers['Content-Encoding'] = encoding
    } else {
      headers['Content-Type'] = 'application/json'
    }
    const res = await fetch(rewriteSupabaseUrl(PUBLISH_FN_URL), {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    })
    const result = await res.json()
    if (!res.ok || !result.ok) {
      throw new Error(result.error || '发布失败（HTTP ' + res.status + '）')
    }
    return result
  } finally {
    clearTimeout(timer)
  }
}

/** 新建文章（通过 Edge Function 代理，一次请求完成全流程） */
export async function createArticle(payload) {
  const email = currentEmail()
  if (!email) throw new Error('请先登录')

  // 前端合规提示（仅提示，不拦截；DB 触发器仍会记录但不再 RAISE）
  const v = checkCompliance(`${payload.title} ${payload.summary || ''} ${payload.content}`)
  // 不再 throw，命中时由调用方决定是否提示

  // 注意：Edge Function 内部一次性完成全部 DB 操作，不报告中间进度
  // onProgress 不在此处调用，按钮保持"发布中…"状态直到返回

  const result = await callPublishFn({
    title: payload.title,
    summary: payload.summary || '',
    content: payload.content,
    cover_image: payload.cover_image || null,
    tags: payload.tags || [],
    status: payload.status || 'draft',
    scheduled_at: payload.scheduled_at || null,
    category: payload.category || 'blog',
  })
  markArticlesStale()
  return result
}

/** 更新文章（通过 Edge Function 代理） */
export async function updateArticle(id, payload) {
  const email = currentEmail()
  if (!email) throw new Error('请先登录')

  // Edge Function 一次性完成，不报告中间进度
  const result = await callPublishFn({
    article_id: Number(id),
    title: payload.title,
    summary: payload.summary || '',
    content: payload.content,
    cover_image: payload.cover_image || null,
    tags: payload.tags || [],
    status: payload.status || 'draft',
    scheduled_at: payload.scheduled_at || null,
    category: payload.category || 'blog',
  })
  markArticlesStale()
  return result
}

/** 删除文章（作者本人，RLS 兜底） */
export async function deleteArticle(id) {
  if (!supabase) throw new Error('未连接数据库')
  const { error } = await supabase.from('articles').delete().eq('id', Number(id))
  if (error) throw error
}

/** 记录文章已推送到的公众号名称（RLS 兜底：仅作者可改自己的文章） */
export async function markArticleWechatPushed(id, accountName) {
  if (!supabase || !id || !accountName) return
  const { error } = await withTimeout(
    supabase
      .from('articles')
      .update({ wechat_pushed_to: String(accountName).slice(0, 64) })
      .eq('id', Number(id)),
    '记录推送公众号',
    15000
  )
  if (error) throw error
  // 让文章列表立刻绕过本机缓存与静态快照回源，返回列表即可看到新推送标记
  markArticlesStale()
}

/** 置顶 / 取消置顶文章（管理员，RLS 兜底：has_content_permission 允许） */
export async function setArticlePinned(id, pinned) {
  if (!supabase) throw new Error('未连接数据库')
  const { error } = await supabase
    .from('articles')
    .update({ is_pinned: !!pinned })
    .eq('id', Number(id))
  if (error) throw error
}

/** 阅读量自增（仅统计已发布；公开可调用） */
export async function incrementViews(id) {
  if (!supabase) throw new Error('未连接数据库')
  const { error } = await supabase.rpc('increment_article_views', { p_article_id: Number(id) })
  if (error) throw error
}

/**
 * 上传文章配图到 article-images 存储桶（仅作者可写，RLS 兜底）。
 * @returns {Promise<{path:string, url:string}>}
 */
export async function uploadArticleImage(file) {
  const email = currentEmail()
  if (!email) throw new Error('请先登录')
  if (!supabase) throw new Error('未连接数据库')
  const rawExt = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
  const ext = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(rawExt) ? rawExt : 'png'
  const safeName = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext
  const path = email + '/' + safeName
  const { error } = await supabase.storage.from('article-images').upload(path, file, { upsert: false })
  if (error) throw error
  const { data } = supabase.storage.from('article-images').getPublicUrl(path)
  return { path, url: data.publicUrl }
}

/** 删除已上传的配图 */
export async function deleteArticleImage(path) {
  if (!supabase || !path) return
  const { error } = await supabase.storage.from('article-images').remove([path])
  if (error) throw error
}
