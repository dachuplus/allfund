/**
 * EdgeOne Pages Function — 微信公众号同步发布代理
 * 路由：POST /api/wechat-publish
 *
 * 安全说明（2026-11-23 重构）：AppID/AppSecret/thumb 等凭据统一存 Supabase
 * public.wechat_credentials 表，RLS 开启且 anon/authenticated 零权限（实测直读 401），
 * 只有 service_role 可读。本函数用服务端凭证读库，凭据不进公开仓库、不下发前端。
 * 前端只传 account 标识；context.env 同名环境变量可覆盖（最高优先级）。
 * 流程：检测出口IP → 读库取凭据 → 获取 access_token → 创建草稿 → 发布 → 返回结果。
 *
 * 微信 API 文档：
 *   - 获取 token: GET https://api.weixin.qq.com/cgi-bin/token
 *   - 新建草稿: POST https://api.weixin.qq.com/cgi-bin/draft/add
 *   - 发布:     POST https://api.weixin.qq.com/cgi-bin/freepublish/submit
 */

import { SUPABASE_SERVICE_ROLE_KEY as FILE_SB_KEY } from './_supabase_service.js'
import { botGuard, ipRateLimit } from './_bot_guard.js' // __BOT_GUARD_ADDED__

const WECHAT_API_BASE = 'https://api.weixin.qq.com'
// Supabase 项目 URL 是公开信息（前端 VITE_SUPABASE_URL 同源），内联为常量，无需环境变量。
const SUPABASE_URL = 'https://tqhtegazxykkqfcpejky.supabase.co'

/**
 * 从 Supabase 读预设公众号凭据（服务端专用，service_role）。
 * 返回 { name, appid, appsecret, thumb_media_id, raw_id } 或 null。
 * 环境变量 SUPABASE_SERVICE_ROLE_KEY / SUPABASE_URL 优先，未配置则用 gitignore 文件值。
 */
async function loadCredential(account, env) {
  const sbUrl = SUPABASE_URL
  const sbKey = env.SUPABASE_SERVICE_ROLE_KEY || FILE_SB_KEY || ''
  if (!sbUrl || !sbKey) return null
  const url = `${sbUrl}/rest/v1/wechat_credentials?account_key=eq.${encodeURIComponent(account)}&enabled=eq.true&select=name,appid,appsecret,thumb_media_id,raw_id&limit=1`
  // EdgeOne(海外)→Supabase(新加坡) 跨境链路偶发 502/超时，重试最多 3 次；只接受 2xx 且非空。
  // 2026-11-28：3 次重试此前完全无超时，单次可挂死占住连接池；现每次套 8s 手写 AbortController
  // （不用 AbortSignal.timeout：EdgeOne 运行时下行为异常，见 sb-proxy.js 注释）。
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const res = await fetch(url, {
        headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
        signal: controller.signal,
      })
      if (res.ok) {
        const rows = await res.json()
        if (rows && rows[0]) return rows[0]
      }
    } catch (_) {
      // 网络抖动，继续重试
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

/**
 * 预设公众号环境变量覆盖键（最高优先级兜底；凭据默认来自数据库）。
 */
const ACCOUNT_ENV_KEYS = {
  'changzhou-xiaochu': { name: '常州小厨', appidEnv: 'WECHAT_CZ_XIAOCHU_APPID', secretEnv: 'WECHAT_CZ_XIAOCHU_SECRET' },
  'changzhou-dachu': { name: '常州大厨', appidEnv: 'WECHAT_CZ_DACHU_APPID', secretEnv: 'WECHAT_CZ_DACHU_SECRET' },
}

/**
 * 公众号文章署名（2026-11-29 用户要求）：服务端按 account 权威映射，
 * 不信任前端传来的 author，避免旧客户端继续把 ALLFUND 写成作者。
 */
const ACCOUNT_AUTHOR = {
  'changzhou-xiaochu': '小厨',
  'changzhou-dachu': '大厨',
}

/**
 * 检测当前函数的出口公网 IP（与后续微信 API 调用使用同一连接）
 */
async function detectEgressIP() {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    const res = await fetch('https://ipinfo.io/json', {
      signal: controller.signal,
      headers: { 'Accept': 'application/json' },
    })
    clearTimeout(timer)
    const data = await res.json()
    return data.ip || null
  } catch (_) {
    // 备用：用 ifconfig.me
    try {
      const res = await fetch('https://ifconfig.me', { signal: AbortSignal.timeout(3000) })
      return await res.text()
    } catch (__) {
      return null
    }
  }
}

