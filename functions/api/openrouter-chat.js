/**
 * EdgeOne Pages Function — OpenRouter 多模型问答服务端代理
 * 路由：POST /api/openrouter-chat
 *
 * 作用：娱乐 → 工具 → 大模型 tab 的多模型并排问答。
 *       OpenRouter key 收在服务端（EdgeOne 环境变量 OPENROUTER_API_KEY，
 *       回退 gitignored 的 _openrouter_key.js），前端只调同源接口，密钥永不进前端包。
 *
 * 安全护栏：
 *  1. 模型白名单：只允许实测可用的免费模型 ID，禁止前端指定任意（付费）模型。
 *  2. 输入校验：只接受 user/assistant/system 角色，限制条数与总长度。
 *  3. 固定 max_tokens，禁止前端放大导致额度/费用失控。
 *  4. 仅 POST，转发目标固定为 OpenRouter OpenAI 兼容端点。
 *
 * 备案边界：EdgeOne overseas 海外节点运行，转发目标 openrouter.ai 在境外，
 *          全链路无中国大陆境内接入点，不触发 ICP 备案。
 */
import { OPENROUTER_API_KEY as FILE_KEY } from './_openrouter_key.js'
import { logUsage } from './_llm_log.js'
import { extractContent, extractReasoning } from './_llm_reasoning.js'

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
// EdgeOne Pages 函数平台上限约 15-17s，必须在被强杀前返回干净 JSON。
const UPSTREAM_TIMEOUT_MS = 14000
const MAX_MESSAGES = 24
const MAX_TOTAL_CHARS = 12000
const MAX_MAX_TOKENS = 2000

// 免费模型白名单（OpenRouter 当前全部 :free 模型 + 自动路由，2026-12-10 逐个实测）。
// 部分模型有上游限流/地区限制，前端会标注状态；失败时在回答卡里明确提示，不影响其他模型。
const ALLOWED_MODELS = new Set([
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'recursive/flint-v1.1:free',
  '~recursive/flint-latest:free',
  'liquid/lfm-3-1.7b:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'meta/muse-ember-1.1:free',
  'scaledown/toolcall:free',
  'openrouter/free',
])

const VALID_ROLES = new Set(['user', 'assistant', 'system'])

function jsonBody(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function jsonError(msg, status, extra = {}) {
  return jsonBody({ error: msg, proxy: 'openrouter-chat', ...extra }, status)
}

export async function onRequest(context) {
  const req = context.request
  if (req.method.toUpperCase() !== 'POST') {
    return jsonError('method not allowed, use POST', 405)
  }

  const apiKey = (context.env && context.env.OPENROUTER_API_KEY) || FILE_KEY
  if (!apiKey) {
    return jsonError('OPENROUTER_API_KEY not configured on server', 500)
  }

  let body
  try {
    body = await req.json()
  } catch (e) {
    return jsonError('invalid JSON body', 400)
  }

  const model = typeof body?.model === 'string' ? body.model : ''
  if (!ALLOWED_MODELS.has(model)) {
    return jsonError('model not allowed', 400, { model })
  }

  const messages = Array.isArray(body?.messages) ? body.messages : null
  if (!messages || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return jsonError(`messages must be 1..${MAX_MESSAGES}`, 400)
  }
  let totalChars = 0
  const cleanMessages = []
  for (const m of messages) {
    if (!m || !VALID_ROLES.has(m.role) || typeof m.content !== 'string') {
      return jsonError('invalid message role/content', 400)
    }
    totalChars += m.content.length
    cleanMessages.push({ role: m.role, content: m.content })
  }
  if (totalChars > MAX_TOTAL_CHARS) {
    return jsonError(`input too long (max ${MAX_TOTAL_CHARS} chars)`, 400)
  }

  // reasoning 模型需足够 token 预算才能输出正文；固定值，前端不可放大
  const maxTokens = MAX_MAX_TOKENS

  const controller = new AbortController()
  let timer
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve('__timeout__'), UPSTREAM_TIMEOUT_MS)
  })

  const fetchPromise = fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://www.dachu.me/',
      'X-OpenRouter-Title': 'ALLFUND 多模型问答',
    },
    body: JSON.stringify({
      model,
      messages: cleanMessages,
      max_tokens: maxTokens,
    }),
    signal: controller.signal,
    redirect: 'follow',
  }).catch((e) => ({ __fetch_error__: String((e && e.message) || e) }))

  const winner = await Promise.race([fetchPromise, timeoutPromise])
  clearTimeout(timer)

  if (winner === '__timeout__') {
    controller.abort()
    return jsonError(`upstream timeout after ${UPSTREAM_TIMEOUT_MS}ms`, 504)
  }
  if (winner && winner.__fetch_error__) {
    return jsonError('upstream fetch failed: ' + winner.__fetch_error__, 502)
  }

  const upstream = winner
  let data
  try {
    data = await upstream.json()
  } catch (e) {
    return jsonError('upstream returned non-JSON', 502, { status: upstream.status })
  }

  if (!upstream.ok || data?.error) {
    const errMsg = data?.error?.message || data?.error || ('upstream HTTP ' + upstream.status)
    return jsonError(String(errMsg).slice(0, 400), upstream.status || 502)
  }

  const choice = Array.isArray(data?.choices) ? data.choices[0] : null
  const message = choice?.message || {}
  // 多数免费模型强制 reasoning：正文可能为空，但思考过程仍有价值，需原样回传前端。
  const content = extractContent(message)
  const reasoning = extractReasoning(message)
  await logUsage('openrouter', data?.model || model)
  return jsonBody({
    content,
    reasoning,
    model: data?.model || model,
    finish_reason: choice?.finish_reason || null,
    usage: data?.usage
      ? { prompt_tokens: data.usage.prompt_tokens, completion_tokens: data.usage.completion_tokens, total_tokens: data.usage.total_tokens }
      : null,
    empty: !content,
  })
}
