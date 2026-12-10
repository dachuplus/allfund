// 服务端用量记账：把每次成功问答写入 llm_usage_log（service_role）。
// 仅 EdgeOne Function 使用；失败静默，绝不影响问答主流程。
import { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } from './_supabase_service.js'

export async function logUsage(platform, model) {
  try {
    const url = SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/llm_usage_log'
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    try {
      await fetch(url, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({ platform, model: String(model || '').slice(0, 120) }),
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  } catch (e) {
    // 记账失败不影响问答
  }
}
