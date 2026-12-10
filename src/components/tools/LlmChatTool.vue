<template>
  <div class="llm-chat">
    <p class="llm-note">
      勾选下方模型后输入问题，各模型会<strong>并排独立回答</strong>，便于对比。
      全部为 OpenRouter 免费模型，由第三方提供，回答仅供参考、不保证准确；请勿输入敏感信息。
      注意：免费额度为账号全局 <strong>50 次请求/天</strong>，勾选 N 个模型发出一次提问即消耗 N 次，请按需勾选。
    </p>

    <!-- 模型勾选区 -->
    <fieldset class="llm-models">
      <legend class="llm-legend">选择模型（可多选，至少 1 个）</legend>
      <div class="llm-model-ops">
        <button type="button" class="llm-op" @click="selectAll">全选全部模型</button>
        <button type="button" class="llm-op" @click="selectStable">只选实测可用</button>
        <button type="button" class="llm-op" @click="selected = []">清空选择</button>
        <span class="llm-selected-count">已选 {{ selected.length }} / {{ models.length }}</span>
      </div>
      <label v-for="m in models" :key="m.id" class="llm-model">
        <input
          type="checkbox"
          :value="m.id"
          v-model="selected"
          class="llm-checkbox"
        />
        <span class="llm-model-name">{{ m.label }}</span>
        <span class="llm-model-desc">{{ m.desc }}</span>
      </label>
    </fieldset>
    <p v-if="!selected.length" class="llm-warn">请至少勾选一个模型。</p>

    <!-- 输入区 -->
    <div class="llm-input-wrap">
      <label class="llm-input-label" for="llm-q">你的问题</label>
      <textarea
        id="llm-q"
        v-model="question"
        class="llm-input"
        rows="4"
        maxlength="6000"
        placeholder="输入你的问题，例如：用一句话解释什么是基金定投"
        :disabled="busy"
        @keydown.ctrl.enter="send"
        @keydown.meta.enter="send"
      ></textarea>
      <div class="llm-actions">
        <button class="llm-send" :disabled="busy || !selected.length || !question.trim()" @click="send">
          {{ busy ? '回答中…' : '发送（Ctrl+Enter）' }}
        </button>
        <button v-if="history.length" class="llm-clear" :disabled="busy" @click="clearAll">清空对话</button>
        <span class="llm-count">{{ question.length }} / 6000</span>
      </div>
    </div>

    <!-- 对话历史 -->
    <div v-if="history.length" class="llm-history">
      <div v-for="turn in reversedHistory" :key="turn.num" class="llm-turn">
        <div class="llm-qbubble">
          <span class="llm-turn-idx">问 {{ turn.num }}</span>
          <span class="llm-qtext">{{ turn.q }}</span>
        </div>
        <div class="llm-answers">
          <div v-for="a in turn.answers" :key="a.id" class="llm-answer">
            <div class="llm-answer-head">
              <span class="llm-answer-model">{{ a.label }}</span>
              <span v-if="a.status === 'loading'" class="llm-tag llm-tag--wait">回答中</span>
              <span v-else-if="a.status === 'error'" class="llm-tag llm-tag--err">失败</span>
              <span v-else-if="a.empty" class="llm-tag llm-tag--err">空回答</span>
              <span v-else class="llm-tag llm-tag--ok">完成</span>
            </div>
            <div class="llm-answer-body">
              <span v-if="a.status === 'loading'" class="llm-loading">生成中…</span>
              <span v-else-if="a.status === 'error'" class="llm-error">{{ a.error }}</span>
              <span v-else-if="a.empty" class="llm-error">模型只输出了思考过程，未给出正文，请重试或换个模型。</span>
              <span v-else class="llm-text">{{ a.content }}</span>
            </div>
            <div v-if="a.usage" class="llm-usage">tokens：{{ a.usage.total_tokens }}</div>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="llm-empty">还没有提问。勾选模型并输入问题开始吧。</div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { toast } from '../../composables/useToast.js'