/**
 * 将 Markdown 正文转为微信公众号支持的 HTML（简化版）。
 */
/** 公众号侧 CSS 白名单（与站内 markdown.js 的 sanitizeStyle 保持一致，防注入） */
function sanitizeStyleWx(styleStr) {
  const rules = {
    'font-size': /^(\d{1,3})(px|em|rem)$/,
    'line-height': /^(normal|\d{1,2}(\.\d+)?)$/,
    'margin-top': /^(\d{1,3})(px|em|rem)$/,
    'margin-bottom': /^(\d{1,3})(px|em|rem)$/,
    'font-weight': /^(\d{3}|bold|normal)$/,
    'text-align': /^(left|center|right|justify)$/,
  }
  const out = []
  for (const d of String(styleStr || '').split(';')) {
    const i = d.indexOf(':')
    if (i === -1) continue
    const p = d.slice(0, i).trim().toLowerCase()
    const v = d.slice(i + 1).trim().toLowerCase()
    if (rules[p] && rules[p].test(v)) out.push(p + ':' + v)
  }
  return out.join(';')
}

/** 容器内行内渲染（粗体/斜体/链接/图片/行内代码，换行 → <br>），用于 :::style / :::align 内部 */
function wxInline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code style="background:#f0f0f0;padding:2px 4px;border-radius:3px;font-size:14px;">$1</code>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" style="color:#1d70b8;text-decoration:none;">$1</a>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;display:block;" />')
}

