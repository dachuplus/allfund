<template>
  <div class="pi">
    <h2 class="pi-title">π 计算速查表（1–100 × π）</h2>
    <p class="pi-intro">
      本表列出 <strong>1 到 100 每个整数乘以 π 的积</strong>（n × π），共 100 行，按每 25 个一组分成四段，便于对照速查。
      所有数值由 <code>Math.PI</code> 当场计算，不做人工录入；可按需要切换 2 / 4 / 6 位小数。
    </p>

    <!-- 一、速查工具 -->
    <section class="pi-sec">
      <h3 class="pi-h">一、速查工具</h3>
      <div class="pi-tools">
        <div class="pi-tool">
          <label class="pi-label" for="pi-n">由整数查 n × π（1–100）</label>
          <input
            id="pi-n"
            v-model="qn"
            class="pi-input"
            type="number"
            min="1"
            max="100"
            inputmode="numeric"
            placeholder="如 37"
            @keyup.enter="doFind"
          />
          <span class="pi-eq">→</span>
          <span class="pi-result">{{ piResult }}</span>
          <button class="pi-btn" type="button" @click="doFind">定位</button>
        </div>
        <div class="pi-tool">
          <span class="pi-label">小数位数</span>
          <div class="pi-precision">
            <button
              v-for="p in PRECISIONS"
              :key="p"
              type="button"
              class="pi-precision-btn"
              :class="{ active: precision === p }"
              @click="precision = p"
            >{{ p }} 位</button>
          </div>
        </div>
      </div>
      <p class="pi-tip">输入后按回车也可以。命中行会在下方表中高亮并滚动定位；π 取 3.141592653589793。</p>
    </section>

    <!-- 二、1–100 × π 全表 -->
    <section class="pi-sec">
      <h3 class="pi-h">二、1–100 × π 全表（{{ precision }} 位小数）</h3>
      <div class="pi-groups">
        <div class="pi-group" v-for="g in GROUPS" :key="g.from">
          <h4 class="pi-group-h">{{ g.from }} – {{ g.to }}</h4>
          <table class="pi-grid">
            <thead>
              <tr><th scope="col">n</th><th scope="col">n × π</th></tr>
            </thead>
            <tbody>
              <tr
                v-for="r in rowsOf(g)"
                :key="r.n"
                :id="'pi-n-' + r.n"
                :class="{ 'pi-hit': hit === r.n }"
              >
                <td class="pi-n">{{ r.n }}</td>
                <td class="pi-v">{{ fmt(r.n * Math.PI) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 三、常用倍数 -->
    <section class="pi-sec">
      <h3 class="pi-h">三、常用倍数速记</h3>
      <div class="pi-chips">
        <span class="pi-chip" v-for="n in COMMON" :key="n">{{ n }}π = {{ fmt(n * Math.PI) }}</span>
      </div>
    </section>

    <!-- 四、常用近似与速算方法 -->
    <section class="pi-sec">
      <h3 class="pi-h">四、常用近似与速算方法</h3>
      <div class="pi-rule" v-for="(r, i) in RULES" :key="i">
        <div class="pi-rule-name">{{ i + 1 }}. {{ r.name }}</div>
        <div class="pi-rule-text">{{ r.rule }}</div>
        <div class="pi-egs">
          <span class="pi-eg" v-for="(e, j) in r.demo" :key="j">{{ e }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

// 口径：1–100 每个整数 × π；所有数值运行时由 Math.PI 计算，杜绝手写数字出错
const GROUPS = [
  { from: 1, to: 25 },
  { from: 26, to: 50 },
  { from: 51, to: 75 },
  { from: 76, to: 100 },
]
const PRECISIONS = [2, 4, 6]
const COMMON = [1, 2, 3, 4, 5, 6, 8, 10, 20, 25, 50, 100]
const rowsOf = (g) => Array.from({ length: g.to - g.from + 1 }, (_, i) => ({ n: g.from + i }))

const precision = ref(4)
const fmt = (v) => v.toFixed(precision.value)

const RULES = computed(() => [
  {
    name: '逐项递推：每加 1 就加一个 π',
    rule: '知道 n × π 后，加 3.1416（或 3.14）就得到 (n + 1) × π；倒着减一个 π 就得到前一项。',
    demo: [`30π ≈ ${fmt(30 * Math.PI)}`, `31π ≈ ${fmt(31 * Math.PI)}`, `32π ≈ ${fmt(32 * Math.PI)}`],
  },
  {
    name: '拆整法：整十整百打底',
    rule: '把 n 拆成「整十 + 个位」，先查 10π / 20π / … / 100π，再加上个位对应的积。',
    demo: [
      `37π = 30π + 7π ≈ ${fmt(37 * Math.PI)}`,
      `68π = 70π − 2π ≈ ${fmt(68 * Math.PI)}`,
      `99π = 100π − π ≈ ${fmt(99 * Math.PI)}`,
    ],
  },
  {
    name: '三种常用近似',
    rule: '粗略估算取 3.14，常用精度取 3.1416，需要分数约分时取 22/7（误差约 0.04%）。',
    demo: ['π ≈ 3.14', 'π ≈ 3.1416', 'π ≈ 22/7'],
  },
  {
    name: '周长与面积直接套用',
    rule: '圆周长 C = 2πr，圆面积 S = πr²；先算出 2r 或 r²，再到表里直接读对应的积。',
    demo: [
      `r = 5：C = 10π ≈ ${fmt(10 * Math.PI)}，S = 25π ≈ ${fmt(25 * Math.PI)}`,
      `r = 10：C = 20π ≈ ${fmt(20 * Math.PI)}，S = 100π ≈ ${fmt(100 * Math.PI)}`,
    ],
  },
])

function clamp(v) {
  if (v === '' || v === null || v === undefined) return 0
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(1, n))
}

const qn = ref(null)
const hit = ref(0)
const piResult = computed(() => {
  const n = clamp(qn.value)
  return n ? `${n} × π ≈ ${fmt(n * Math.PI)}` : '—'
})

function doFind() {
  const n = clamp(qn.value)
  if (!n) return
  hit.value = n
  const el = document.getElementById('pi-n-' + n)
  if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
</script>

<style scoped>
.pi {
  font-size: 14px;
  line-height: 1.6;
  color: #0b0c0c;
}
.pi-title {
  font-size: 22px;
  font-weight: 700;
  margin: 0 0 8px;
  color: #0b0c0c;
}
.pi-intro {
  margin: 0 0 20px;
  color: #505a5e;
  font-size: 13px;
}
.pi-intro code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background: #f3f2f1;
  padding: 1px 4px;
}
.pi-sec {
  margin-bottom: 28px;
}
.pi-h {
  font-size: 18px;
  font-weight: 700;
  color: #0b0c0c;
  margin: 0 0 10px;
  padding-left: 10px;
  border-left: 4px solid #1d70b8;
}
.pi-tip {
  margin: 10px 0 0;
  color: #505a5e;
  font-size: 13px;
}

/* 速查工具条：gov.uk 风格，无圆角无阴影 */
.pi-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 28px;
  margin-bottom: 4px;
}
.pi-tool {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.pi-label {
  font-size: 13px;
  font-weight: 700;
  color: #0b0c0c;
}
.pi-input {
  width: 92px;
  padding: 6px 8px;
  border: 1px solid #0b0c0c;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.pi-input:focus {
  outline: 3px solid #ffdd00;
  outline-offset: 0;
}
.pi-btn {
  background: #1d70b8;
  color: #ffffff;
  border: none;
  padding: 6px 14px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.pi-btn:hover {
  background: #003078;
}
.pi-eq {
  font-size: 15px;
  font-weight: 700;
  color: #0b0c0c;
}
.pi-result {
  display: inline-block;
  min-width: 150px;
  text-align: center;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  background: #f3f2f1;
  border: 1px solid #b1b4b6;
  padding: 4px 8px;
}
.pi-precision {
  display: inline-flex;
}
.pi-precision-btn {
  background: #ffffff;
  color: #0b0c0c;
  border: 1px solid #b1b4b6;
  padding: 6px 12px;
  font-size: 13px;
  cursor: pointer;
  margin-left: -1px;
}
.pi-precision-btn:first-child {
  margin-left: 0;
}
.pi-precision-btn.active {
  background: #1d70b8;
  border-color: #1d70b8;
  color: #ffffff;
  font-weight: 700;
  position: relative;
}
.pi-precision-btn:hover:not(.active) {
  background: #f3f2f1;
}

/* 全表：四段并排，窄屏自动降为两列 / 一列 */
.pi-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 16px;
  align-items: start;
}
.pi-group-h {
  font-size: 14px;
  font-weight: 700;
  color: #ffffff;
  background: #1d70b8;
  margin: 0;
  padding: 6px 10px;
}
.pi-grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.pi-grid th,
.pi-grid td {
  border: 1px solid #b1b4b6;
  padding: 3px 8px;
  text-align: center;
  white-space: nowrap;
}
.pi-grid thead th {
  background: #f3f2f1;
  font-weight: 700;
  color: #0b0c0c;
}
.pi-grid .pi-n {
  font-weight: 700;
  color: #1d70b8;
  width: 40%;
}
.pi-grid .pi-v {
  font-weight: 700;
  color: #0b0c0c;
  text-align: right;
}
.pi-grid tbody tr:hover td {
  background: #d6e8f5;
}
.pi-grid .pi-hit td {
  background: #ffdd00;
  color: #0b0c0c;
}

/* 常用倍数 */
.pi-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pi-chip {
  display: inline-block;
  background: #ffffff;
  border: 1px solid #b1b4b6;
  padding: 3px 10px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

/* 速算方法 */
.pi-rule {
  border: 1px solid #b1b4b6;
  border-left: 4px solid #1d70b8;
  background: #f3f2f1;
  padding: 12px 14px;
  margin-bottom: 10px;
}
.pi-rule-name {
  font-weight: 700;
  color: #1d70b8;
  font-size: 15px;
  margin-bottom: 4px;
}
.pi-rule-text {
  color: #0b0c0c;
  font-size: 13px;
  margin-bottom: 6px;
}
.pi-egs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pi-eg {
  display: inline-block;
  background: #ffffff;
  border: 1px solid #b1b4b6;
  padding: 2px 10px;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
}

@media (max-width: 480px) {
  .pi-title { font-size: 19px; }
  .pi-tools { gap: 12px; }
  .pi-tool { width: 100%; }
}
</style>
