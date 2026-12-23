/**
 * 数据 API 封装层
 * - 仅从 Supabase 云数据库读取真实数据
 * - 未配置 Supabase 时：返回空结果（前端显示「暂无数据 / --」），绝不展示伪造示例数据
 */
import { supabase, supabaseDirect, rewriteSupabaseUrl } from './supabase.js'
import { withCache } from '../utils/cache.js'

// ========== 工具函数 ==========
// 格式化函数已统一到 src/utils/format.js（fmtScore/fmtPct/scoreColor 等）

// ========== 投顾产品 ==========
export async function fetchTouguProducts(filters = {}) {
  if (supabase) {
    let query = supabase.from('tougu_products').select('*')
    if (filters.type) query = query.eq('type', filters.type)
    const { data, error } = await query.order('return1y', { ascending: false, nullsFirst: false })
    if (error) throw error
    return data
  }
  // 未配置 Supabase：按最高风控规则返回空，绝不展示伪造的示例数据
  return []
}

// ========== 基金靠谱指数 ==========
// fund_scores 表实际列（核心视图）：代码/名称/分类/详情/评分
// 合规：不再向前端下发短周期（<3 个月）评分列 k0w/k1m ——《证券投资基金评价业务管理暂行办法》
// 第十四条第(七)项禁止发布单一指标排名期间少于 3 个月的结果，页面对应周期已一并下架。
// 2026-12-22 精简：原 38 列中 11 列（sg/daily_change/k3m/k6m/k5/k_all/score_grade/r5y/
// stock_pct/bond_pct/cash_pct）从未被基金评分页读取（表格/详情/导出 CSV 全都不用），
// 全量分批拉取时白占 ~30% 流量与解析时间，故只保留实际用到的 27 列。
const FUND_SCORES_COLS = 'c,n,t0,t1,t1_tt,company,fund_manager,fund_scale,fund_scale_prev,fund_scale_growth,share_scale,manage_fee,custody_fee,sale_fee,found_date,k1,k2,k3,r1y,r2y,r3y,ret_anomaly,inst_hold_pct,invest_style,style_period,tags,fund_status'

// 分类多选：把同维度的多个取值拼成 PostgREST or 表达式（组内并集）。
// 中文分类值用 eq."..." 包裹，避免 PostgREST 误解析；空串 t0（新发基金）同样可用 eq.""。
function categoryOrExpr(field, values) {
  return values.map(v => `${field}.eq."${v}"`).join(',')
}
export function fetchFundScores(params = {}, opts = {}) {
  const key = 'fundScores:' + JSON.stringify(params)
  // opts.signal 不参与缓存键：用户重新筛选时用于取消旧请求，避免旧查询继续占免费实例连接池
  return withCache(key, 60000, () => fetchFundScoresImpl(params, opts.signal || null))
}

// ========== 投资风格 / 概念·行业标签 ==========
// 投资风格：来自公开网络 F10 特色数据页的最新报告期「基金投资风格」，
// 取值为 规模(大/中/小盘) × 风格(价值/平衡/成长) 共 9 种，季度更新。
export const INVEST_STYLE_OPTIONS = [
  '大盘价值', '大盘平衡', '大盘成长',
  '中盘价值', '中盘平衡', '中盘成长',
  '小盘价值', '小盘平衡', '小盘成长',
]
export const INVEST_STYLE_UNDISCLOSED = '未披露'
// 概念/行业标签直接复用「热门」tab 底层的 fund_tags（name + tag_type），
// fund_scores.tags 是 text[]，夜间 promote_staging [2.5] 从 fund_tag_funds 重新应用。
export const TAG_TYPE_CONCEPT = 'concept'
export const TAG_TYPE_INDUSTRY = 'industry'
// 「未分类」哨兵：概念 / 行业筛选里表示「本维度一个标签都没有」
export const TAG_UNDISCLOSED = '未分类'

// 升序数组中 ≤ v 的元素个数（bisect_right），用于计算「严格大于 v」的数量
function bisectRight(arr, v) {
  let lo = 0, hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid] <= v) lo = mid + 1
    else hi = mid
  }
  return lo
}

// 计算基金在「细分品类(t1_tt)」内的靠谱分排名
// 返回 { [code]: { cat, rank, total } }：rank 为该品类内按 k_all 降序的名次（1 起），total 为该品类基金总数
// 用于在组合成份基金后展示「债券型-混合二级 1|1480」这样的细分品类排名
// 优化：仅 2 次查询 —— ①取给定基金自身(1次) ②一次性拉取涉及品类的全量 k_all 在内存排序算排名(1次)，
//       彻底消除原来「每只基金 2 次 count」的 N+1 隐患（列表放大到 300 只时原需 600+ 次请求）
export async function getCategoryRankInfo(codes) {
  if (!supabase || !codes || codes.length === 0) return {}
  const unique = [...new Set(codes.filter(Boolean))]
  try {
    // ① 取给定基金自身的 (code, 品类, k_all)
    const { data, error } = await supabase
      .from('v_fund_scores_all')
      .select('c,t1_tt,k_all')
      .in('c', unique)
    if (error || !data) return {}
    const info = {}
    const cats = []
    const catSet = new Set()
    for (const f of data) {
      const k = f.k_all == null ? null : Number(f.k_all)
      info[f.c] = { cat: f.t1_tt || null, kAll: k }
      if (f.t1_tt && !catSet.has(f.t1_tt)) { catSet.add(f.t1_tt); cats.push(f.t1_tt) }
    }
    if (cats.length === 0) {
      // 所有基金都无细分品类，直接返回空排名
      const result = {}
      for (const f of data) result[f.c] = { cat: info[f.c].cat, rank: null, total: 0 }
      return result
    }
    // ② 一次性拉取这些品类下的全部 (t1_tt, k_all)
    //    失败时降级：返回步骤①的基础信息，rank=null
    const { data: all, error: e2 } = await supabase
      .from('v_fund_scores_all')
      .select('t1_tt,k_all')
      .in('t1_tt', cats)
    if (e2 || !all) {
      console.warn('[getCategoryRankInfo] 品类排名查询失败，降级为仅显示分类（无排名）')
      const result = {}
      for (const f of data) result[f.c] = { cat: info[f.c].cat, rank: null, total: 0 }
      return result
    }
    // 按品类聚合 k_all（升序），用于二分查找排名
    const byCat = {}
    for (const f of all) {
      const k = f.k_all == null ? null : Number(f.k_all)
      if (k == null) continue
      if (!byCat[f.t1_tt]) byCat[f.t1_tt] = []
      byCat[f.t1_tt].push(k)
    }
    const totals = {}
    for (const cat of Object.keys(byCat)) {
      byCat[cat].sort((a, b) => a - b)
      totals[cat] = byCat[cat].length
    }
    // ③ 计算每只基金排名：品类内 k_all 严格大于本基金的数量 + 1
    const result = {}
    for (const f of data) {
      const r = info[f.c]
      if (!r.cat || r.kAll == null) {
        result[f.c] = { cat: r.cat, rank: null, total: r.cat ? (totals[r.cat] || 0) : 0 }
        continue
      }
      const total = totals[r.cat] || 0
      const rank = total - bisectRight(byCat[r.cat] || [], r.kAll) + 1
      result[f.c] = { cat: r.cat, rank, total }
    }
    return result
  } catch (e) {
    console.error('[getCategoryRankInfo]', e)
    return {}
  }
}