function markdownToWechatHtml(md) {
  if (!md) return ''
  // —— 先抽出块级容器，避免被下方线性管线误伤 ——
  let preprocessed = md
    // 自定义样式容器 :::style font-size:17px;line-height:1.6;margin-bottom:24px ... :::
    .replace(/:::style\s+([^\n]+)\n([\s\S]*?)\n:::/g, (m, style, inner) => {
      const safe = sanitizeStyleWx(style)
      if (!safe) return ''
      const innerHtml = wxInline(inner).replace(/\n/g, '<br />')
      return '\n\n<div style="' + safe + '">' + innerHtml + '</div>\n\n'
    })
    // 对齐容器 :::left / :::center / :::right / :::justify ... :::（顺手修复不同步）
    .replace(/:::(left|center|right|justify)\n([\s\S]*?)\n:::/g, (m, align, inner) => {
      const innerHtml = wxInline(inner).replace(/\n/g, '<br />')
      return '\n\n<div style="text-align:' + align + '">' + innerHtml + '</div>\n\n'
    })
    // 行内字号 [[fs:18px]]文字[[/fs]]
    .replace(/\[\[fs:(\d{1,3})(px|em|rem)\]\]([\s\S]*?)\[\[\/fs\]\]/g, (m, num, unit, text) => {
      const safe = sanitizeStyleWx('font-size:' + num + unit)
      return safe ? '<span style="' + safe + '">' + text + '</span>' : m
    })

  let html = preprocessed
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) =>
      '<pre style="background:#f5f5f5;padding:12px;border-radius:4px;overflow-x:auto;font-size:14px;line-height:1.6;"><code>' + escapeHtml(code.trim()) + '</code></pre>'
    )
    .replace(/`([^`]+)`/g, '<code style="background:#f0f0f0;padding:2px 4px;border-radius:3px;font-size:14px;">$1</code>')
    .replace(/^#### (.+)$/gm, '<h4 style="font-size:16px;font-weight:bold;margin:16px 0 8px;">$1</h4>')
    .replace(/^### (.+)$/gm, '<h3 style="font-size:18px;font-weight:bold;margin:18px 0 8px;">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 style="font-size:20px;font-weight:bold;margin:20px 0 10px;">$2</h2>')
    .replace(/^# (.+)$/gm, '<h1 style="font-size:22px;font-weight:bold;margin:22px 0 10px;">$1</h1>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" style="color:#1d70b8;text-decoration:none;">$1</a>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;display:block;" />')
    .replace(/^&gt; (.+)$/gm, '<blockquote style="border-left:4px solid #b1b4b6;padding:8px 14px;color:#505050;margin:8px 0;">$1</blockquote>')
    .replace(/^- (.+)$/gm, '<li style="margin:4px 0;list-style:disc inside;">$1</li>')
    .replace(/^\d+\. (.+)$/gm, '<li style="margin:4px 0;list-style:decimal inside;">$1</li>')
    .replace(/^---$/gm, '<hr style="border:none;border-top:1px solid #ddd;margin:16px 0;" />')
    .replace(/\n\n+/g, '</p><p style="margin:0 0 24px;font-size:17px;line-height:1.6;text-align:justify;text-justify:inter-ideograph;">')
    .replace(/\n/g, '<br />')

  if (!html.startsWith('<')) {
    html = '<p style="margin:0 0 24px;font-size:17px;line-height:1.6;text-align:justify;text-justify:inter-ideograph;">' + html + '</p>'
  }
  return html
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 获取微信 access_token */
async function getAccessToken(appId, appSecret) {
  const url = `${WECHAT_API_BASE}/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(appSecret)}`
  const res = await fetch(url, { method: 'GET' })
  const data = await res.json()
  if (data.errcode && data.errcode !== 0) {
    throw new Error(`[ ${data.errcode} ] ${data.errmsg || '未知错误'}`)
  }
  if (!data.access_token) throw new Error('未返回 access_token')
  return data.access_token
}

/** 粗略 UTF-8 字节数（用于微信 1MB 上限校验） */
function utf8Bytes(s) {
  let n = 0
  for (const ch of String(s || '')) n += ch.codePointAt(0) > 0x7f ? 3 : 1
  return n
}

/**
 * 上传图片到微信：
 *  - kind=cover：新增永久图片素材，返回 { media_id, url }（用于 thumb_media_id / image_info）
 *  - kind=content：上传图文消息内图片，返回 { url }（用于正文 HTML，不占素材库限额）
 */
async function uploadWechatImage(accessToken, kind, filename, base64Data) {
  if (!base64Data) throw new Error('缺少图片数据')
  const clean = String(base64Data).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').replace(/\s/g, '')
  let bytes
  try {
    const bin = atob(clean)
    bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  } catch (_) {
    throw new Error('图片数据格式错误')
  }
  const isCover = kind === 'cover'
  const maxBytes = isCover ? 10 * 1024 * 1024 : 1024 * 1024
  if (bytes.length > maxBytes) {
    throw new Error(isCover ? '封面图片不能超过 10MB' : '正文图片不能超过 1MB（仅支持 jpg/png）')
  }
  const fn = String(filename || '').toLowerCase()
  const ext = fn.endsWith('.png') ? 'png'
    : fn.endsWith('.gif') ? 'gif'
      : fn.endsWith('.bmp') ? 'bmp' : 'jpg'
  const mime = ext === 'png' ? 'image/png'
    : ext === 'gif' ? 'image/gif'
      : ext === 'bmp' ? 'image/bmp' : 'image/jpeg'
  // EdgeOne 运行时用 FormData/Blob 转发微信 multipart 会触发 41005 media data missing；
  // 手动拼 multipart 字节流最稳，文件名只用 ASCII+扩展名避免中文编码问题。
  const boundary = '----WechatUpload' + Math.random().toString(36).slice(2)
  const head = new TextEncoder().encode(
    '--' + boundary + '\r\n' +
    'Content-Disposition: form-data; name="media"; filename="cover.' + ext + '"\r\n' +
    'Content-Type: ' + mime + '\r\n\r\n'
  )
  const tail = new TextEncoder().encode('\r\n--' + boundary + '--\r\n')
  const body = new Uint8Array(head.length + bytes.length + tail.length)
  body.set(head, 0)
  body.set(bytes, head.length)
  body.set(tail, head.length + bytes.length)
  const url = isCover
    ? `${WECHAT_API_BASE}/cgi-bin/material/add_material?access_token=${accessToken}&type=image`
    : `${WECHAT_API_BASE}/cgi-bin/media/uploadimg?access_token=${accessToken}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary },
    body,
  })
  const data = await res.json()
  if (data.errcode && data.errcode !== 0) {
    throw new Error(`[ ${data.errcode} ] ${data.errmsg || '图片上传失败'}`)
  }
  return isCover ? { media_id: data.media_id, url: data.url } : { url: data.url }
}

