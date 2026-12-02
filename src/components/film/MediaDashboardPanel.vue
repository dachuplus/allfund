<template>
  <section class="mdp">
    <header class="mdp-head">
      <h2 class="mdp-title">传媒研究看板</h2>
      <p class="mdp-intro">
        八张 sheet 只留能改动模型的字段。Sheet 1–6 只填数字与文件标题；所有判断集中在「公司跟踪 + 决策日志」。
      </p>
      <div class="mdp-toolbar">
        <label class="mdp-field">
          <span>周次</span>
          <select v-model="week" class="mdp-select">
            <option v-for="w in weekOptions" :key="w" :value="w">{{ w }}</option>
          </select>
        </label>
        <button v-if="canEdit" type="button" class="mdp-btn" @click="toggleEdit">
          {{ editing ? '退出编辑' : '编辑本周' }}
        </button>
        <button v-if="canEdit && editing" type="button" class="mdp-btn mdp-btn--primary" :disabled="saving" @click="save">
          {{ saving ? '保存中…' : '保存本页' }}
        </button>
        <span v-if="!canEdit" class="mdp-hint">只读：登录管理员账号后可编辑</span>
      </div>
      <p v-if="msg" class="mdp-msg" :class="{ 'mdp-msg--warn': warnOnly }">{{ msg }}</p>
    </header>

    <div class="mdp-tabs">
      <button
        v-for="s in DASHBOARD_SHEETS"
        :key="s.key"
        type="button"
        class="mdp-tab"
        :class="{ active: activeSheet === s.key }"
        @click="activeSheet = s.key"
      >{{ s.label }}</button>
    </div>

    <div class="mdp-sheet-desc">{{ currentSheet.desc }}</div>

    <p v-if="loading" class="mdp-status">正在加载看板数据…</p>
    <p v-else-if="loadError" class="mdp-status mdp-status--err">
      加载失败：{{ loadError }}
      <button type="button" class="mdp-btn" @click="loadWeek">重试</button>
    </p>

    <template v-else>
      <div v-for="f in fields" :key="f.key" class="mdp-block">
        <div class="mdp-block-head">
          <h3 class="mdp-block-title">{{ f.label }}</h3>
          <span v-if="f.source" class="mdp-meta">来源：{{ f.source }}</span>
          <span v-if="f.freq" class="mdp-meta">频率：{{ f.freq }}</span>
        </div>
        <p v-if="f.threshold" class="mdp-note">阈值：{{ f.threshold }}</p>
        <p v-if="f.note" class="mdp-note">{{ f.note }}</p>

        <div v-if="f.type === 'rows'" class="mdp-table-wrap">
          <table class="mdp-table">
            <thead>
              <tr>
                <th v-for="c in f.columns" :key="c">{{ c }}</th>
                <th v-if="editing" class="mdp-op">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in rowsOf(f)" :key="idx">
                <td v-for="c in f.columns" :key="c">
                  <input
                    v-if="editing"
                    v-model="row[c]"
                    class="mdp-input"
                    :class="{ 'mdp-alert': shouldAlert(f, c, row[c]) }"
                    type="text"
                  />
                  <span v-else :class="{ 'mdp-alert': shouldAlert(f, c, row[c]) }">{{ row[c] || emptyText(f) }}</span>
                </td>
                <td v-if="editing" class="mdp-op">
                  <button type="button" class="mdp-link" @click="removeRow(f, idx)">删除</button>
                </td>
              </tr>
              <tr v-if="!rowsOf(f).length">
                <td :colspan="f.columns.length + (editing ? 1 : 0)" class="mdp-empty">{{ f.unavailable ? '无免费公开源' : '未填' }}</td>
              </tr>
            </tbody>
          </table>
          <button v-if="editing" type="button" class="mdp-btn mdp-btn--add" @click="addRow(f)">+ 加一行</button>
        </div>

        <div v-else class="mdp-simple">
          <input v-if="editing" v-model="sheetData[f.key]" class="mdp-input mdp-input--wide" type="text" />
          <span v-else>{{ sheetData[f.key] || emptyText(f) }}</span>
        </div>
      </div>

      <div class="mdp-discipline">
        <h3 class="mdp-block-title">三条使用纪律</h3>
        <ol>
          <li>只填数字，不填形容词。「行业向好」「竞争激烈」「AI 赋能」禁止出现在 Sheet 1–6；主观判断只写 Sheet 7。</li>
          <li>口径一旦定了，一年内不改。改了在控制页记日期和原因，历史数据不追溯调整，另起一列。</li>
          <li>每季度做一次字段瘦身：打开过去 13 周逐列问「这一列改动过我任何一格模型假设吗？」没改过的删掉。</li>
        </ol>
      </div>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useAuth } from '../../composables/useAuth'