// 按指定评分列（默认 k1=1年评分）在「细分品类(t1_tt)」内排名
// 返回 { [code]: { cat, score, rank, total } }：
//   - cat: 细分品类名（t1_tt）
//   - score: 该基金在 scoreCol 上的评分（如 k1）
//   - rank: 该品类内按 scoreCol 降序的名次（1 起），total 为该品类基金总数
// 用于在组合成份基金后展示「分类 + 1年评分 + 排名 153|1480」
// 允许作为 scoreCol 的列名白名单（避免拼接进查询字符串时产生 SQL 注入）
const SCORE_COLS = new Set(['k0w', 'k1m', 'k3m', 'k6m', 'k1', 'k2', 'k3', 'k5', 'k_all'])
// 品类总数缓存：同一组合里多只基金常属同一品类，避免重复 COUNT
const _catTotalCache = new Map()

export async function getCategoryRankInfoByScore(codes, scoreCol = 'k1') {
  if (!supabase || !codes || codes.length === 0) return {}
  if (!SCORE_COLS.has(scoreCol)) {
    console.error('[getCategoryRankInfoByScore] 非法 scoreCol:', scoreCol)
    return {}
  }
  const unique = [...new Set(codes.filter(Boolean))]
  try {
    // ① 批量取所有基金的 (code, 细分品类 t1_tt, 评分) —— 1 次查询搞定全部基金
    const { data, error } = await supabase
      .from('v_fund_scores_all')
      .select(`c,t1_tt,${scoreCol}`)
      .in('c', unique)
    if (error || !data) return {}
    const info = {}
    const cats = []
    const catSet = new Set()
    for (const f of data) {
      const k = f[scoreCol] == null ? null : Number(f[scoreCol])
      info[f.c] = { cat: f.t1_tt || null, score: k }
      if (f.t1_tt && !catSet.has(f.t1_tt)) { catSet.add(f.t1_tt); cats.push(f.t1_tt) }
    }
    if (cats.length === 0) {
      const result = {}
      for (const f of data) result[f.c] = { cat: info[f.c].cat, score: info[f.c].score, rank: null, total: 0 }
      return result
    }
    // ② 批量取这些品类下的全部 (t1_tt, 评分) —— 分页拉全量后内存排序算排名（避免 1000 行上限截断导致排名错）
    //    注意：此步骤失败不应丢弃步骤①已获取的基金基础信息，降级返回 rank=null 即可
    const all = []
    let from = 0
    const PAGE = 1000
    let rankQueryOk = true
    while (true) {
      const { data: page, error: e2 } = await supabase
        .from('v_fund_scores_all')
        .select(`t1_tt,${scoreCol}`)
        .in('t1_tt', cats)
        .range(from, from + PAGE - 1)
      if (e2) {
        console.warn('[getCategoryRankInfoByScore] 品类排名查询失败，降级为仅显示分类+评分（无排名）:', e2.message || e2)
        rankQueryOk = false
        break
      }
      if (!page || page.length === 0) break
      all.push(...page)
      if (page.length < PAGE) break
      from += PAGE
    }
    const byCat = {}
    for (const f of all) {
      const k = f[scoreCol] == null ? null : Number(f[scoreCol])
      if (k == null) continue
      if (!byCat[f.t1_tt]) byCat[f.t1_tt] = []
      byCat[f.t1_tt].push(k)
    }
    const totals = {}
    for (const cat of Object.keys(byCat)) {
      byCat[cat].sort((a, b) => a - b) // 升序，配合 bisectRight 计算降序名次
      totals[cat] = byCat[cat].length
    }
    // ③ 计算排名：品类内 score 严格大于本基金的只数 + 1（降序名次），纯内存计算
    //    若步骤②失败（rankQueryOk=false），则返回步骤①的基础信息，rank=null
    const result = {}
    if (!rankQueryOk || all.length === 0) {
      // 降级：只返回分类+评分，无排名数据
      for (const f of data) {
        const r = info[f.c]
        result[f.c] = { cat: r.cat, score: r.score, rank: null, total: 0 }
      }
      return result
    }
    for (const f of data) {
      const r = info[f.c]
      if (!r.cat || r.score == null) {
        result[f.c] = { cat: r.cat, score: r.score, rank: null, total: r.cat ? (totals[r.cat] || 0) : 0 }
        continue
      }
      const total = totals[r.cat] || 0
      const rank = total - bisectRight(byCat[r.cat] || [], r.score) + 1
      result[f.c] = { cat: r.cat, score: r.score, rank, total }
    }
    return result
  } catch (e) {
    console.error('[getCategoryRankInfoByScore] 异常，降级返回空（分类/排名均不可用）:', e)
    return {}
  }
}

// ========== 份额 / 持有期 / 规模的「多选」服务端下推 ==========
// 之所以必须走服务端：fund_scores 查询不带 count='exact'（会触发 57014 statement timeout），
// 前端 totalCount 恒为 null、仅以已加载条数兜底；任何「只在客户端筛」的条件都会
// 让首页 1000 条里命中数严重偏少，且翻页时计数与列表不一致。
// 多选 = 同一筛选维度内取「并集」，只能用一个 regex（或一个 or 表达式）表达，故统一在服务端构造。

// ---------- 份额 ----------
export const SHARE_CLASS_MAIN = 'MAIN'          // 「主代码」档
export const SHARE_CLASS_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'R', 'T', 'Y']
// 产品类型后缀（ETF联接 必须排在 ETF 前，避免被误剥）
const SHARE_PRODUCT_SUFFIX = '(ETF联接|ETF|LOF|FOF|QDII|REITs|REIT)$'
// 主代码：名称末位不是份额字母，或名称本身就是产品类型后缀结尾
export const MAIN_CODE_REGEX = '^(.*[^ABCDEFHIRTY]|.*(ETF|LOF|FOF|QDII|REIT))$'

/**
 * 份额多选 → 服务端过滤条件。
 * 与前端原 extractShareClass() 判定**逐档完全一致**（已用 SQL 对 11 个档位全量核对，差值均为 0）：
 *   字母档 = 名称末位为该字母 且 名称不以产品类型后缀结尾（否则 「XXETF」 会被误判成 F 类）。
 * 返回 { match, notMatch }；notMatch 为 null 表示无需附加取反条件。返回 null 表示不做过滤。
 */
export function shareClassFilter(selected) {
  if (!selected || !selected.length) return null
  const hasMain = selected.includes(SHARE_CLASS_MAIN)
  const letters = selected.filter(s => s !== SHARE_CLASS_MAIN && SHARE_CLASS_LETTERS.includes(s))
  const parts = []
  if (hasMain) parts.push('.*[^ABCDEFHIRTY]', '.*(ETF|LOF|FOF|QDII|REIT)')
  if (letters.length) parts.push('.*(' + letters.join('|') + ')$')
  if (!parts.length) return null
  return {
    match: '^(' + parts.join('|') + ')$',
    // 仅选字母档时需要排除产品类型后缀结尾的名称；与「主代码」同选时无需（主代码分支已覆盖）
    notMatch: hasMain ? null : SHARE_PRODUCT_SUFFIX,
  }
}