/** 解析目标公众号凭据（预设号读库；自定义号用前端传入） */
async function resolveAccount(body, env) {
  const { account, appid, appsecret } = body
  let useAppId = appid || ''
  let useAppSecret = appsecret || ''
  let useThumb = ''
  let accountName = ''
  if (account && ACCOUNT_ENV_KEYS[account]) {
    const meta = ACCOUNT_ENV_KEYS[account]
    const cred = await loadCredential(account, env)
    accountName = (cred && cred.name) || meta.name
    useAppId = env[meta.appidEnv] || (cred && cred.appid) || ''
    useAppSecret = env[meta.secretEnv] || (cred && cred.appsecret) || ''
    useThumb = (cred && cred.thumb_media_id) || ''
  }
  return { useAppId, useAppSecret, useThumb, accountName, diagEnv: !!env.SUPABASE_SERVICE_ROLE_KEY, diagFile: !!FILE_SB_KEY }
}

/** 创建草稿并返回 media_id（参数完整对应微信 draft/add 接口） */
async function createDraft(accessToken, opts = {}) {
  const type = opts.article_type === 'newspic' ? 'newspic' : 'news'
  const title = String(opts.title || '').trim()
  if (!title) throw new Error('微信标题不能为空')
  if ([...title].length > 32) throw new Error('微信标题不能超过 32 个字')
  const author = String(opts.author || '').trim()
  if ([...author].length > 16) throw new Error('作者署名不能超过 16 个字')
  const digest = opts.digest !== undefined && opts.digest !== null
    ? String(opts.digest).trim() : String(opts.summary || '').trim()
  if ([...digest].length > 120) throw new Error('摘要不能超过 120 个字')

  const article = {
    article_type: type,
    title,
    need_open_comment: opts.need_open_comment ? 1 : 0,
    only_fans_can_comment: opts.need_open_comment && opts.only_fans_can_comment ? 1 : 0,
  }

  if (type === 'news') {
    if (author) article.author = author
    if (digest) article.digest = digest
    const content = String(opts.content || '')
    if (!content) throw new Error('正文不能为空')
    // 2026-12-27 实测：微信 draft/add 可接受 5 万字以上纯文本与 5.2 万字符长文 HTML，
    // 官方文档「少于 2 万字符」与实际不符；放宽到 5 万字符，保留 1MB 字节硬上限。
    if ([...content].length >= 50000 || utf8Bytes(content) >= 1024 * 1024) {
      throw new Error('正文超出微信限制（需少于 5 万字符且小于 1MB）')
    }
    article.content = content
    const thumb = String(opts.thumb_media_id || '').trim()
    if (!thumb) throw new Error('图文消息需要封面：请上传封面图片，或填写永久 thumb_media_id')
    article.thumb_media_id = thumb
    const sourceUrl = String(opts.content_source_url || '').trim()
    if (sourceUrl) {
      if (utf8Bytes(sourceUrl) > 1024) throw new Error('原文链接不能超过 1KB')
      article.content_source_url = sourceUrl
    }
  } else {
    // 图片消息：正文仅支持纯文本和部分特殊标签，首张图片即为封面
    article.content = String(opts.content || '').trim()
    const list = Array.isArray(opts.image_list)
      ? opts.image_list.map((x) => String(x || '').trim()).filter(Boolean)
      : []
    if (!list.length || list.length > 20) throw new Error('图片消息需要 1–20 张图片（永久 media_id）')
    article.image_info = { image_list: list.map((id) => ({ image_media_id: id })) }
  }

  // 封面裁剪：news 仅支持 2.35_1 / 1_1；newspic 另支持 16_9
  const crops = Array.isArray(opts.crop_percent_list) ? opts.crop_percent_list.filter(Boolean) : []
  if (crops.length) {
    const allowed = type === 'news' ? ['2.35_1', '1_1'] : ['1_1', '16_9', '2.35_1']
    article.cover_info = {
      crop_percent_list: crops.map((c) => ({
        ratio: allowed.includes(c.ratio) ? c.ratio : allowed[0],
        x1: String(c.x1 ?? 0), y1: String(c.y1 ?? 0),
        x2: String(c.x2 ?? 1), y2: String(c.y2 ?? 1),
      })),
    }
  }
  // 文末商品（需公众号已开通带货能力）
  const productKey = String(opts.product_key || '').trim()
  if (productKey) article.product_info = { footer_product_info: { product_key: productKey } }

  const res = await fetch(`${WECHAT_API_BASE}/cgi-bin/draft/add?access_token=${accessToken}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articles: [article] }),
  })
  const data = await res.json()
  if (data.errcode && data.errcode !== 0) {
    throw new Error(`[ ${data.errcode} ] ${data.errmsg || '未知错误'}`)
  }
  return data.media_id
}

/** 发布草稿 */
async function publishDraft(accessToken, mediaId) {
  const res = await fetch(`${WECHAT_API_BASE}/cgi-bin/freepublish/submit?access_token=${accessToken}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ media_id: mediaId }),
  })
  const data = await res.json()
  if (data.errcode && data.errcode !== 0) {
    throw new Error(`[ ${data.errcode} ] ${data.errmsg || '未知错误'}`)
  }
  return data
}