import { DASHBOARD_SHEETS, SHEET_FIELDS, BANNED_WORDS_IN_DATA_SHEETS } from '../../data/mediaDashboardSchema'
import { fetchMediaDashboard, fetchMediaDashboardWeeks, saveMediaSheet } from '../../api/mediaDashboard'

const { isOwner, user } = useAuth()
const canEdit = computed(() => isOwner.value || user.value?.email === '57502460@qq.com')

function currentWeek() {
  const d = new Date()
  const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = target.getUTCDay() || 7
  target.setUTCDate(target.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1))
  const w = Math.ceil((((target - yearStart) / 86400000) + 1) / 7)
  return `${target.getUTCFullYear()}-W${String(w).padStart(2, '0')}`
}

const week = ref(currentWeek())
const weekOptions = ref([week.value])
const activeSheet = ref(DASHBOARD_SHEETS[0].key)
const currentSheet = computed(() => DASHBOARD_SHEETS.find(s => s.key === activeSheet.value) || DASHBOARD_SHEETS[0])
const fields = computed(() => SHEET_FIELDS[activeSheet.value] || [])

const allData = ref({})
const sheetData = ref({})
const loading = ref(true)
const loadError = ref('')
const editing = ref(false)
const saving = ref(false)
const msg = ref('')
const warnOnly = ref(false)

function clone(v) { return JSON.parse(JSON.stringify(v)) }

function defaultSheetData(key) {
  const out = {}
  for (const f of SHEET_FIELDS[key] || []) {
    out[f.key] = f.type === 'rows' ? clone(f.initial || []) : (f.initial ?? '')
  }
  return out
}

function rowsOf(f) {
  const v = sheetData.value[f.key]
  return Array.isArray(v) ? v : (sheetData.value[f.key] = [])
}

function emptyText(f) {
  return f.unavailable ? '无免费公开源' : '--'
}

function addRow(f) {
  const row = {}
  for (const c of f.columns) row[c] = ''
  rowsOf(f).push(row)
}

function removeRow(f, idx) { rowsOf(f).splice(idx, 1) }

function shouldAlert(f, col, value) {
  const s = String(value ?? '')
  if (!s) return false
  if (f.key === 'macro_rows' && col === '本周值' && /报警|转负/.test(f.initial?.find?.(r => r['阈值/触发'] && /报警|转负/.test(r['阈值/触发']))?.['阈值/触发'] || '')) {
    // 阈值命中由用户在控制页记录；这里只标出填了值的报警字段，不做自动判定。
  }
  if (f.key === 'ad_rows' && col === '本周值' && /素材生命周期/.test(f.initial?.find?.(r => r.指标 === '素材生命周期（天数）')?.指标 || '')) {
    const n = Number(String(s).replace(/[^\d.-]/g, ''))
    return Number.isFinite(n) && n < 10
  }
  return false
}

function syncSheet() {
  const saved = allData.value[week.value]?.[activeSheet.value]
  // 抓取脚本只写它负责的字段；其余字段必须回落到 schema 初始值，
  // 否则缺键会在页面显示成「--」，看起来像数据没抓。
  sheetData.value = {
    ...defaultSheetData(activeSheet.value),
    ...(saved && Object.keys(saved).length ? clone(saved) : {}),
  }
}

async function loadWeek() {
  loading.value = true
  loadError.value = ''
  try {
    allData.value = await fetchMediaDashboard(week.value)
    syncSheet()
  } catch (e) {
    loadError.value = e?.message || String(e)
  } finally {
    loading.value = false
  }
}

function toggleEdit() { editing.value = !editing.value; msg.value = '' }

function findBannedWords(payload) {
  const text = JSON.stringify(payload)
  return BANNED_WORDS_IN_DATA_SHEETS.filter(w => text.includes(w))
}

async function save() {
  if (!canEdit.value) return
  saving.value = true
  msg.value = ''
  try {
    if (activeSheet.value !== 'company') {
      const bad = findBannedWords(sheetData.value)
      if (bad.length) {
        warnOnly.value = true
        msg.value = `已保存，但检测到主观词：${bad.join('、')}。Sheet 1–6 只填数字与文件标题，请把判断移到 Sheet 7。`
      }
    }
    await saveMediaSheet(week.value, activeSheet.value, clone(sheetData.value))
    if (!allData.value[week.value]) allData.value[week.value] = {}
    allData.value[week.value][activeSheet.value] = clone(sheetData.value)
    if (!weekOptions.value.includes(week.value)) weekOptions.value.unshift(week.value)
    if (!msg.value) { warnOnly.value = false; msg.value = '已保存' }
  } catch (e) {
    warnOnly.value = false
    msg.value = `保存失败：${e?.message || String(e)}`
  } finally {
    saving.value = false
  }
}

