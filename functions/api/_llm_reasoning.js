// OpenAI 兼容上游在不同模型里把思考内容放在不同字段。
// 统一提取后回传前端，避免「只输出了思考过程」时前端把内容丢掉。
const THINK_TYPES = new Set(['reasoning', 'thinking', 'analysis', 'chain_of_thought', 'cot'])

function textFrom(value) {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) {
    return value.map(textFrom).filter(Boolean).join('\n\n').trim()
  }
  if (value && typeof value === 'object') {
    for (const key of ['text', 'reasoning', 'content', 'value']) {
      const text = textFrom(value[key])
      if (text) return text
    }
  }
  return ''
}

export function extractContent(message) {
  if (!message || typeof message !== 'object') return ''
  if (typeof message.content === 'string') return message.content
  if (!Array.isArray(message.content)) return ''
  return message.content
    .filter((block) => {
      if (typeof block === 'string') return true
      if (!block || typeof block !== 'object') return false
      const type = String(block.type || '').toLowerCase()
      return !THINK_TYPES.has(type)
    })
    .map((block) => (typeof block === 'string' ? block : textFrom(block)))
    .filter(Boolean)
    .join('\n\n')
}

export function extractReasoning(message) {
  if (!message || typeof message !== 'object') return ''
  const chunks = []
  const push = (value) => {
    const text = textFrom(value)
    if (text && !chunks.includes(text)) chunks.push(text)
  }

  push(message.reasoning)
  push(message.reasoning_content)
  push(message.reasoning_content_text)
  push(message.thinking)
  push(message.thinking_content)
  push(message.reasoning_details)

  if (Array.isArray(message.content)) {
    for (const block of message.content) {
      if (!block || typeof block !== 'object') continue
      const type = String(block.type || '').toLowerCase()
      if (THINK_TYPES.has(type)) push(block.text || block.reasoning || block.content)
    }
  }

  return chunks.join('\n\n').slice(0, 12000)
}