export async function onRequestPost(context) {
  // 2026-11-28 二次盘点：直连 Supabase 的函数此前无 bot 防护/无限流，
  // 长时间占用免费实例仅 10 个连接池位。已知 bot 直接 403；其余按 IP 限流。
  const __blocked = botGuard(context.request)
  if (__blocked) return __blocked
  const __limited = ipRateLimit(context.request, 'wechat-publish', 10, 60 * 1000)
  if (__limited) return __limited
  // 先检测出口 IP（在微信调用之前，确保同一连接上下文）
  const egressIP = await detectEgressIP()

  try {
    const body = await context.request.json()
    const {
      account, appid, appsecret, action, kind, filename, data,
      title, content, summary, author, article_type, digest,
      content_source_url, thumb_media_id, image_list, crop_percent_list, product_key,
      need_open_comment, only_fans_can_comment,
    } = body

    // 解析目标公众号：预设 account → 从 Supabase 读凭据；否则用调用方直传 appid/appsecret（兼容旧用法）
    const { useAppId, useAppSecret, useThumb, accountName, diagEnv, diagFile } =
      await resolveAccount(body, context.env || {})

    if (!useAppId || !useAppSecret) {
      return jsonResp({ success: false, error: `缺少 AppID 或 AppSecret（读库失败：envKey=${diagEnv ? '有' : '无'} fileKey=${diagFile ? '有' : '无'}，请检查数据库凭据或服务端凭证）`, egress_ip: egressIP }, 400)
    }

    // 1. 获取 access_token
    const token = await getAccessToken(useAppId, useAppSecret)

    // 2. 图片上传：封面永久素材 / 图文内图片 URL
    if (action === 'upload_image') {
      const uploaded = await uploadWechatImage(token, kind, filename, data)
      return jsonResp({ success: true, ...uploaded, egress_ip: egressIP })
    }

    if (!title || !content) {
      return jsonResp({ success: false, error: '缺少标题或正文', egress_ip: egressIP }, 400)
    }

    // 3. 创建草稿（news 走 Markdown→微信 HTML；newspic 仅纯文本）
    const isNewspic = article_type === 'newspic'
    const finalContent = isNewspic ? content : markdownToWechatHtml(content)
    const draftOpts = {
      title,
      content: finalContent,
      summary,
      article_type: isNewspic ? 'newspic' : 'news',
      author: author !== undefined && author !== null ? author : (ACCOUNT_AUTHOR[account] || ''),
      digest,
      content_source_url,
      thumb_media_id: thumb_media_id || useThumb,
      image_list,
      crop_percent_list,
      product_key,
      // 默认开启留言（旧客户端不传时同样生效）；仅粉丝可评论需同时开启留言
      need_open_comment: need_open_comment === undefined ? 1 : !!need_open_comment,
      only_fans_can_comment: !!only_fans_can_comment,
    }
    const mediaId = await createDraft(token, draftOpts)

    // 4. 发布：认证号可直接群发；个人未认证号无群发权限（48001），降级为「已入草稿箱，去后台手动发布」
    let publishResult = null
    let message = ''
    let draftOnly = false
    try {
      publishResult = await publishDraft(token, mediaId)
      message = `已成功推送到${accountName || '公众号'}（publish_id: ${publishResult.publish_id}）`
    } catch (publishErr) {
      const pm = String((publishErr && publishErr.message) || publishErr || '')
      if (pm.indexOf('48001') !== -1) {
        // 草稿已建成功（实测个人号可用），仅群发被拒——按用户铁律：只推正文、去后台手动发布
        draftOnly = true
        message = `已存入${accountName || '公众号'}草稿箱（该号未开通发布接口权限），请到公众号后台手动发布`
      } else {
        throw publishErr
      }
    }

    return jsonResp({
      success: true,
      draft_only: draftOnly,
      account: account || 'custom',
      account_name: accountName || '自定义公众号',
      publish_result: publishResult,
      media_id: mediaId,
      message,
      egress_ip: egressIP,
    })

  } catch (err) {
    let errorMsg = err.message || String(err)
    // 常见错误码友好提示（保留原始错误码便于排查）
    if (errorMsg.indexOf('40164') !== -1) {
      errorMsg = `IP 白名单校验失败（40164）。本次请求出口 IP：${egressIP || '未知'}。请将此 IP 加入公众号「设置与开发→基本配置→IP白名单」后立即重试。`
    } else if (errorMsg.indexOf('40013') !== -1) {
      errorMsg = 'AppID 不正确（40013），请检查后重试。'
    } else if (errorMsg.indexOf('40125') !== -1) {
      errorMsg = 'AppSecret 不正确（40125），请检查后重试。'
    } else if (errorMsg.indexOf('48001') !== -1) {
      errorMsg = '该账号未开通群发权限（48001）。个人未认证号可能不支持接口群发，建议改为仅创建草稿、手动去公众号后台发布。'
    } else if (errorMsg.indexOf('40001') !== -1) {
      errorMsg = 'access_token 无效或过期（40001），请稍后重试。'
    }

    return jsonResp({
      success: false,
      error: errorMsg,
      egress_ip: egressIP,
    }, 500)
  }
}

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