// 白名单需与 functions/api/openrouter-chat.js 中 ALLOWED_MODELS 保持一致。
// 覆盖 OpenRouter 当前全部免费模型（2026-12-10 实测）；status 为实测状态提示，仅作参考。
const models = [
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', label: 'NVIDIA Nemotron 3 Ultra', desc: '推理型，实测可用' },
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'NVIDIA Nemotron 3.5 Super VL', desc: '多模态，实测可用' },
  { id: 'nvidia/nemotron-3.5-lightning:free', label: 'NVIDIA Nemotron 3.5 Lightning', desc: '快速推理，实测可用' },
  { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', label: 'NVIDIA Nemotron 3 Nano Omni', desc: '多模态推理，实测可用' },
  { id: 'recursive/flint-v1.1:free', label: 'Recursive Flint 1.1', desc: '轻量响应快，实测可用' },
  { id: '~recursive/flint-latest:free', label: 'Recursive Flint Latest', desc: 'Flint 最新版别名，实测可用' },
  { id: 'liquid/lfm-3-1.7b:free', label: 'Liquid AI LFM 3 1.7B', desc: '小模型，实测可用' },
  { id: 'openrouter/free', label: 'OpenRouter 自动选择（免费）', desc: '自动路由到可用免费模型，实测可用' },
  { id: 'google/gemma-4-31b-it:free', label: 'Google Gemma 4 31B', desc: '实测常遇上游限流(429)，失败请重试' },
  { id: 'google/gemma-4-26b-a4b-it:free', label: 'Google Gemma 4 26B A4B', desc: '实测常遇上游限流(429)，失败请重试' },
  { id: 'meta/muse-ember-1.1:free', label: 'Meta Muse Ember 1.1', desc: '实测地区不可用(403)，可能失败' },
  { id: 'scaledown/toolcall:free', label: 'ScaleDown Toolcall', desc: '工具调用专用，普通问答可能无正文' },
]

const selected = ref([models[0].id, models[1].id])
const question = ref('')
const busy = ref(false)
const history = ref([])
// 最新一轮显示在最上面：只倒序渲染，底层数组顺序不变（回答回写依赖 turnIdx 索引）。
// num 为提问时的真实序号，倒序后仍能正确显示「问 N」。
const reversedHistory = computed(() => [...history.value].reverse())
const turns = ref([]) // 发送给 API 的多轮上下文 [{role,content}]

function labelOf(id) {
  const m = models.find((x) => x.id === id)
  return m ? m.label : id
}

// 实测稳定可用的模型（含自动路由），供「只选实测可用」快捷按钮使用
const STABLE_IDS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'recursive/flint-v1.1:free',
  '~recursive/flint-latest:free',
  'liquid/lfm-3-1.7b:free',
  'openrouter/free',
]
function selectAll() {
  selected.value = models.map((m) => m.id)
}
function selectStable() {
  selected.value = [...STABLE_IDS]
}

async function askModel(id, q, contextMessages) {
  const messages = [...contextMessages, { role: 'user', content: q }]
  try {
    const res = await fetch('/api/openrouter-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: id, messages }),
    })
    let data = {}
    try { data = await res.json() } catch (e) { /* ignore */ }
    if (!res.ok || data.error) {
      return { id, label: labelOf(id), status: 'error', error: (data.error || ('HTTP ' + res.status)).toString().slice(0, 200) }
    }
    return {
      id,
      label: labelOf(id),
      status: 'done',
      content: data.content || '',
      empty: !!data.empty,
      usage: data.usage || null,
      model: data.model,
    }
  } catch (e) {
    return { id, label: labelOf(id), status: 'error', error: (e && e.message) || '网络错误' }
  }
}

async function send() {
  const q = question.value.trim()
  if (!q || busy.value || !selected.value.length) return
  busy.value = true
  const ids = [...selected.value]
  const contextMessages = [...turns.value]
  // 先插入用户问题与每个模型的 loading 占位
  const answers = ids.map((id) => ({ id, label: labelOf(id), status: 'loading', content: '', empty: false, usage: null }))
  history.value.push({ num: history.value.length + 1, q, answers })
  const turnIdx = history.value.length - 1
  question.value = ''

  // 并发请求所有勾选模型，各自独立完成，互不阻塞
  await Promise.all(ids.map(async (id, i) => {
    const result = await askModel(id, q, contextMessages)
    // 用 id 回写，避免下标错位
    const arr = history.value[turnIdx]?.answers
    if (arr) {
      const at = arr.findIndex((x) => x.id === id)
      if (at >= 0) arr.splice(at, 1, result)
    }
  }))

  // 记录本轮上下文：用户问题 + 第一个成功模型的回答作为 assistant（仅用于多轮连贯，非准确复现每个模型）
  turns.value.push({ role: 'user', content: q })
  const firstOk = history.value[turnIdx]?.answers.find((a) => a.status === 'done' && !a.empty)
  turns.value.push({ role: 'assistant', content: firstOk ? firstOk.content : '（无回答）' })
  // 控制上下文长度，避免 token 超限
  if (turns.value.length > 12) turns.value = turns.value.slice(-12)
  busy.value = false
}

function clearAll() {
  if (busy.value) return
  history.value = []
  turns.value = []
  question.value = ''
}
</script>