// ---------- 持有期 ----------
// 持有期：fund_scores 无该列，按基金名称中的持有期字样推导（与页面展示口径一致）。
// 分词两类，处理边界差异：
//   ① 数字型词（7天 / 30天 / 1个月 / 12个月…）：前面必须是行首或非数字，避免「210天」被「10天」误命中；
//   ② 中文型词（一年 / 三个月 / 双月…）：不加前导边界 —— 否则「养老目标2060五年持有」的
//      「五年」因前面是数字「0」而被误排除（实测该基金确实属于 5 年持有，必须收进来）。
const HOLDING_PERIOD_TOKENS = {
  '7天':   { d: ['7天', '7日'], c: [] },
  '30天':  { d: ['30天', '30日', '1个月', '1月'], c: ['一个月'] },
  '60天':  { d: ['60天', '60日', '2个月', '2月'], c: ['两个月', '双月'] },
  '90天':  { d: ['90天', '90日', '3个月', '3月'], c: ['三个月'] },
  '120天': { d: ['120天', '120日', '4个月', '4月'], c: ['四个月'] },
  '180天': { d: ['180天', '180日', '6个月', '6月'], c: ['六个月', '六月'] },
  '1年':   { d: ['1年', '12个月', '12月'], c: ['一年'] },
  '2年':   { d: ['2年', '24个月'], c: ['两年'] },
  '3年':   { d: ['3年', '36个月'], c: ['三年'] },
  '5年':   { d: ['5年', '60个月'], c: ['五年'] },
}

// 「无限制」不是名称字段（全库 0 条名称含此词），而是「没有持有期条款」的口径：名称不含「持有」。
// 用负向前瞻一次表达（Postgres ARE 支持 (?!...)）：字符串中每个「持」后面都不跟「有」。
export const HOLDING_NO_LIMIT = '无限制'
// 「无限制」的等价子串判据（取反匹配即得该档；保留给单档老参数使用）
export const HOLDING_NAME_MARK = '持有'
const HOLDING_NO_LIMIT_REGEX = '^(?:[^持]|持(?!有))*$'

// 供 UI 渲染的持有期选项（顺序即展示顺序）
export const HOLDING_PERIOD_OPTIONS = [HOLDING_NO_LIMIT, ...Object.keys(HOLDING_PERIOD_TOKENS)]

/**
 * 持有期多选 → 单个服务端 regex（null 表示不做过滤）。
 * 各档 token 合并进同一分支，多档即并集；「无限制」为独立分支与各档 OR。
 * 单档结果与逐档写法完全等价（例：['30天'] → (?:(?:^|[^0-9])(?:30天|30日|1个月|1月)|(?:一个月)).{0,4}持有）。
 */
export function holdingPeriodRegex(selected) {
  const list = Array.isArray(selected) ? selected : (selected ? [selected] : [])
  if (!list.length) return null
  const wantNoLimit = list.includes(HOLDING_NO_LIMIT)
  const dt = []
  const ct = []
  for (const k of list) {
    const t = HOLDING_PERIOD_TOKENS[k]
    if (!t) continue
    dt.push(...t.d)
    ct.push(...t.c)
  }
  const parts = []
  if (dt.length || ct.length) {
    const alts = []
    if (dt.length) alts.push('(?:^|[^0-9])(?:' + dt.join('|') + ')')
    if (ct.length) alts.push('(?:' + ct.join('|') + ')')
    parts.push('(?:' + alts.join('|') + ').{0,4}持有')
  }
  if (wantNoLimit) parts.push('(?:' + HOLDING_NO_LIMIT_REGEX + ')')
  return parts.length ? parts.join('|') : null
}

// ---------- 规模 ----------
/**
 * 规模区间多选 → PostgREST or 表达式（null 表示不做过滤）。
 * ranges: [[min|null, max|null], ...]，单位亿元。
 * 单段由调用方走 gte/lte（保持与旧行为逐字节一致），此处只负责多段拼接。
 */
export function scaleFilterExpr(ranges) {
  if (!ranges || !ranges.length) return null
  const parts = []
  for (const [mn, mx] of ranges) {
    const conds = []
    if (mn != null) conds.push('fund_scale.gte.' + mn)
    if (mx != null) conds.push('fund_scale.lte.' + mx)
    if (!conds.length) continue
    parts.push(conds.length === 1 ? conds[0] : 'and(' + conds.join(',') + ')')
  }
  return parts.length ? parts.join(',') : null
}

