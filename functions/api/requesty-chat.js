/**
 * EdgeOne Pages Function — Requesty 多模型问答服务端代理
 * 路由：POST /api/requesty-chat
 *
 * 作用：娱乐 → 工具 → 大模型 tab 的第二平台（Requesty，200 次/天免费额度）。
 *       Requesty key 收在服务端（EdgeOne 环境变量 REQUESTY_API_KEY，
 *       回退 gitignored 的 _requesty_key.js），前端只调同源接口，密钥永不进前端包。
 *
 * 安全护栏：
 *  1. 模型白名单：只允许实测可用的免费模型 ID，禁止前端指定任意（付费）模型。
 *  2. 输入校验：只接受 user/assistant/system 角色，限制条数与总长度。
 *  3. 固定 max_tokens，禁止前端放大导致额度/费用失控。
 *  4. 仅 POST，转发目标固定为 Requesty OpenAI 兼容端点。
 *  5. 瞬时 403/429（免费模型 20 次/分钟限流）自动重试一次。
 *
 * 备案边界：EdgeOne overseas 海外节点运行，转发目标 router.requesty.ai 在境外，
 *          全链路无中国大陆境内接入点，不触发 ICP 备案。
 */
import { REQUESTY_API_KEY as FILE_KEY } from './_requesty_key.js'
import { logUsage } from './_llm_log.js'
import { extractContent, extractReasoning } from './_llm_reasoning.js'

const REQUESTY_URL = 'https://router.requesty.ai/v1/chat/completions'
// EdgeOne Pages 函数平台上限约 15-17s；单次请求留 13s，重试一次仍可能超过平台上限，
// 因此对重试单独用更短超时，保证整体在平台强杀前返回。
const UPSTREAM_TIMEOUT_MS = 12000
const RETRY_TIMEOUT_MS = 9000
const MAX_MESSAGES = 24
const MAX_TOTAL_CHARS = 12000
const MAX_MAX_TOKENS = 2000

// 免费文字问答模型白名单：2026-12-11 从 /v1/models 按 input_price=0 且 output_price=0
// 且 supports_output_text=true 筛出全部 4 个，并逐个实调验证 cost=0。
// Requesty 免费模型偶发 403（20 次/分钟限流），代理层自动重试一次。
const ALLOWED_MODELS = new Set([
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'google/gemma-4-31b-it',
])

const VALID_ROLES = new Set(['user', 'assistant', 'system'])

function jsonBody(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

async function callUpstream(apiKey, payload, timeoutMs) {
  const controller = new AbortController()
  let timer
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve('__timeout__'), timeoutMs)
  })
  const fetchPromise = fetch(REQUESTY_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://www.dachu.me/',
      'X-Title': 'ALLFUND 多模型问答',
    },
    body: JSON.stringify(payload),
    signal: controller.signal,
    redirect: 'follow',
  }).catch((e) => ({ __fetch_error__: String((e && e.message) || e) }))
  const winner = await Promise.race([fetchPromise, timeoutPromise])
  clearTimeout(timer)
  if (winner === '__timeout__') {
    controller.abort()
    return { __timeout__: true }
  }
  return winner
}

function isTransient(data, status) {
  if (status === 403 || status === 429) return true
  const msg = String((data && data.error && (data.error.message || data.error)) || '').toLowerCase()
  return msg.includes('forbidden') || msg.includes('rate limit') || msg.includes('too many')
}

export async function onRequest(context) {
  const req = context.request
  if (req.method.toUpperCase() !== 'POST') {
    return jsonBody({ error: 'method not allowed, use POST', proxy: 'requesty-chat' }, 405)
  }

  const apiKey = (context.env && context.env.REQUESTY_API_KEY) || FILE_KEY
  if (!apiKey) {
    return jsonBody({ error: 'REQUESTY_API_KEY not configured on server', proxy: 'requesty-chat' }, 500)
  }

  let body
  try {
    body = await req.json()
  } catch (e) {
    return jsonBody({ error: 'invalid JSON body', proxy: 'requesty-chat' }, 400)
  }

  const model = typeof body?.model === 'string' ? body.model : ''
  if (!ALLOWED_MODELS.has(model)) {
    return jsonBody({ error: 'model not allowed', proxy: 'requesty-chat', model }, 400)
  }

  const messages = Array.isArray(body?.messages) ? body.messages : null
  if (!messages || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return jsonBody({ error: `messages must be 1..${MAX_MESSAGES}`, proxy: 'requesty-chat' }, 400)
  }
  let totalChars = 0
  const cleanMessages = []
  for (const m of messages) {
    if (!m || !VALID_ROLES.has(m.role) || typeof m.content !== 'string') {
      return jsonBody({ error: 'invalid message role/content', proxy: 'requesty-chat' }, 400)
    }
    totalChars += m.content.length
    cleanMessages.push({ role: m.role, content: m.content })
  }
  if (totalChars > MAX_TOTAL_CHARS) {
    return jsonBody({ error: `input too long (max ${MAX_TOTAL_CHARS} chars)`, proxy: 'requesty-chat' }, 400)
  }

  const payload = { model, messages: cleanMessages, max_tokens: MAX_MAX_TOKENS }

  let upstream = await callUpstream(apiKey, payload, UPSTREAM_TIMEOUT_MS)
  if (upstream && upstream.__timeout__) {
    return jsonBody({ error: `upstream timeout after ${UPSTREAM_TIMEOUT_MS}ms`, proxy: 'requesty-chat' }, 504)
  }
  if (upstream && upstream.__fetch_error__) {
    return jsonBody({ error: 'upstream fetch failed: ' + upstream.__fetch_error__, proxy: 'requesty-chat' }, 502)
  }

  let data
  try {
    data = await upstream.json()
  } catch (e) {
    return jsonBody({ error: 'upstream returned non-JSON', proxy: 'requesty-chat' }, 502, { status: upstream.status })
  }

  // 瞬时 403/429（免费模型限流）自动重试一次，用更短超时避免超过平台上限
  if (!upstream.ok && isTransient(data, upstream.status)) {
    upstream = await callUpstream(apiKey, payload, RETRY_TIMEOUT_MS)
    if (upstream && upstream.__timeout__) {
      return jsonBody({ error: 'upstream timeout after retry', proxy: 'requesty-chat' }, 504)
    }
    if (upstream && upstream.__fetch_error__) {
      return jsonBody({ error: 'upstream fetch failed after retry: ' + upstream.__fetch_error__, proxy: 'requesty-chat' }, 502)
    }
    try {
      data = await upstream.json()
    } catch (e) {
      return jsonBody({ error: 'upstream returned non-JSON after retry', proxy: 'requesty-chat' }, 502)
    }
  }

  if (!upstream.ok || data?.error) {
    const errMsg = data?.error?.message || data?.error || ('upstream HTTP ' + upstream.status)
    return jsonBody({ error: String(errMsg).slice(0, 400), proxy: 'requesty-chat' }, upstream.status || 502)
  }

  const choice = Array.isArray(data?.choices) ? data.choices[0] : null
  const message = choice?.message || {}
  const content = extractContent(message)
  const reasoning = extractReasoning(message)
  const usage = data?.usage
  await logUsage('requesty', data?.model || model)
  return jsonBody({
    content,
    reasoning,
    model: data?.model || model,
    finish_reason: choice?.finish_reason || null,
    usage: usage ? { prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens, total_tokens: usage.total_tokens, cost: usage.cost } : null,
    empty: !content,
  })
}