watch(activeSheet, syncSheet)
watch(week, loadWeek)

onMounted(async () => {
  try {
    const weeks = await fetchMediaDashboardWeeks()
    weekOptions.value = [...new Set([week.value, ...weeks])].sort().reverse()
  } catch (_) { /* 周次列表拿不到不影响按当前周加载 */ }
  await loadWeek()
})
</script>

<style scoped>
.mdp { max-width: 960px; }
.mdp-title { font-size: 24px; margin: 0 0 8px; color: #0b0c0c; }
.mdp-intro { font-size: 15px; line-height: 1.6; color: #505a5f; margin: 0 0 16px; }
.mdp-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 12px; }
.mdp-field { display: inline-flex; align-items: center; gap: 8px; font-size: 15px; }
.mdp-select, .mdp-input {
  font: inherit; font-size: 15px; color: #0b0c0c; background: #fff;
  border: 2px solid #b1b4b6; padding: 6px 8px; border-radius: 0;
}
.mdp-select:focus, .mdp-input:focus { outline: 3px solid #ffdd00; outline-offset: 0; border-color: #0b0c0c; }
.mdp-input { width: 100%; box-sizing: border-box; }
.mdp-input--wide { max-width: 420px; }
.mdp-alert { background: #fff7bf; border-color: #b18800; }
.mdp-btn {
  font: inherit; font-size: 15px; color: #1d70b8; background: #fff;
  border: 2px solid #1d70b8; padding: 6px 12px; border-radius: 0; cursor: pointer;
}
.mdp-btn:hover { background: #f3f2f1; }
.mdp-btn:disabled { opacity: .5; cursor: default; }
.mdp-btn--primary { color: #fff; background: #1d70b8; }
.mdp-btn--primary:hover { background: #003078; }
.mdp-btn--add { margin-top: 8px; }
.mdp-hint { font-size: 14px; color: #505a5f; }
.mdp-msg { font-size: 15px; color: #00703c; margin: 8px 0 0; }
.mdp-msg--warn { color: #b18800; }
.mdp-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 2px solid #b1b4b6; }
.mdp-tab {
  font: inherit; font-size: 15px; color: #1d70b8; background: transparent;
  border: 0; border-bottom: 4px solid transparent; padding: 8px 12px 6px; cursor: pointer;
}
.mdp-tab.active { color: #0b0c0c; border-bottom-color: #1d70b8; font-weight: bold; }
.mdp-sheet-desc { font-size: 15px; color: #505a5f; margin: 14px 0; line-height: 1.6; }
.mdp-status { font-size: 17px; color: #505a5f; }
.mdp-status--err { color: #d4351c; }
.mdp-block { margin: 20px 0 28px; }
.mdp-block-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; }
.mdp-block-title { font-size: 18px; margin: 0 0 8px; color: #0b0c0c; }
.mdp-meta { font-size: 13px; color: #505a5f; }
.mdp-note { font-size: 14px; color: #505a5f; line-height: 1.6; margin: 4px 0 10px; }
.mdp-table-wrap { overflow-x: auto; border: 1px solid #b1b4b6; }
.mdp-table { width: 100%; border-collapse: collapse; font-size: 15px; }
.mdp-table th, .mdp-table td { border-bottom: 1px solid #b1b4b6; padding: 8px 10px; text-align: left; vertical-align: top; }
.mdp-table th { background: #f3f2f1; font-weight: bold; white-space: nowrap; }
.mdp-table tr:last-child td { border-bottom: 0; }
.mdp-op { width: 64px; white-space: nowrap; }
.mdp-link { font: inherit; font-size: 14px; color: #d4351c; background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
.mdp-empty { color: #505a5f; }
.mdp-simple { font-size: 17px; }
.mdp-discipline { border-top: 2px solid #b1b4b6; margin-top: 32px; padding-top: 12px; }
.mdp-discipline ol { font-size: 15px; line-height: 1.7; color: #0b0c0c; padding-left: 22px; }
@media (max-width: 640px) {
  .mdp-tab { padding: 8px 8px 6px; font-size: 14px; }
  .mdp-table th, .mdp-table td { padding: 6px 8px; font-size: 14px; }
}
</style>