// ---------- 概念 / 行业标签 ----------
/** PostgREST 数组字面量元素：含逗号 / 引号 / 花括号 / 反斜杠时用双引号包裹 */
function pgArrayVal(v) {
  const s = String(v)
  return /[,"{}]/.test(s) || s.includes('\\')
    ? '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
    : s
}

/**
 * 概念 / 行业各自生成一个 OR 组（2026-11-14 增加「未分类」）。
 * 组内是并集，两个维度分别成组，由顶层 and=(or(...),or(...)) 取交集。
 * 「未分类」按维度判定，靠 fund_scores / fund_scores_main 上的布尔列
 * has_concept / has_industry（由 promote_staging [2.5] 按 fund_tags.tag_type 重算）。
 * 不用「把 101/85 个标签名拼成 not.ov」的写法：那种 3-6KB 中文查询串经
 * EdgeOne 同域代理会被 4095 上限拒绝，列表 502。布尔列让查询串缩到几十字节。
 * tags.is.null / tags.eq.{} 为兜底：布尔列尚未回填时退化为「完全无标签」，不会报错。
 */
function tagGroupExpr(selected, flagCol) {
  if (!selected || !selected.length) return null
  const known = selected.filter(t => t !== TAG_UNDISCLOSED)
  const wantNone = known.length !== selected.length
  const parts = known.map(t => `tags.cs.{${pgArrayVal(t)}}`)
  if (wantNone) {
    parts.push('tags.is.null', 'tags.eq.{}', `${flagCol}.eq.false`)
  }
  return parts.length ? parts.join(',') : null
}

async function fetchFundScoresImpl(params = {}, externalSignal = null) {
  const { t0, t1, categoryGroups, search, kKey = 'k1', page = 1, pageSize = 100, sortAsc, etf, lof, dk, sg, zz, dailyLimit, retAnomaly, scaleMin, scaleMax, stockMin, stockMax, bondMin, bondMax, cashMin, cashMax, instMin, instMax, sortField, sortDir, mainCode, holding, shareClasses, holdingPeriods, scaleRanges, investStyles, tagFilters, conceptTagFilters, industryTagFilters, allConceptTags, allIndustryTags, fundStatus, countOnly = false } = params
  if (supabase) {
    // 列表请求不带 count（22000+ 行 × 30 列曾触发 57014）。精确总数改由
    // countOnly 模式复用同一条过滤链，只 select c + head + count=exact（见下方），
    // 保证「筛选结果」与列表口径完全一致，且每页仍可只加载 pageSize 条。
    // 「主代码」单选：改查服务端去重视图 fund_scores_main。
    // 该视图按「基金主体名（剥掉份额字母/前后端括号后缀）」分组，组内按
    //   最早成立日 → 并列时 A 份额 → 无份额后缀 → 其它字母 → 前后端变体 → 代码最小，
    // 每只基金恰好保留一行。旧 MAIN_CODE_REGEX（仅「名称末位不是份额字母」）在 28315 行里
    // 只能命中 4955 行，会漏掉绝大多数以 A/C 结尾的基金、且无法排除 A(后端) 等变体，
    // regex 也无法表达「组内选一个」，故用视图。
    // 选中其它份额档或「全部」时回到原表，保留既有份额多选语义。
    const mainOnly = Array.isArray(shareClasses) && shareClasses.length === 1
      && shareClasses[0] === SHARE_CLASS_MAIN && !mainCode
    const table = mainOnly ? 'fund_scores_main' : 'v_fund_scores_all'
    // countOnly 只构造查询串（交给 /api/fs-count 在服务端计数），不在这里发请求：
    // 直接发 PostgREST count=exact 会被 CDN 拦（入站 Prefer 头 502 / 206 响应 502）。
    let query = countOnly
      ? supabase.from(table).select('c')
      : supabase.from(table).select(FUND_SCORES_COLS)
    // ⚠️ PostgREST 查询串只有一个 or= 参数，而 supabase-js 的 .or() 用 set() 而非 append()，
    //    多次调用会互相覆盖 —— 「搜索 + 定开 + 规模多段 + 风格多选 + 概念/行业」同时启用时
    //    只剩最后一组条件，其余静默失效。这里把每个维度内的并集收集成 orGroups，
    //    末尾合成单个 and=(or(...),or(...))，保证「组内 OR、组间 AND」。
    const orGroups = []
    // 分类筛选（2026-11-25 重写）：按一级分类分组，每组独立成一条 AND 条件，
    // 组间取并集（OR）。这样「债券型勾全部（无二级勾选）」= 该组只按一级过滤，
    // 自然包含债券型下所有二级；「混合型勾偏股」= 混合型 AND 偏股。互不干扰。
    // categoryGroups: [{ t0: ['债券型','债券型基金'], t1: [] }, ...]
    if (Array.isArray(categoryGroups) && categoryGroups.length > 0) {
      const groupFlat = []
      // 展开成扁平的 and/or 条件列表，交给 orGroups 合成 or=(...)。
      // 注意 PostgREST 不允许 and(...) 内嵌 or(...)，所以一级多原始值、二级多选
      // 都在最外层展开：每对 (原始t0 × 二级) 各生成一条 and(...)，无二级则 t0.eq。
      for (const g of categoryGroups) {
        const t0Arr = (g.t0 || []).filter(v => v !== undefined && v !== null)
        const t1Arr = (g.t1 || []).filter(v => v !== undefined && v !== null)
        if (!t0Arr.length) continue
        if (t1Arr.length) {
          for (const t0 of t0Arr) {
            for (const t1 of t1Arr) {
              groupFlat.push(`and(t0.eq."${t0}",t1_tt.eq."${t1}")`)
            }
          }
        } else {
          // 该一级选「全部」：只按一级过滤，覆盖其下所有二级分类
          for (const t0 of t0Arr) groupFlat.push(`t0.eq."${t0}"`)
        }
      }
      if (groupFlat.length === 1) {
        orGroups.push(groupFlat[0])
      } else if (groupFlat.length > 1) {
        orGroups.push(groupFlat.join(','))
      }
    } else if (t0) {
      // 兼容旧调用（其它页面直接传 t0/t1）
      const t0Arr = Array.isArray(t0) ? t0 : [t0]
      if (t0Arr.length === 1) {
        query = t0Arr[0] === '' ? query.eq('t0', '') : query.eq('t0', t0Arr[0])
      } else if (t0Arr.length > 1) {
        orGroups.push(categoryOrExpr('t0', t0Arr))
      }
      if (t1) {
        const t1Arr = Array.isArray(t1) ? t1 : [t1]
        if (t1Arr.length === 1) query = query.eq('t1_tt', t1Arr[0])
        else if (t1Arr.length > 1) orGroups.push(categoryOrExpr('t1_tt', t1Arr))
      }
    }
    if (search) orGroups.push(`n.ilike.%${search}%,c.ilike.%${search}%`)
    // 服务端下推：产品类型/状态筛选（避免前端只过滤首页导致计数与展示不一致）
    if (etf) {
      if (etf === '1') query = query.ilike('n', '%ETF%')
      else if (etf === '0') query = query.not('n', 'ilike', '%ETF%')
    }
    if (lof) {
      if (lof === '1') query = query.ilike('n', '%LOF%')
      else if (lof === '0') query = query.not('n', 'ilike', '%LOF%')
    }
    if (dk) {
      if (dk === '1') orGroups.push('n.ilike.%定开%,n.ilike.%定期开放%')
      else if (dk === '0') query = query.not('n', 'ilike', '%定开%').not('n', 'ilike', '%定期开放%')
    }
    if (sg) {
      if (sg === '1') query = query.eq('sg', 1)
      else if (sg === '0') query = query.neq('sg', 1)
    }
    // 指增（指数增强）：名称含「增强」且二级分类 t1 含「指数」
    // 覆盖「指数增强 / 增强指数 / 量化增强 / 增强策略ETF」及「增强指数型债券」；
    // 排除名称含「增强」但非指数型的债基（如增强回报债，t1 为债券型-*）。
    // 注：postgrest-js 无 .and() 方法，用链式 .ilike() 表达 AND（与 etf 过滤同构）。
    if (zz) {
      if (zz === '1') query = query.ilike('n', '%增强%').ilike('t1', '%指数%')
      else if (zz === '0') orGroups.push('n.not.ilike.%增强%,t1.not.ilike.%指数%')
    }
    if (dailyLimit) {
      if (dailyLimit === '1') query = query.gte('daily_change', 20)
      else if (dailyLimit === '0') orGroups.push('daily_change.lt.20,daily_change.is.null')
    }
    // 异常收益标注（2026-10-11）：'1' 仅看异常 / '0' 剔除异常（服务端 ret_anomaly 列）
    if (retAnomaly === '1') query = query.eq('ret_anomaly', true)
    else if (retAnomaly === '0') query = query.eq('ret_anomaly', false)
    // 基金状态（2026-12-07）：新发/正常/清盘，多选并集，服务端下推 fund_status 列。
    // 空数组 = 不过滤；单值用 eq，多值用 orGroups 合成（与分类/风格一致，避免中文 in 解析问题）。
    if (Array.isArray(fundStatus) && fundStatus.length) {
      if (fundStatus.length === 1) query = query.eq('fund_status', fundStatus[0])
      else orGroups.push(fundStatus.map(s => `fund_status.eq."${s}"`).join(','))
    }
    // 基金规模区间（亿元）：服务端下推。多选区间 → or=(and(gte,lte),...)；单区间仍走 gte/lte（与旧行为一致）
    if (scaleRanges && scaleRanges.length) {
      if (scaleRanges.length === 1) {
        const [mn, mx] = scaleRanges[0]
        if (mn != null) query = query.gte('fund_scale', mn)
        if (mx != null) query = query.lte('fund_scale', mx)
      } else {
        const expr = scaleFilterExpr(scaleRanges)
        if (expr) orGroups.push(expr)
      }
    } else {
      if (scaleMin != null) query = query.gte('fund_scale', scaleMin)
      if (scaleMax != null) query = query.lte('fund_scale', scaleMax)
    }
    // 资产配置仓位区间（%）：股票/债券/货币(现金)仓位，服务端下推 gte/lte（与规模同构）
    if (stockMin != null) query = query.gte('stock_pct', stockMin)
    if (stockMax != null) query = query.lte('stock_pct', stockMax)
    if (bondMin != null) query = query.gte('bond_pct', bondMin)
    if (bondMax != null) query = query.lte('bond_pct', bondMax)
    if (cashMin != null) query = query.gte('cash_pct', cashMin)
    if (cashMax != null) query = query.lte('cash_pct', cashMax)
    // 机构持有比例（%）：服务端下推 gte/lte（与仓位筛选同构）
    if (instMin != null) query = query.gte('inst_hold_pct', instMin)
    if (instMax != null) query = query.lte('inst_hold_pct', instMax)
    // 份额（多选，含「主代码」）：名称 regex 服务端下推；mainOnly 已由视图完成去重，无需再筛
    const shareFilter = mainOnly ? null : ((shareClasses && shareClasses.length)
      ? shareClassFilter(shareClasses)
      : (mainCode ? shareClassFilter([SHARE_CLASS_MAIN]) : null))
    if (shareFilter) {
      query = query.filter('n', 'match', shareFilter.match)
      if (shareFilter.notMatch) query = query.not('n', 'match', shareFilter.notMatch)
    }
    // 持有期（多选，含「无限制」）：各档 token 合并为单个 regex 下推
    const holdingRx = (holdingPeriods && holdingPeriods.length)
      ? holdingPeriodRegex(holdingPeriods)
      : (holding ? holdingPeriodRegex([holding]) : null)
    if (holdingRx) query = query.filter('n', 'match', holdingRx)
    // 投资风格（多选，含「未披露」）：同一维度内取并集，服务端下推到
    // fund_scores / fund_scores_main 两张表都有该列，默认「主代码」态同样生效。
    // 单值走 eq（最稳），多值/含未披露走 or；不用 in.(...) 以免中文值被 PostgREST 误解析。
    if (investStyles && investStyles.length) {
      const known = investStyles.filter(s => s !== INVEST_STYLE_UNDISCLOSED)
      const wantNone = known.length !== investStyles.length
      if (known.length === 1 && !wantNone) {
        query = query.eq('invest_style', known[0])
      } else if (!known.length && wantNone) {
        query = query.is('invest_style', null)
      } else {
        const parts = known.map(s => `invest_style.eq."${s}"`)
        if (wantNone) parts.push('invest_style.is.null')
        if (parts.length) orGroups.push(parts.join(','))
      }
    }
    // 概念 / 行业标签（2026-11-14）：两行 UI 各自独立成组，组内并集、组间交集。
    // 「未分类」按维度判定 —— 只有行业标签的基金在概念维度算未分类，反之亦然。
    const conceptExpr = tagGroupExpr(conceptTagFilters, 'has_concept')
    if (conceptExpr) orGroups.push(conceptExpr)
    const industryExpr = tagGroupExpr(industryTagFilters, 'has_industry')
    if (industryExpr) orGroups.push(industryExpr)
    // 兼容旧调用：未传新参数时，仍支持原来「两行合并成一个并集」的 tagFilters。
    if (!conceptExpr && !industryExpr && tagFilters && tagFilters.length) {
      const known = tagFilters.filter(t => t !== TAG_UNDISCLOSED)
      const wantNone = known.length !== tagFilters.length
      const parts = known.map(t => `tags.cs.{${t}}`)
      if (wantNone) { parts.push('tags.is.null'); parts.push('tags.eq.{}') }
      if (parts.length === 1) {
        query = wantNone ? query.is('tags', null) : query.filter('tags', 'cs', `{${known[0]}}`)
      } else if (parts.length > 1) {
        orGroups.push(parts.join(','))
      }
    }
    // 不再过滤 null 评分（否则债券型-混合二级等数据源未覆盖的分类会显示为空）
    // 改用 nullsFirst: false 让 null 排到最后
    // ── 统一下发所有 OR 组（2026-11-13）─────────────────────────────────
    // ≥2 组时下发顶层 and=(or(g1),or(g2),...)：组内是并集，组间与其余 eq/gte/not
    // 条件是交集。线上实测（sb-proxy + fs-count，均 HTTP 200）：
    //   t0 OR = 12087 / 投资风格 OR = 54 / 两者 AND = 51 / 再叠加规模多段 = 25。
    // 单组仍走原来的 or=(...) 查询串，保持既有行为逐字节不变，避免回归。
    // 注意：这里刻意不再下发 or= 参数，and= 与 or= 同时出现虽合法但无必要。
    if (orGroups.length === 1) {
      query = query.or(orGroups[0])
    } else if (orGroups.length > 1) {
      const members = orGroups.map(g => `or(${g})`).join(',')
      query.url.searchParams.set('and', `(${members})`)
    }
    // 排序：若指定了列排序（sortField），则在整个 fund_scores 表（已按筛选条件过滤）基础上按该列排序；
    //       否则按靠谱分周期 kKey 排序。两种排序均在服务端完成，覆盖全表而非仅已加载的 100 条。
    // 精确总数：把「与列表完全相同的过滤链」序列化后交给服务端函数计数。
    // 既不发 Prefer 头、也不经过 206 响应，绕开 EdgeOne CDN 的两处限制。
    if (countOnly) {
      const u = query.url
      const qs = new URLSearchParams(u.search)
      qs.delete('order'); qs.delete('offset'); qs.delete('limit')
      const inner = u.pathname + (qs.toString() ? '?' + qs.toString() : '')
      const base = (typeof location !== 'undefined' &&
        /^(www\.dachu\.me|localhost|127\.0\.0\.1)$/.test(location.hostname))
        ? '/api/fs-count' : 'https://www.dachu.me/api/fs-count'
      const key = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
      const hdrs = key ? { apikey: key, Authorization: `Bearer ${key}` } : {}
      const countUrl = `${base}?path=${encodeURIComponent(inner)}`
      // 2026-12-14：计数请求曾在库卡死时挂住整个筛选流程；这里加 15s 硬超时，
      // 超时即返回 null（页面回退显示「已加载条数」），绝不让请求无限堆积。
      const ctrl = new AbortController()
      if (externalSignal) {
        if (externalSignal.aborted) ctrl.abort()
        else externalSignal.addEventListener('abort', () => ctrl.abort(), { once: true })
      }
      const timer = setTimeout(() => ctrl.abort(), 15000)
      try {
        let res = await fetch(countUrl, { headers: hdrs, signal: ctrl.signal })
        let j = await res.json().catch(() => ({}))
        // 2026-12-07：EdgeOne 对成功计数缓存 5 分钟（s-maxage=300 + stale-while-revalidate），
        // 夜间写库窗口的瞬时空结果可能被 CDN 缓存，用户持续看到「筛选结果 0 只」即使服务端已恢复
        // （实测服务端 10 连测均正常）。count=0 时加时间戳绕过 CDN 缓存回源复核一次；
        // 复核仍为 0 才是真空结果。正常计数路径不受影响，仅多一次请求。
        if (j.count === 0) {
          try {
            const res2 = await fetch(`${countUrl}&_nc=${Date.now()}`, {
              headers: hdrs, cache: 'no-store', signal: ctrl.signal,
            })
            const j2 = await res2.json().catch(() => ({}))
            if (typeof j2.count === 'number') j = j2
          } catch { /* 复核失败则保留首次结果 */ }
        }
        return { data: [], count: typeof j.count === 'number' ? j.count : null }
      } catch (e) {
        console.warn('[fetchFundScoresCount] 请求超时或失败，回退已加载条数', e)
        return { data: [], count: null }
      } finally {
        clearTimeout(timer)
      }
    }
    const orderField = sortField || kKey
    const orderAsc = sortField ? (sortDir === 'asc') : !!sortAsc
    const from = (page - 1) * pageSize
    if (externalSignal) query = query.abortSignal(externalSignal)
    const { data, error } = await query
      .order(orderField, { ascending: orderAsc, nullsFirst: false })
      .range(from, from + pageSize - 1)
    if (error) throw error
    return { data: data || [], count: null }
  }
  // 未配置 Supabase：按最高风控规则返回空，绝不展示伪造的示例数据
  return { data: [], count: 0 }
}

/**
 * 取当前筛选条件下的真实总数（服务端精确计数）。
 *
 * 2026-11-09 重写：原先走 fund-scores-count Edge Function，但该线上函数仍是旧版
 * （按原表计数、默认主代码态口径偏大），且要求登录 session —— 站点已全面开放，
 * 未登录时恒返回 null，页面只能拿「已加载条数」顶替，于是显示「筛选结果 1000 只」。
 * 现在直接复用 fetchFundScoresImpl 的过滤链（countOnly 模式），同一张表 + 同一组条件下
 * head + count=exact，口径与列表 100% 一致，也不需要登录。
 *
 * CDN 会在边缘层拦截入站 `Prefer: count=exact`（502），且会吞掉上游
 * 206 Partial Content 响应。因此改由 functions/api/fs-count.js 在服务端
 * 发出站计数请求，只把总数以普通 200 JSON 返回。
 *
 * 失败返回 null（页面回退显示「已加载条数」）。
 */
export async function fetchFundScoresCount(params = {}, opts = {}) {
  if (!supabase) return null
  // 2026-12-14：取消原来的 3 次重试。每次 /api/fs-count 内部最多发 30+ 次上游探针，
  // 3 次重试就是 90+ 次 REST 调用；库已卡死时重试只会把连接池压得更死。
  // 计数拿不到时页面回退显示「已加载条数」即可，不值得用重试去换。
  try {
    const r = await fetchFundScoresImpl({ ...params, countOnly: true }, opts.signal || null)
    return typeof r.count === 'number' ? r.count : null
  } catch (e) {
    console.warn('[fetchFundScoresCount] 计数失败，回退已加载条数：', e)
    return null
  }
}

// ========== 基金分类（动态，来自 fund_scores 的 t0/t1_tt）==========
// 返回结构：{ t0: [{t0, cnt}], t1: [{t0, t1_tt, cnt}] }
// 一级分类用 t0，二级分类用 t1_tt（货币型 t1_tt 为 NULL，前端单独处理）
// 2026-11-28：兜底不再调用 get_fund_categories() RPC（2.8 万行 GROUP BY 实测 57014），
// 改为按 c 游标分批读取 2000 行 + 前端聚合，单批查询走索引，不会触发全表聚合超时。
export function fetchFundCategories() {
  return withCache('fundCategories', 86400000, fetchFundCategoriesImpl)
}

// 减负 B1（2026-11-27）：分类清单改为夜间 CI 静态导出，前端优先读静态 JSON，
// 避免每次开页面都调用 get_fund_categories() 对 2.8 万行全表聚合
// （PostgREST 实测 statement timeout 57014，是首屏卡住与打满 DB 的元凶之一）。
// 数据真源：GitHub 独立分支 category-data/fund-categories.json（CI 每日聚合+校验后推送）。
// 读取顺序：同源代理 → jsDelivr → raw → 本地 public 基线 → 游标分批读表兜底。
// 结构校验后才采用，任何一层脏数据都不污染分类列表。
const CATEGORY_BRANCH = 'category-data'
const CATEGORY_REPO = 'dachuplus/allfund'
const CATEGORY_SOURCES = [
  () => `/api/category-data?t=${Date.now()}`,
  () => `https://cdn.jsdelivr.net/gh/${CATEGORY_REPO}@${CATEGORY_BRANCH}/fund-categories.json?t=${Date.now()}`,
  () => `https://raw.githubusercontent.com/${CATEGORY_REPO}/${CATEGORY_BRANCH}/fund-categories.json?t=${Date.now()}`,
  () => `/fund-categories.json?t=${Date.now()}`, // 随站点部署的本地基线
]
function validCategoryData(d) {
  return !!(d && Array.isArray(d.t0) && d.t0.length >= 5 && Array.isArray(d.t1) && d.t1.length >= 10)
}
async function fetchFundCategoriesImpl() {
  for (const makeUrl of CATEGORY_SOURCES) {
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 10000)
      let res
      try {
        res = await fetch(makeUrl(), { signal: ctrl.signal, cache: 'no-store' })
      } finally {
        clearTimeout(timer)
      }
      if (!res.ok) continue
      const data = await res.json()
      if (validCategoryData(data)) return data
    } catch (e) {
      // 这一层失败，继续尝试下一个源
    }
  }
  // 所有静态源都不可用才回退：按 c 游标分批读表 + 前端聚合，绝不再做全表 GROUP BY。
  if (supabase) {
    const BATCH = 2000
    const t0Map = new Map()
    const t1Map = new Map()
    let lastCode = ''
    for (let guard = 0; guard < 100; guard++) {
      let q = supabase.from('v_fund_scores_all').select('c,t0,t1_tt')
        .order('c', { ascending: true }).limit(BATCH)
      if (lastCode) q = q.gt('c', lastCode)
      const { data, error } = await q
      if (error) throw error
      if (!data || !data.length) break
      for (const r of data) {
        const t0 = r.t0 || ''
        const t1 = r.t1_tt || ''
        t0Map.set(t0, (t0Map.get(t0) || 0) + 1)
        const key = t0 + '\u0000' + t1
        const item = t1Map.get(key) || { t0, t1_tt: r.t1_tt || null, cnt: 0 }
        item.cnt += 1
        t1Map.set(key, item)
      }
      lastCode = data[data.length - 1].c
      if (data.length < BATCH) break
    }
    const out = {
      t0: Array.from(t0Map, ([t0, cnt]) => ({ t0, cnt })),
      t1: Array.from(t1Map.values()),
    }
    if (validCategoryData(out)) return out
  }
  return { t0: [], t1: [] }
}