<style scoped>
.llm-chat { padding: 4px 0; }
.llm-note { font-size: 13px; color: #505a5f; line-height: 1.6; margin: 0 0 16px; }
.llm-note strong { color: #0b0c0c; }
.llm-models { border: 1px solid #b1b4b6; padding: 12px 14px 8px; margin: 0 0 16px; }
.llm-legend { font-size: 15px; font-weight: 600; color: #0b0c0c; padding: 0 6px; }
.llm-model-ops { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.llm-op { padding: 6px 10px; font-size: 13px; color: #1d70b8; background: #fff; border: 1px solid #1d70b8; cursor: pointer; }
.llm-op:hover { background: #eef6fc; }
.llm-selected-count { font-size: 13px; color: #505a5f; margin-left: auto; }
.llm-model { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 7px 0; border-bottom: 1px solid #f0f0f0; cursor: pointer; }
.llm-model:last-child { border-bottom: none; }
.llm-checkbox { width: 18px; height: 18px; accent-color: #1d70b8; margin: 0; cursor: pointer; }
.llm-model-name { font-size: 15px; font-weight: 600; color: #0b0c0c; }
.llm-model-desc { font-size: 13px; color: #505a5f; }
.llm-warn { font-size: 13px; color: #d4351c; margin: -8px 0 12px; }
.llm-input-wrap { margin-bottom: 18px; }
.llm-input-label { display: block; font-size: 15px; font-weight: 600; margin-bottom: 6px; color: #0b0c0c; }
.llm-input {
  width: 100%; box-sizing: border-box; padding: 10px 12px; font-size: 15px; line-height: 1.5;
  border: 2px solid #0b0c0c; border-radius: 0; font-family: inherit; resize: vertical;
}
.llm-input:focus { outline: 3px solid #ffdd00; outline-offset: 0; }
.llm-actions { display: flex; align-items: center; gap: 12px; margin-top: 10px; flex-wrap: wrap; }
.llm-send {
  padding: 11px 20px; font-size: 15px; font-weight: 600; color: #fff; background: #00703c;
  border: none; border-bottom: 3px solid #002d18; cursor: pointer;
}
.llm-send:disabled { background: #b1b4b6; border-bottom-color: #8f8f8f; cursor: not-allowed; }
.llm-clear { padding: 10px 14px; font-size: 14px; color: #1d70b8; background: #fff; border: 1px solid #1d70b8; cursor: pointer; }
.llm-clear:disabled { color: #b1b4b6; border-color: #b1b4b6; cursor: not-allowed; }
.llm-count { font-size: 12px; color: #505a5f; margin-left: auto; }
.llm-history { display: flex; flex-direction: column; gap: 20px; }
.llm-turn { border-top: 2px solid #1d70b8; padding-top: 14px; }
.llm-qbubble { display: flex; gap: 10px; align-items: flex-start; background: #eef6fc; padding: 10px 12px; margin-bottom: 12px; }
.llm-turn-idx { font-size: 13px; font-weight: 700; color: #1d70b8; white-space: nowrap; }
.llm-qtext { font-size: 15px; color: #0b0c0c; line-height: 1.5; white-space: pre-wrap; word-break: break-word; }
.llm-answers { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.llm-answer { border: 1px solid #b1b4b6; background: #fff; display: flex; flex-direction: column; }
.llm-answer-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; background: #f8f8f8; border-bottom: 1px solid #b1b4b6; }
.llm-answer-model { font-size: 14px; font-weight: 700; color: #0b0c0c; }
.llm-tag { font-size: 12px; padding: 2px 8px; border: 1px solid; white-space: nowrap; }
.llm-tag--wait { color: #505a5f; border-color: #b1b4b6; background: #fff; }
.llm-tag--ok { color: #00703c; border-color: #00703c; background: #fff; }
.llm-tag--err { color: #d4351c; border-color: #d4351c; background: #fff; }
.llm-answer-body { padding: 12px; flex: 1; min-height: 80px; }
.llm-loading { font-size: 14px; color: #505a5f; }
.llm-error { font-size: 14px; color: #d4351c; line-height: 1.5; }
.llm-text { font-size: 15px; color: #0b0c0c; line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
.llm-usage { font-size: 12px; color: #505a5f; padding: 0 12px 10px; }
.llm-empty { border: 1px dashed #b1b4b6; padding: 24px; text-align: center; color: #505a5f; font-size: 14px; }

@media (max-width: 640px) {
  .llm-answers { grid-template-columns: 1fr; }
  .llm-count { margin-left: 0; }
}
</style>