// ========== 基金元信息 ==========
export function fetchFundMeta() {
  return withCache('fundMeta', 60000, fetchFundMetaImpl)
}

async function fetchFundMetaImpl() {
  if (supabase) {
    // 取 fund_scores_meta 最新一行（用 limit(1) 而非 .single()，避免多行时
    // pgrst 在 object 模式下返回 406 导致整体查询失败、截止时间显示「暂无/—」）
    // 注：interface_total 列由夜跑 promote_staging 步骤3.5 经 ALTER 创建并写入，
    // 新列上线前若直接 SELECT 会触发「列不存在」错误 → 整体 meta 查询失败、说明行不显示。
    // 故先带该列查询，失败则降级为不含该列的查询，保证页面在列就绪前后都可用。
    const BASE = 'nav_date,total_count,scored_count,tsq,update_time'
    let data = null
    let error = null
    const r1 = await supabase
      .from('fund_scores_meta')
      .select(BASE + ',interface_total')
      .order('tsq', { ascending: false })
      .limit(1)
    if (r1.error) {
      console.warn('[fetchFundMeta] 含 interface_total 查询失败，降级重试:', r1.error?.message || r1.error)
      const r2 = await supabase
        .from('fund_scores_meta')
        .select(BASE)
        .order('tsq', { ascending: false })
        .limit(1)
      data = r2.data
      error = r2.error
    } else {
      data = r1.data
      error = null
    }
    if (error) {
      console.error('[fetchFundMeta] query error:', error)
      throw error
    }
    const row = Array.isArray(data) ? data[0] : data
    if (row && (row.tsq || row.update_time || row.nav_date)) {
      // 统一截止时间字段：优先 tsq → update_time → nav_date，供前端统一读取
      return { ...row, updateTime: row.tsq || row.update_time || row.nav_date }
    }
    console.warn('[fetchFundMeta] no valid row found')
  }
  return null
}

// ========== 热门标签（行业/概念） ==========
export function fetchFundTags() {
  return withCache('fundTags', 3600000, fetchFundTagsImpl) // 缓存1小时
}

async function fetchFundTagsImpl() {
  if (supabase) {
    const { data, error } = await supabase
      .from('fund_tags')
      .select('*')
      .order('sort_order', { ascending: true })
    if (error) throw error
    return data || []
  }
  return []
}

/**
 * 标签关联基金数据的最新写入时间（2026-11-14）。
 * fund_tag_funds 由 scripts/sync_tag_funds_full.py 全量重写；若长期不更新，
 * 热门页的概念/行业覆盖就会失真。页面据此显示数据时间并给出过期提示。
 * 缓存 5 分钟，避免每次渲染都查库。
 */
export function fetchTagFundsTime() {
  return withCache('tagFundsTime', 300000, async () => {
    if (!supabase) return null
    const { data, error } = await supabase
      .from('fund_tag_funds')
      .select('updated_at')
      .order('updated_at', { ascending: false })
      .limit(1)
    if (error) throw error
    return (data && data[0] && data[0].updated_at) || null
  })
}

// ========== 配置（API Key等）==========
export async function fetchConfig(type) {
  if (supabase) {
    const { data, error } = await supabase.from('config').eq('type', type).single()
    if (error) return null
    return data
  }
  return null
}

// ========== PE 历史 ==========
export async function fetchPEHistory(indexCode = '000300') {
  if (supabase) {
    const { data, error } = await supabase
      .from('index_pe_history')
      .select('*')
      .eq('index_code', indexCode)
      .order('trade_date', { ascending: true })
    if (error) throw error
    return data
  }
  return []
}

// ========== 股票选品评分（stock_scores）==========
// 2026-10-02 重构：覆盖面由「沪深300+中证500+中证1000 成分股」升级为
// **沪深京 A 股 + 港股全市场**；评分由基金式（收益/回撤/夏普）改为股票专属五维模型。
// 五维（横截面百分位 0-100）：
//   k_growth 成长 30% ← 营收同比、净利同比、近3年净利复合增速
//   k_quality 质量 25% ← ROE、毛利率、经营现金流含金量
//   k_safety  健康 20% ← 资产负债率(反向)、连续亏损年数(反向)
//   k_value   估值 15% ← PE_TTM(反向)、PB(反向)、PEG(反向)
//   k_momentum 动量 10% ← 近1年收益、近1年最大回撤(反向)、近1年夏普
//   k_all = 加权和（缺失维度按权重归一化；成长/质量任一缺失则 k_all 为 NULL）
// 注意：return_*/max_drawdown 在库中已为「百分比数值」（如 return_1y=361.22 表示 +361.22%），
// 故前端展示时直接 toFixed(2)+'%'，切勿再用 fmtRet（会把小数×100）。
const STOCK_SCORES_COLS =
  'code,name,exchange,industry,close,pe_ttm,pb,mktcap,return_1y,return_3y,max_drawdown,sharpe,' +
  'rev_yoy,profit_yoy,profit_cagr_3y,roe,gross_margin,ocf_to_profit,debt_ratio,loss_years,peg,' +
  'fin_period,risk_flag,k_growth,k_quality,k_safety,k_value,k_momentum,k_all,updated_at'

function applyStockFilters(query, params) {
  const {
    search = '', exchanges = null, onlyScored = false,
    kAllMin = null, kAllMax = null, mktcapMin = null, mktcapMax = null,
    riskMode = 'all', industries = null,
  } = params
  let q = query
  if (search) {
    q = q.or(`name.ilike.%${search}%,code.ilike.%${search}%`)
  }
  // 市场多选：空数组/ null = 全部（不加条件）
  if (Array.isArray(exchanges) && exchanges.length) {
    q = q.in('exchange', exchanges)
  }
  if (Array.isArray(industries) && industries.length) {
    q = q.in('industry', industries)
  }
  if (onlyScored) q = q.not('k_all', 'is', null)
  if (kAllMin != null && kAllMin !== '') q = q.gte('k_all', Number(kAllMin))
  if (kAllMax != null && kAllMax !== '') q = q.lte('k_all', Number(kAllMax))
  if (mktcapMin != null && mktcapMin !== '') q = q.gte('mktcap', Number(mktcapMin))
  if (mktcapMax != null && mktcapMax !== '') q = q.lte('mktcap', Number(mktcapMax))
  if (riskMode === 'risk') q = q.not('risk_flag', 'is', null)
  if (riskMode === 'clean') q = q.is('risk_flag', null)
  return q
}

/**
 * 取总数。
 * ⚠️ 不能用 PostgREST 的 Prefer: count=exact —— 实测经 /api/sb-proxy 一律 502
 * （EdgeOne 平台层拦截，与表大小无关）。改用 SECURITY DEFINER 的 RPC
 * public.stock_scores_stats(p_search, p_exchange, p_only_scored) 精确计数。
 */
async function fetchStockCount(client, params) {
  const {
    search = '', exchanges = null, onlyScored = false,
    kAllMin = null, kAllMax = null, mktcapMin = null, mktcapMax = null,
    riskMode = 'all', industries = null,
  } = params
  try {
    const { data, error } = await client.rpc('stock_scores_stats', {
      p_search: search || null,
      p_exchanges: Array.isArray(exchanges) && exchanges.length ? exchanges : null,
      p_only_scored: !!onlyScored,
      p_k_all_min: kAllMin != null && kAllMin !== '' ? Number(kAllMin) : null,
      p_k_all_max: kAllMax != null && kAllMax !== '' ? Number(kAllMax) : null,
      p_mktcap_min: mktcapMin != null && mktcapMin !== '' ? Number(mktcapMin) : null,
      p_mktcap_max: mktcapMax != null && mktcapMax !== '' ? Number(mktcapMax) : null,
      p_risk_mode: riskMode || 'all',
      p_industries: Array.isArray(industries) && industries.length ? industries : null,
    })
    if (!error && Array.isArray(data) && data.length) {
      return Number(data[0].total) || 0
    }
  } catch (e) {
    console.warn('[fetchStockScores] 总数获取失败，降级为不显示总数:', e)
  }
  return null
}

/**
 * 分页查询。返回 { rows, total, hasMore }
 * 说明：supabase-js 的 .range() 会发 Range 头，而 EdgeOne CDN 在边缘层对 Range 请求
 * 直接返回 416；src/api/supabase.js 已把 Range 等价改写为 offset/limit，此处照常使用 .range()。
 * 多取 1 行用于判断 hasMore（total 为 null 时的兜底）。
 */
export async function fetchStockScores(params = {}) {
  const client = supabase || supabaseDirect
  if (!client) return { rows: [], total: 0, hasMore: false }
  const {
    search = '', exchanges = null, sortKey = 'k_all', sortAsc = false,
    page = 1, pageSize = 50, bottomRisk = true, onlyScored = false,
    kAllMin = null, kAllMax = null, mktcapMin = null, mktcapMax = null,
    riskMode = 'all', industries = null,
  } = params
  const from = Math.max(0, (page - 1) * pageSize)
  const to = from + pageSize // 多取 1 行判断 hasMore
  const maxRetries = 2

  const total = await fetchStockCount(client, {
    search, exchanges, onlyScored, kAllMin, kAllMax, mktcapMin, mktcapMax, riskMode, industries,
  })

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let query = client.from('stock_scores').select(STOCK_SCORES_COLS)
      query = applyStockFilters(query, {
        search, exchanges, onlyScored, kAllMin, kAllMax, mktcapMin, mktcapMax, riskMode, industries,
      })
      if (onlyScored) query = query.not('k_all', 'is', null)
      // 风险股（risk_flag 非空）置底：先按 risk_flag 升序且 NULL 排最前，再按目标列排序
      if (bottomRisk && sortKey === 'k_all') {
        query = query.order('risk_flag', { ascending: true, nullsFirst: true })
      }
      query = query.order(sortKey, { ascending: sortAsc, nullsFirst: false })
      const { data, error } = await query.range(from, to)
      if (error) throw error
      const all = data || []
      const hasMore = all.length > pageSize
      return { rows: hasMore ? all.slice(0, pageSize) : all, total, hasMore }
    } catch (e) {
      console.warn(`[fetchStockScores] 第 ${attempt + 1} 次失败:`, e)
      if (attempt === maxRetries) throw e
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)))
    }
  }
  return { rows: [], total, hasMore: false }
}

/**
 * 四个市场的全量总只数（沪+深+京+港，不含任何筛选条件）。
 * 用于页面顶部「覆盖范围」固定展示 —— 顶部不随筛选/市场分段变化，避免把筛选后的数量
 * 误读成全市场数量；筛选结果数量单独展示在筛选条件行。
 */
export async function fetchStockMarketTotal() {
  const client = supabase || supabaseDirect
  if (!client) return null
  return fetchStockCount(client, {})
}

/**
 * 取 stock_scores 全量去重行业列表（供表头多选筛选）。
 * 走 SECURITY DEFINER RPC public.stock_distinct_industries() —— 直接在前端对 9055 行
 * 做 select('industry') 会撞 PostgREST 1000 行上限，且不保证去重排序。
 */
export async function fetchStockIndustries() {
  const client = supabase || supabaseDirect
  if (!client) return []
  try {
    const { data, error } = await client.rpc('stock_distinct_industries')
    if (!error && Array.isArray(data)) return data.filter(Boolean)
  } catch (e) {
    console.warn('[fetchStockIndustries] 行业列表获取失败:', e)
  }
  return []
}

// ========== 指数五维评分（index_scores）==========
// 2026-10 新增。指数没有财报，五维为：成长 / 估值 / 市值流动性 / 质量 / 股东回报。
// ⚠️ 三个池（broad 规模类 / sector 行业类 / fixed 固收类）**分数不可横向比较**，
//    因为每个池各自做横截面标准化。前端按 pool 分别排名，切换分类才换榜。
const INDEX_SCORES_COLS =
  'code,name,index_class,pool,cons_number,close,trade_date,fin_period,' +
  'k_growth,k_value,k_mktliq,k_quality,k_dividend,k_all,grade,' +
  'profit_cagr_3y,rev_yoy,pe_index,pe_pct_5y,pb,roe,gross_margin,' +
  'ocf_to_profit,debt_ratio,div_yield,payout_per10,mktcap_weighted,mktcap_total,' +
  'top10_weight,cons_match_rate,fin_period_cover,updated_at'

/** 指数池：broad=规模/风格/策略/综合，sector=行业，fixed=固收 */
export const INDEX_POOLS = [
  { key: 'broad', label: '规模风格', desc: '规模 / 风格 / 策略 / 综合类宽基' },
  { key: 'sector', label: '行业', desc: '中证二级行业指数' },
  { key: 'fixed', label: '固收', desc: '利率债 / 信用债 / 可转债指数' },
]

function applyIndexFilters(query, params) {
  const {
    search = '', pool = null, onlyScored = false,
    kAllMin = null, kAllMax = null, grade = 'all', indexClass = '',
  } = params
  if (search) query = query.ilike('name', `%${search}%`)
  if (pool) query = query.eq('pool', pool)
  if (indexClass) query = query.eq('index_class', indexClass)
  if (onlyScored) query = query.not('k_all', 'is', null)
  if (kAllMin != null && kAllMin !== '') query = query.gte('k_all', Number(kAllMin))
  if (kAllMax != null && kAllMax !== '') query = query.lte('k_all', Number(kAllMax))
  if (grade && grade !== 'all') query = query.eq('grade', grade)
  return query
}

async function fetchIndexCount(client, params) {
  const {
    search = '', pool = null, onlyScored = false,
    kAllMin = null, kAllMax = null, grade = 'all', indexClass = '',
  } = params
  try {
    const { data, error } = await client.rpc('index_scores_stats', {
      p_search: search || null,
      p_pool: pool || null,
      p_only_scored: !!onlyScored,
      p_k_all_min: kAllMin != null && kAllMin !== '' ? Number(kAllMin) : null,
      p_k_all_max: kAllMax != null && kAllMax !== '' ? Number(kAllMax) : null,
      p_grade: grade || 'all',
      p_index_class: indexClass || null,
    })
    if (!error && Array.isArray(data) && data.length) return Number(data[0].total) || 0
  } catch (e) {
    console.warn('[fetchIndexScores] 总数获取失败，降级为不显示总数:', e)
  }
  return null
}

/**
 * 拉指数评分。⚠️ 精确计数必须走 SECURITY DEFINER RPC index_scores_stats：
 * EdgeOne CDN 对 `Prefer: count=exact` 头一律返回 502（见 MEMORY.md）。
 */
export async function fetchIndexScores(params = {}) {
  const client = supabase || supabaseDirect
  if (!client) return { rows: [], total: 0, hasMore: false }
  const {
    search = '', pool = 'broad', sortKey = 'k_all', sortAsc = false,
    page = 1, pageSize = 50, onlyScored = false,
    kAllMin = null, kAllMax = null, grade = 'all', indexClass = '',
  } = params
  const from = Math.max(0, (page - 1) * pageSize)
  const to = from + pageSize
  const maxRetries = 2
  const fp = { search, pool, onlyScored, kAllMin, kAllMax, grade, indexClass }

  const total = await fetchIndexCount(client, fp)

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let query = client.from('index_scores').select(INDEX_SCORES_COLS)
      query = applyIndexFilters(query, fp)
      query = query.order(sortKey, { ascending: sortAsc, nullsFirst: false })
      const { data, error } = await query.range(from, to)
      if (error) throw error
      const all = data || []
      const hasMore = all.length > pageSize
      return { rows: hasMore ? all.slice(0, pageSize) : all, total, hasMore }
    } catch (e) {
      console.warn(`[fetchIndexScores] 第 ${attempt + 1} 次失败:`, e)
      if (attempt === maxRetries) throw e
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)))
    }
  }
  return { rows: [], total, hasMore: false }
}

/** 各池的指数总条数（顶部概览用，不随筛选变化） */
export async function fetchIndexPoolTotal() {
  const client = supabase || supabaseDirect
  if (!client) return null
  try {
    const { data, error } = await client.rpc('index_scores_pool_total')
    if (!error && Array.isArray(data)) {
      const out = {}
      for (const r of data) out[r.pool] = Number(r.n) || 0
      return out
    }
  } catch (e) {
    console.warn('[fetchIndexPoolTotal] 获取失败:', e)
  }
  return null
}

/** 某池下可选的 index_class 值（用于分类筛选下拉）。返回去重、按中文排序的数组。 */
export async function fetchIndexClassOptions(pool) {
  const client = supabase || supabaseDirect
  if (!client || !pool) return []
  try {
    const { data, error } = await client
      .from('index_scores')
      .select('index_class')
      .eq('pool', pool)
    if (!error && Array.isArray(data)) {
      const set = new Set()
      for (const r of data) {
        const c = r && r.index_class
        if (c) set.add(c)
      }
      return [...set].sort((a, b) => a.localeCompare(b, 'zh'))
    }
  } catch (e) {
    console.warn('[fetchIndexClassOptions] 获取失败:', e)
  }
  return []
}
