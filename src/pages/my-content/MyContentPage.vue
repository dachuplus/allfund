<template>
  <div class="content-page">
    <!-- 二级分类导航：博客（/blog，单分类）/ 娱乐下的影视 · 美食 · 工具 · 游戏 · 奥数 · 语文 · 英文 · 信奥。
         博客模式下仅一个分类，隐藏 tab 栏；娱乐模式下多分类展示。 -->
    <div class="cp-tabs" v-if="visibleCategories.length > 1">
      <div class="cp-tab-list">
        <div
          v-for="c in visibleCategories"
          :key="c.key"
          class="cp-tab"
          :class="{ active: category === c.key }"
          @click="setCategory(c.key)"
        >{{ c.label }}</div>
      </div>
    </div>

    <!-- 诊断：当没有任何二级分类可见时显示当前登录/权限状态 -->
    <div v-if="!visibleCategories.length" class="cp-empty cp-diagnostic">
      <p>当前登录账号：{{ user?.email || '未登录' }}</p>
      <p>管理员邮箱：{{ ADMIN_EMAIL }}</p>
      <p>是否匹配管理员邮箱：{{ isAdminEmail ? '是' : '否' }}</p>
      <p>isOwner：{{ isOwner ? '是' : '否' }}</p>
      <p>权限加载完成：{{ permissionsReady ? '是' : '否' }}</p>
      <p v-if="!user"><button class="cp-retry-btn" @click="showLogin">登录</button></p>
    </div>

    <!-- 游戏二级 Tab：扫雷 / 2048 / 方块世界 / 平台冒险 / 推箱子 / 连线消除 / 六角消除 -->
    <div v-if="category === 'game'" class="cp-games">
      <GamesPanel />
    </div>

    <!-- 奥数二级 Tab：高斯 / 初联 / 蘑菇 / 学而思MC-club / 乐读集训队 / 奥精 / 质数 / 乘法口诀 / 平方数表 / 进位制 / π计算 -->
    <div v-else-if="category === 'math'">
      <div class="cp-subtabs">
        <div
          v-for="t in visibleMathTabs"
          :key="t.key"
          class="cp-subtab"
          :class="{ active: mathTab === t.key }"
          @click="mathTab = t.key"
        >{{ t.label }}</div>
      </div>
      <p v-if="instDesc" class="cp-inst-desc">{{ instDesc }}</p>
      <!-- 小学奥数类机构（高斯 / 蘑菇 / 学而思MC-club / 乐读集训队）各自独立知识点体系，按三/四/五/六年级纵向铺开 -->
      <div v-if="isPrimary">
        <div class="cp-subtabs cp-subtabs--inner">
          <div
            v-for="g in gradeTabs"
            :key="g.key"
            class="cp-subtab"
            :class="{ active: gradeTab === g.key }"
            @click="gradeTab = g.key"
          >{{ g.label }}</div>
        </div>
        <Grade5Panel :grade="gradeTab" :inst="mathTab" />
      </div>
      <!-- 进位制：任意进制数值转换 + 多进制混合算式计算器 -->
      <div v-else-if="mathTab === 'base'">
        <h2 class="cp-tool-title">进位制转换</h2>
        <BaseConverterTool />
        <div class="cp-subblock">
          <h3 class="cp-subblock-title">进位制计算器（算式求值）</h3>
          <BaseCalculatorTool />
        </div>
      </div>
      <!-- 质数：判定方法 + 试除过程计算器 + 质数表 + 年代指数表 + 陷阱数 -->
      <PrimePanel v-else-if="mathTab === 'prime'" />
      <MultiplicationPanel v-else-if="mathTab === 'mul'" />
      <SquareTable v-else-if="mathTab === 'square'" />
      <!-- π计算：1–100 × π 速查表 -->
      <PiTable v-else-if="mathTab === 'pi'" />
      <!-- 初联：初中联赛方法论体系 -->
      <JuniorPanel v-else />
    </div>

    <!-- 语文：下辖两个三级 Tab —— 古诗文333篇 / 古诗文大赛 -->
    <div v-else-if="category === 'yuwen'">
      <div class="cp-subtabs">
        <div
          v-for="t in visibleYuwenTabs"
          :key="t.key"
          class="cp-subtab"
          :class="{ active: yuwenTab === t.key }"
          @click="yuwenTab = t.key"
        >{{ t.label }}</div>
      </div>
      <YuwenPanel v-if="yuwenTab === 'gw333'" />
      <YuwenGushiwenPanel v-else />
    </div>

    <!-- 看板二级 Tab：传媒研究看板（8 张 sheet，判断集中在 Sheet 7） -->
    <div v-else-if="category === 'dashboard'">
      <MediaDashboardPanel />
    </div>

    <!-- 影视二级 Tab：影视观看榜（9+1电视剧评分框架） -->
    <div v-else-if="category === 'film'">
      <RankBoard
        title="影视观看榜"
        intro="精选影视作品，按「9+1 电视剧评分框架」评分：好老板 · 好故事 · 好团队 · 好演员 · 好制作 · 好宣发 · 好风口 · 好票房 · 好口碑，外加「好创新」。点击任意条目可展开十项明细。"
        :items="FILM_RANK"
        :dims="FILM_DIMS"
        cat-label="体裁"
        framework-name="9+1 电视剧评分框架"
        framework-note="九个基础维度各 1-10 分、合计 90 分；「好创新」为加分项，最高 +10 分，总分上限 100 分。"
      />
    </div>

    <!-- 评分二级 Tab：电影评分库（TMDB 单源，Top1万，每周同步，点片名跳 TMDB 原页） -->
    <div v-else-if="category === 'rating'">
      <MovieRatingPanel />
    </div>

    <!-- 美食二级 Tab：下辖两个三级 Tab —— 大厨榜-上海 / 必吃榜-上海（2017-2025） -->
    <div v-else-if="category === 'food'">
      <div class="cp-subtabs">
        <div
          v-for="t in visibleFoodTabs"
          :key="t.key"
          class="cp-subtab"
          :class="{ active: foodTab === t.key }"
          @click="foodTab = t.key"
        >{{ t.label }}<span class="cp-subtab-count">（{{ t.count }}）</span></div>
      </div>

      <!-- 三级 Tab ①：中国大厨榜 · 上海（9+1美食评分框架） -->
      <template v-if="foodTab === 'chef'">
        <RankBoard
          title="中国大厨榜 · 上海"
          :intro="`${CHEF_BOARD.length} 家上海餐厅，按「9+1 美食评分框架」评分：好老板 · 好理念 · 好团队 · 好厨师 · 好食材 · 好环境 · 好地段 · 好营收 · 好口碑，外加「好创新」。点击任意条目可展开十项明细。`"
          :items="CHEF_BOARD"
          :dims="CHEF_DIMS"
          cat-label="菜系"
          framework-name="9+1 美食评分框架"
          framework-note="九个基础维度各 1-10 分、合计 90 分；「好创新」为加分项，最高 +10 分，总分上限 100 分。"
        />
        <p class="cp-caveat">
          评分口径：本榜为「编辑综合评分」，由统一评分标准生成，非官方数据、也非实测结果。
          店名与所在区取自公开榜单（大众点评必吃榜 2017-2025 等，仅收录公开可溯源的门店）；
          人均消费无法逐年核实，统一留空显示 <code>--</code>，不做估算；
          菜系仅取来源明确标注者，其余归入「其他」，未作推断。
        </p>
      </template>

      <!-- 三级 Tab ②：大众点评必吃榜 · 上海历年（2017-2025） -->
      <MustEatBoard
        v-else
        title="大众点评必吃榜 · 上海历年"
        intro="收录大众点评「必吃榜」自 2017 年首发以来上海历年上榜餐厅，可按年份浏览，也可按餐厅聚合查看累计上榜次数与年份轨迹。数据为公开信息整理，逐年来源与覆盖度见页面底部说明。"
        :items="MUST_EAT_SHANGHAI"
        :sources="MUST_EAT_SOURCES"
      />
    </div>

    <!-- 英文二级 Tab：Unlock / Reading Explorer / 乐读 / 新概念 四套课程体系 -->
    <div v-else-if="category === 'eng'">
      <div class="cp-subtabs">
        <div
          v-for="t in visibleEngTabs"
          :key="t.key"
          class="cp-subtab"
          :class="{ active: engTab === t.key }"
          @click="engTab = t.key"
        >{{ t.label }}</div>
      </div>
      <ToeflJuniorPanel v-if="engTab === 'toefl'" />
      <EngPanel v-else :inst="engTab" />
    </div>

    <!-- 信奥二级 Tab：下辖 ASCII码表 三级 Tab -->
    <div v-else-if="category === 'xinao'">
      <div class="cp-subtabs">
        <div
          v-for="t in visibleXinaoTabs"
          :key="t.key"
          class="cp-subtab"
          :class="{ active: xinaoTab === t.key }"
          @click="xinaoTab = t.key"
        >{{ t.label }}</div>
      </div>
      <AsciiTable v-if="xinaoTab === 'ascii'" />
    </div>

    <!-- 工具二级 Tab：个人工具 / 大模型（原进位制转换已迁移至「奥数 · 进位制」） -->
    <div v-else-if="category === 'tool'" class="cp-tool">
      <div class="cp-subtabs">
        <div
          v-for="t in visibleToolTabs"
          :key="t.key"
          class="cp-subtab"
          :class="{ active: toolTab === t.key }"
          @click="toolTab = t.key"
        >{{ t.label }}</div>
      </div>
      <div v-if="toolTab === 'llm'" class="cp-subblock">
        <h3 class="cp-subblock-title">大模型问答</h3>
        <LlmChatTool />
      </div>
      <div v-else class="cp-subblock">
        <h3 class="cp-subblock-title">个人工具</h3>
        <MediaTools />
      </div>
    </div>

    <!-- 博客：文章列表 -->
    <template v-else>
    <div class="cp-viewswitch">
      <button :class="{ active: view === 'published' }" @click="setView('published')">已发布</button>
      <button v-if="canManageContent" :class="{ active: view === 'mine' }" @click="setView('mine')">我的全部（含草稿）</button>
      <router-link v-if="canManageContent" :to="isBlogMode ? '/blog/editor' : '/content/editor'" class="cp-view-tab">写文章</router-link>
    </div>

    <div class="cp-searchbar">
      <input
        v-model="articleSearch"
        type="search"
        class="cp-search-input"
        placeholder="搜索文章标题、摘要、标签或推送公众号…"
        aria-label="搜索文章"
      />
      <button v-if="articleSearch" type="button" class="cp-search-clear" @click="articleSearch = ''">清空</button>
      <span v-if="articleSearch.trim()" class="cp-search-count">找到 {{ filteredArticles.length }} / {{ articles.length }} 篇</span>
    </div>

    <div v-if="loading && !articles.length" class="cp-loading">
      <div>加载中…</div>
      <div v-if="slowHint" class="cp-loading-hint">网络较慢，正在重试中…</div>
    </div>
    <div v-else-if="loadError" class="cp-error">
      <p class="cp-error-msg">{{ loadError }}</p>
      <button class="cp-retry-btn" @click="load">重新加载</button>
    </div>
    <div v-else-if="articles.length === 0" class="cp-empty">
      {{ isOwner && view === 'mine' ? '还没有文章，点上方「写文章」开始吧。' : '暂无已发布内容。' }}
    </div>
    <div v-else-if="filteredArticles.length === 0" class="cp-empty">
      没有找到包含「{{ articleSearch.trim() }}」的文章。<button class="cp-search-clear" type="button" @click="articleSearch = ''">清空搜索</button>
    </div>

    <ul v-else class="cp-list">
      <li v-for="a in filteredArticles" :key="a.id" class="cp-card">
        <router-link :to="(a.category === 'blog' ? '/blog/' : '/content/') + a.id" class="cp-card-link">
          <div v-if="a.cover_image" class="cp-cover" :style="{ backgroundImage: 'url(' + a.cover_image + ')' }"></div>
          <div class="cp-card-body">
            <div class="cp-card-top">
              <span class="cp-cat-badge">{{ catLabel(a.category) }}</span>
              <span v-if="a.scheduled_at && new Date(a.scheduled_at).getTime() > Date.now()" class="cp-badge cp-badge--sched">定时 · {{ formatDateTime(a.scheduled_at) }}</span>
              <span v-else-if="a.status === 'draft'" class="cp-badge cp-badge--draft">草稿</span>
              <span v-else class="cp-badge cp-badge--pub">已发布</span>
              <h2 class="cp-card-title">{{ a.title }}</h2>
            </div>
            <p v-if="a.summary" class="cp-card-summary">{{ a.summary }}</p>
            <div class="cp-card-meta">
              <span>{{ a.status === 'draft' ? '编辑于 ' : '发布于 ' }}{{ formatDateTime(a.published_at || a.updated_at) }}</span>
              <template v-if="a.wechat_pushed_to">
                <span class="cp-dot">·</span>
                <span class="cp-wx-pushed">已推送到 {{ a.wechat_pushed_to }}</span>
              </template>
              <span class="cp-dot">·</span>
              <span>{{ a.views || 0 }} 浏览</span>
              <span v-if="a.is_pinned" class="cp-pinned">置顶</span>
              <span v-for="t in (a.tags || [])" :key="t" class="cp-tag">{{ t }}</span>
            </div>
          </div>
        </router-link>
        <div v-if="canManageContent" class="cp-card-actions">
          <router-link :to="(a.category === 'blog' ? '/blog/editor/' : '/content/editor/') + a.id" class="cp-link-edit">编辑</router-link>
          <button class="cp-link-pin" @click="onTogglePin(a)">{{ a.is_pinned ? '取消置顶' : '置顶' }}</button>
          <button class="cp-link-del" @click="onDelete(a)">删除</button>
        </div>
      </li>
    </ul>
    </template>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuth, ADMIN_EMAIL } from '../../composables/useAuth'
import GamesPanel from '../../components/games/GamesPanel.vue'
import Grade5Panel from '../../components/math/Grade5Panel.vue'
import EngPanel from '../../components/english/EngPanel.vue'
import ToeflJuniorPanel from '../../components/english/ToeflJuniorPanel.vue'
import JuniorPanel from '../../components/math/JuniorPanel.vue'
import YuwenPanel from '../../components/math/YuwenPanel.vue'
import YuwenGushiwenPanel from '../../components/math/YuwenGushiwenPanel.vue'
import PrimePanel from '../../components/math/PrimePanel.vue'
import MultiplicationPanel from '../../components/math/MultiplicationPanel.vue'
import SquareTable from '../../components/math/SquareTable.vue'
import PiTable from '../../components/math/PiTable.vue'
import MediaTools from '../../components/MediaTools.vue'
import LlmChatTool from '../../components/tools/LlmChatTool.vue'
import BaseConverterTool from '../../components/tools/BaseConverterTool.vue'
import BaseCalculatorTool from '../../components/tools/BaseCalculatorTool.vue'
import RankBoard from '../../components/rank/RankBoard.vue'
import MovieRatingPanel from '../../components/film/MovieRatingPanel.vue'
import MediaDashboardPanel from '../../components/film/MediaDashboardPanel.vue'
import MustEatBoard from '../../components/rank/MustEatBoard.vue'
import AsciiTable from '../../components/xinao/AsciiTable.vue'
import { FILM_RANK, FILM_DIMS } from '../../data/filmRank.js'
import { SH_RESTAURANTS, CHEF_DIMS } from '../../data/shRestaurants.js'
import { SH_RESTAURANTS_EXTRA } from '../../data/shRestaurantsExtra.js'
import { MUST_EAT_SHANGHAI, MUST_EAT_SOURCES } from '../../data/mustEatShanghai.js'
import { listArticles, deleteArticle, setArticlePinned, NETWORK_SLOW_MSG, isNetworkError, toErrorMessage } from '../../api/articles'
import { confirm, toast } from '../../composables/useToast'
import { useFeatureFlags } from '../../composables/useFeatureFlags'

/**
 * 中国大厨榜：原始 100 家（品牌级精选）+ 扩展集（公开榜单可溯源门店，编辑综合评分）。
 * 扩展集与主表已做品牌级去重，不会出现同一品牌两行。
 */
const CHEF_BOARD = [...SH_RESTAURANTS, ...SH_RESTAURANTS_EXTRA]

/**
 * 美食二级 Tab 下的三级 Tab：大厨榜-上海 / 必吃榜-上海（2017-2025）。
 * 家数取实际渲染的条目数，避免写死数字与实际数据脱节。
 */
const foodTab = ref('chef')
const foodTabs = computed(() => [
  { key: 'chef', label: '大厨榜-上海', count: `${CHEF_BOARD.length} 家`, feature: 'food-chef' },
  { key: 'musteat', label: '必吃榜-上海', count: '2017-2025', feature: 'food-musteat' },
])
const { isOwner, user, permissionsReady, showLogin } = useAuth()
const isAdminEmail = computed(() => user.value?.email === ADMIN_EMAIL)
// 按功能开关（含父级 content-food / content）过滤可见的美食三级 tab；管理员始终可见
const visibleFoodTabs = computed(() => (isAdminEmail.value || isOwner.value) ? foodTabs.value : foodTabs.value.filter(t => featureEnabled(t.feature)))

const route = useRoute()
const articles = ref([])
const loading = ref(false)
const loadError = ref('')
const slowHint = ref(false)  // 加载超过 5s 时给出"网络较慢"提示
let slowTimer = null
const view = ref('published')
// 文章列表即时搜索（本地过滤，不额外打库；空格分词按 AND 匹配标题/摘要/标签/推送公众号）
const articleSearch = ref('')
const filteredArticles = computed(() => {
  const parts = articleSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!parts.length) return articles.value
  return articles.value.filter((a) => {
    const hay = [
      a.title, a.summary, a.wechat_pushed_to,
      ...(Array.isArray(a.tags) ? a.tags : []),
    ].filter(Boolean).join(' ').toLowerCase()
    return parts.every((p) => hay.indexOf(p) !== -1)
  })
})

const { featureEnabled } = useFeatureFlags()
// 博客（/blog 路由）为独立一级 Tab；娱乐（/content 路由）不再含博客分类。
const isBlogMode = computed(() => route.meta?.tab === 'blog')
// 二级分类导航：
//  - 博客模式（/blog 路由）：仅「博客」一个分类（独立一级 Tab）
//  - 娱乐模式（/content 路由）：看板 / 9+1 / 片库 / 美食 / 工具 / 游戏 / 奥数 / 语文 / 英文 / 信奥
const category = ref(isBlogMode.value ? 'blog' : 'dashboard')
const categories = computed(() => isBlogMode.value
  ? [{ key: 'blog', label: '文章', feature: 'content-blog' }]
  : [
      { key: 'dashboard', label: '看板', feature: 'content-dashboard' },
      { key: 'film', label: '9+1', feature: 'content-film' },
      { key: 'rating', label: '片库', feature: 'content-rating' },
      { key: 'food', label: '美食', feature: 'content-food' },
      { key: 'tool', label: '工具', feature: 'content-tool' },
      { key: 'game', label: '游戏', feature: 'content-game' },
      { key: 'math', label: '奥数', feature: 'content-math' },
      { key: 'yuwen', label: '语文', feature: 'content-yuwen' },
      { key: 'eng', label: '英文', feature: 'content-eng' },
      { key: 'xinao', label: '信奥', feature: 'content-xinao' },
    ])
// 按功能开关过滤可见的二级分类。
// 娱乐模式：管理员可预览已关闭的分类（便于后台管理）；
// 博客模式：博客开关关闭时即使管理员也不显示（用户明确关闭即全站不可见，路由级也已拦截）。
const visibleCategories = computed(() => {
  const all = categories.value
  if (isBlogMode.value && !featureEnabled('content-blog')) return []
  return (isAdminEmail.value || isOwner.value) ? all : all.filter(c => featureEnabled(c.feature))
})
/** 分类 key → 中文标签（缺省回退「博客」） */
function catLabel(c) {
  const m = categories.value.find((x) => x.key === c)
  return m ? m.label : '文章'
}

// 奥数下辖机构 Tab：高斯 / 初联 / 蘑菇 / 学而思MC-club / 乐读集训队
// 高斯 = 高思导引知识点体系；初联 = 初中联赛方法论体系；
// 蘑菇 / 学而思MC-club / 乐读集训队 为小学奥数培训机构，各自按「自身真实课程体系」
// 独立梳理知识点（不共用、不复用高思导引内容），仅页面结构（年级×三档）一致。
const mathTabs = [
  { key: 'gaosi', label: '高斯', feature: 'math-gaosi' },
  { key: 'junior', label: '初联', feature: 'math-junior' },
  { key: 'mogu', label: '蘑菇', feature: 'math-mogu' },
  { key: 'mc', label: '学而思MC-club', feature: 'math-mc' },
  { key: 'ledu', label: '乐读集训队', feature: 'math-ledu' },
  { key: 'aojing', label: '奥精', feature: 'math-aojing' },
  { key: 'prime', label: '质数', feature: 'math-prime' },
  { key: 'mul', label: '乘法口诀', feature: 'math-mul' },
  { key: 'square', label: '平方数表', feature: 'math-square' },
  { key: 'base', label: '进位制', feature: 'math-base' },
  { key: 'pi', label: 'π计算', feature: 'math-pi' },
]
// 按功能开关（含父级 content-math / content）过滤可见的奥数机构 tab；管理员始终可见
const visibleMathTabs = computed(() => (isAdminEmail.value || isOwner.value) ? mathTabs : mathTabs.filter(t => featureEnabled(t.feature)))
const mathTab = ref('gaosi')

// 英文下辖课程 Tab：Unlock / Reading Explorer / 乐读 / 新概念 / 小托福加油站
const engTabs = [
  { key: 'unlock', label: 'Unlock', feature: 'eng-unlock' },
  { key: 're', label: 'Reading Explorer', feature: 'eng-re' },
  { key: 'ledu', label: '乐读', feature: 'eng-ledu' },
  { key: 'nce', label: '新概念', feature: 'eng-nce' },
  { key: 'toefl', label: '小托福', feature: 'eng-toefl' },
]
// 按功能开关（含父级 content-eng / content）过滤可见的英文课程 tab；管理员始终可见
const visibleEngTabs = computed(() => (isAdminEmail.value || isOwner.value) ? engTabs : engTabs.filter(t => featureEnabled(t.feature)))
const engTab = ref('unlock')

// 信奥下辖 Tab：ASCII码表
const xinaoTabs = [
  { key: 'ascii', label: 'ASCII码表', feature: 'xinao-ascii' },
]
// 按功能开关（含父级 content-xinao / content）过滤可见的信奥三级 tab；管理员始终可见
const visibleXinaoTabs = computed(() => (isAdminEmail.value || isOwner.value) ? xinaoTabs : xinaoTabs.filter(t => featureEnabled(t.feature)))
const xinaoTab = ref('ascii')

// 工具下辖 Tab：个人工具 / 大模型问答（OpenRouter 免费模型，多选并排）
const toolTabs = [
  { key: 'personal', label: '个人工具', feature: 'content-tool' },
  { key: 'llm', label: '大模型', feature: 'tool-llm' },
]
// 按功能开关（含父级 content-tool / content）过滤可见的工具三级 tab；管理员始终可见
const visibleToolTabs = computed(() => (isAdminEmail.value || isOwner.value) ? toolTabs : toolTabs.filter(t => featureEnabled(t.feature)))
const toolTab = ref('personal')

// 语文下辖 Tab：古诗文333篇（小学/初中/高中 必背）/ 古诗文大赛（四年级·含答案 170 题）
const yuwenTabs = [
  { key: 'gw333', label: '古诗文333篇', feature: 'content-yuwen' },
  { key: 'dasai', label: '古诗文大赛', feature: 'yuwen-gushiwen' },
]
// 按功能开关（含父级 content-yuwen / content）过滤可见的语文三级 tab；管理员始终可见
const visibleYuwenTabs = computed(() => (isAdminEmail.value || isOwner.value) ? yuwenTabs : yuwenTabs.filter(t => featureEnabled(t.feature)))
const yuwenTab = ref('gw333')

// 子功能关闭后，若当前选中项不再可见，回退到第一个可见项（避免停留在被关掉的 tab）。
// ⚠️ 必须放在所有 visible* computed 之后：watch() 立即用 isRef 读取 source 变量，
// 若写在 const 声明之前会触发 TDZ ReferenceError，导致整个组件 setup 崩溃、页面只显示外壳。
// 子功能关闭后，若当前选中项不再可见，回退到第一个可见项；immediate 确保初始化时即生效
// （修复：此前仅在变化时触发，导致「默认选中博客 + 博客被关闭」时首屏仍加载博客文章）。
watch(visibleCategories, (list) => {
  if (list.length && !list.some(c => c.key === category.value)) category.value = list[0].key
}, { immediate: true })
watch(visibleMathTabs, (list) => {
  if (list.length && !list.some(t => t.key === mathTab.value)) mathTab.value = list[0].key
})
watch(visibleFoodTabs, (list) => {
  if (list.length && !list.some(t => t.key === foodTab.value)) foodTab.value = list[0].key
})
watch(visibleEngTabs, (list) => {
  if (list.length && !list.some(t => t.key === engTab.value)) engTab.value = list[0].key
})
watch(visibleXinaoTabs, (list) => {
  if (list.length && !list.some(t => t.key === xinaoTab.value)) xinaoTab.value = list[0].key
})
watch(visibleYuwenTabs, (list) => {
  if (list.length && !list.some(t => t.key === yuwenTab.value)) yuwenTab.value = list[0].key
})
watch(visibleToolTabs, (list) => {
  if (list.length && !list.some(t => t.key === toolTab.value)) toolTab.value = list[0].key
})

// 各机构课程框架说明（依据公开资料整理，仅作背景介绍，不含评级/推荐）
const instMeta = {
  gaosi: '《高思学校竞赛数学导引》体系：按计算 / 应用题 / 几何 / 数论 / 计数 / 组合六大模块组织，各年级 24 讲，每讲含兴趣篇 / 拓展篇 / 超越篇三档。',
  junior: '初中联赛（初联）：乔一鹏《初中数学方法80讲》方法论体系 + 小蓝书初中卷，按板块与知识点递进。',
  mogu: '蘑菇培优：以卓越班五阶思维 + 小升初六大专题为框架，按自身真实课程体系独立组织各年级知识点与例题（不复用高思导引内容）。',
  mc: '学而思 MC-club（Mathink Club）：以 AMC/UKMT/SASMO 国际竞赛导向的四季螺旋体系，按自身真实大纲独立组织各年级知识点与例题。',
  ledu: '乐读集训队：原学而思培优线上化教研体系（校优 / A+ / S 三档），按自身模块化专题独立组织各年级知识点与例题。',
  aojing: '《新编奥数精讲与测试》（熊斌、冯志刚 主编，上海科技教育出版社）：按出版社公开目录整理，四年级 20 讲、五年级 20 讲、六年级 22 讲（该套书无三年级分册），每讲沿用原书「知识要点 / 典例精讲 / 水平测试 A·B·C 卷」三栏目。',
  prime: '质数：奥数数论的第一道关口。含试除到 √n 的快速判定方法、可展示全过程的质数验证计算器、0–1000 质数表、1900–2999 年代指数质数表，以及考试常见陷阱数清单。',
  mul: '乘法口诀表：先列 8 条常用乘法巧算技巧（乘 11、尾 5 平方、头同尾合十、尾同头合十、接近整十整百、十几乘十几、乘 5/25/125、平方差），再给出 1×1 到 99×99 的完整乘法表，支持按被乘数定位行、查任意乘积并高亮所在格。',
  square: '平方数速查表：列出 1 到 100 每个整数的平方（按 25 个一组分成四段），支持由数查平方与由平方反查原数、命中高亮定位；另附 100 以内的完全平方数清单和末位为 5、相邻递推、接近整百、平方差四条速算方法。',
  base: '进位制：任意进制（2/8/10/16 等）之间的数值转换工具，并支持多进制混合算式求值的进位制计算器（如 0x1A + 0b101）。',
  pi: 'π计算：1 到 100 每个整数乘以 3.14 的积速查表，统一保留 2 位小数、支持输入整数定位高亮，另附常用倍数与速算方法。',
}
const instDesc = computed(() => instMeta[mathTab.value] || '')

// 小学奥数类机构（高斯 / 蘑菇 / 学而思MC-club / 乐读集训队 / 奥精）各自独立知识点体系，按年级纵向铺开
const primaryInsts = ['gaosi', 'mogu', 'mc', 'ledu', 'aojing']
const isPrimary = computed(() => primaryInsts.includes(mathTab.value))

// 各机构实际出版的分册不同：奥精只有四 / 五 / 六年级，没有三年级
const INST_GRADES = {
  gaosi: ['g3', 'g4', 'g5', 'g6'],
  mogu: ['g3', 'g4', 'g5', 'g6'],
  mc: ['g3', 'g4', 'g5', 'g6'],
  ledu: ['g3', 'g4', 'g5', 'g6'],
  aojing: ['g4', 'g5', 'g6'],
}
const ALL_GRADES = [
  { key: 'g3', label: '三年级' },
  { key: 'g4', label: '四年级' },
  { key: 'g5', label: '五年级' },
  { key: 'g6', label: '六年级' },
]
const gradeTabs = computed(() =>
  ALL_GRADES.filter((g) => (INST_GRADES[mathTab.value] || ALL_GRADES.map((x) => x.key)).includes(g.key)),
)
const gradeTab = ref('g5')

// 切换机构时，若当前年级在该机构没有分册（如从高斯切到奥精且停在三年级），自动落到它有分册的年级
watch(mathTab, (inst) => {
  const avail = INST_GRADES[inst] || []
  if (avail.length && !avail.includes(gradeTab.value)) gradeTab.value = avail[0]
})
/** 切换分类并重新加载列表 */
function setCategory(c) {
  if (category.value === c) return
  category.value = c
  articleSearch.value = ''
  load()
}

// 可管理内容：仅管理员可写/编辑/删除
const canManageContent = computed(() => isAdminEmail.value || isOwner.value)

async function load() {
  // 奥数 / 语文 / 游戏 / 工具 / 英文 / 信奥 Tab 不需要拉取文章列表
  if (category.value === 'math' || category.value === 'yuwen'
      || category.value === 'game' || category.value === 'tool'
      || category.value === 'eng' || category.value === 'xinao') {
    articles.value = []
    loadError.value = ''
    loading.value = false
    return
  }
  loading.value = true
  loadError.value = ''
  slowHint.value = false
  // 5s 后仍未结束 → 提示"网络较慢"，避免用户以为页面卡死
  clearTimeout(slowTimer)
  slowTimer = setTimeout(() => {
    if (loading.value) slowHint.value = true
  }, 5000)
  // 分类过滤：当前选中分类（博客/影视/美食/游戏）
  const cat = category.value
  // 后台静默刷新回调：新文章发布后无需手动刷新页面（仅当用户仍停留在同一分类/视图时应用）
  const onRefresh = (fresh) => {
    if (category.value === cat) articles.value = fresh
  }
  try {
    if (canManageContent.value && view.value === 'mine') {
      const email = user.value?.email
      // 「我的全部」仅显示草稿/定时文章，已发布的不在此显示
      articles.value = await listArticles({ status: 'draft', authorEmail: email, limit: 200, category: cat, onRefresh })
    } else {
      articles.value = await listArticles({ status: 'published', limit: 200, category: cat, onRefresh })
    }
  } catch (e) {
    const msg = toErrorMessage(e)
    // 瞬时网络故障（504/超时/断网等）→ 统一提示
    if (msg === NETWORK_SLOW_MSG || isNetworkError(e)) {
      loadError.value = '网络速度慢，请稍后再试。'
    } else if (msg.indexOf('未登录') !== -1) {
      loadError.value = '登录已过期，请刷新页面重新登录。'
    } else {
      loadError.value = '加载失败：' + msg
    }
  } finally {
    loading.value = false
    slowHint.value = false
    clearTimeout(slowTimer)
  }
}

onBeforeUnmount(() => clearTimeout(slowTimer))

function setView(v) {
  view.value = v
  articleSearch.value = ''
  load()
}

async function onDelete(a) {
  const ok = await confirm('删除文章', `确定删除《${a.title}》吗？此操作不可恢复。`)
  if (!ok) return
  try {
    await deleteArticle(a.id)
    toast('已删除', 'success')
    await load()
  } catch (e) {
    toast('删除失败：' + toErrorMessage(e), 'error')
  }
}

async function onTogglePin(a) {
  const target = !a.is_pinned
  try {
    await setArticlePinned(a.id, target)
    // 本地立即生效：更新标记并重排，避免等待缓存刷新
    const list = articles.value.map((x) =>
      x.id === a.id ? { ...x, is_pinned: target } : x
    )
    list.sort(
      (x, y) =>
        (y.is_pinned ? 1 : 0) - (x.is_pinned ? 1 : 0) ||
        new Date(y.published_at || 0) - new Date(x.published_at || 0) ||
        new Date(y.updated_at || 0) - new Date(x.updated_at || 0)
    )
    articles.value = list
    toast(target ? '已置顶' : '已取消置顶', 'success')
  } catch (e) {
    toast('操作失败：' + toErrorMessage(e), 'error')
  }
}

function formatDateTime(s) {
  if (!s) return ''
  const d = new Date(s)
  if (isNaN(d.getTime())) return ''
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

onMounted(load)
// 从编辑页返回列表、或在 娱乐(/content) 与 博客(/blog) 之间切换（同组件复用）时重新加载。
// 仅在跨模式切换时重置默认分类，避免从编辑器返回娱乐页时丢失已选分类。
let _lastMode = null
watch(() => route.fullPath, () => {
  if (route.path === '/content' || route.path === '/blog') {
    const blog = isBlogMode.value
    if (blog !== _lastMode) {
      category.value = blog ? 'blog' : 'film'
      _lastMode = blog
    }
    load()
  }
})
</script>

<style scoped>
.content-page {
  max-width: var(--pc-max-width);
  margin: 0 auto;
  padding: var(--space-md);
}
/* Tab 栏：窗口窄时自动折成多行（不横向滑动，避免点不到后面的选项）。
   底线由每个 tab 自带，折行后每行都有一条分隔线。 */
.cp-tabs {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  row-gap: 2px;
  margin-bottom: var(--space-md);
}
.cp-tab-list { display: flex; flex-wrap: wrap; row-gap: 2px; }
.cp-games { margin-top: var(--space-sm); }
.cp-tool { margin-top: var(--space-sm); }
.cp-tool-title {
  font-size: 24px;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 18px;
}
.cp-subblock { margin-top: 28px; border-top: 1px solid var(--border); padding-top: 18px; }
.cp-subblock-title { font-size: 18px; font-weight: 700; color: var(--text-primary); margin: 0 0 12px; }
/* 三级 Tab：比二级 Tab 更轻（字号小一档、下划线更细），窄屏自动折行 */
.cp-subtabs {
  display: flex;
  flex-wrap: wrap;
  row-gap: 2px;
  margin-bottom: var(--space-md);
}
.cp-subtab {
  flex: none;
  white-space: nowrap;
  padding: 8px 14px;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-secondary);
  cursor: pointer;
  border-bottom: 3px solid var(--border);
  transition: color 0.15s, border-color 0.15s;
}
.cp-subtab:hover { color: var(--text-primary); }
.cp-subtab.disabled {
  color: #b1b4b6;
  cursor: not-allowed;
}
.cp-subtab.disabled:hover { color: #b1b4b6; }
.cp-subtabs--inner {
  margin-top: 10px;
}
.cp-inst-desc {
  margin: 0 0 14px;
  padding: 10px 12px;
  border-left: 4px solid var(--brand);
  background: var(--bg-body);
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.cp-placeholder {
  padding: 28px 12px;
  text-align: center;
  font-size: 14px;
  color: var(--text-secondary);
  background: #f3f2f1;
  border: 1px solid #b1b4b6;
  border-top: none;
}
.cp-subtab.active {
  color: #1d70b8;
  border-bottom-color: #1d70b8;
}
.cp-subtab-count {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-muted);
}
.cp-subtab.active .cp-subtab-count { color: #1d70b8; }
.cp-caveat {
  margin: 14px 0 0;
  padding: 12px 14px;
  border-left: 4px solid var(--brand);
  background: var(--bg-body);
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.cp-caveat code { background: none; padding: 0 2px; font-size: 13px; }
.cp-placeholder {
  padding: 40px 0;
  text-align: center;
  color: var(--text-secondary);
  font-size: 15px;
}
.cp-tab {
  padding: 8px 18px;
  font-size: 19px;
  font-weight: 700;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  border-bottom: 4px solid var(--border);
  transition: all 0.15s;
}
.cp-tab:hover { color: var(--text-primary); }
.cp-tab.active {
  color: #1d70b8;
  border-bottom-color: #1d70b8;
}
.cp-cat-badge {
  background: #1d70b8;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  padding: 1px 8px;
  white-space: nowrap;
}
.cp-viewswitch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0;
  row-gap: 2px;
  margin-bottom: var(--space-md);
}
.cp-viewswitch button {
  background: transparent;
  border: none;
  padding: 10px 16px;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  border-bottom: 4px solid var(--border);
}
.cp-viewswitch button.active {
  color: #1d70b8;
  border-bottom-color: #1d70b8;
}
/* 「写文章」子 tab：与「已发布 / 我的全部」同款样式，点击进入编辑页 */
.cp-viewswitch .cp-view-tab {
  background: transparent;
  border: none;
  padding: 10px 16px;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  border-bottom: 4px solid var(--border);
  text-decoration: none;
}
.cp-viewswitch .cp-view-tab:hover { color: var(--text-primary); }
.cp-viewswitch .cp-view-tab.router-link-active {
  color: #1d70b8;
  border-bottom-color: #1d70b8;
}
/* 文章列表即时搜索框（gov.uk 风格：直角、无阴影） */
.cp-searchbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin: -4px 0 var(--space-md);
}
.cp-search-input {
  flex: 1 1 280px;
  min-width: 0;
  max-width: 480px;
  padding: 9px 12px;
  border: 2px solid var(--border);
  border-radius: 0;
  background: #fff;
  color: var(--text-primary);
  font-size: 15px;
  line-height: 1.4;
  font-family: inherit;
}
.cp-search-input:focus {
  outline: 3px solid #ffdd00;
  outline-offset: 0;
  border-color: #1d70b8;
}
.cp-search-clear {
  background: transparent;
  border: 2px solid #1d70b8;
  border-radius: 0;
  padding: 7px 12px;
  color: #1d70b8;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  font-family: inherit;
}
.cp-search-count {
  font-size: 13px;
  color: var(--text-muted);
}
.cp-loading, .cp-empty {
  padding: 40px 0;
  text-align: center;
  color: var(--text-secondary);
  font-size: 15px;
}
.cp-loading-hint {
  margin-top: 12px;
  font-size: 13px;
  color: var(--text-secondary);
  opacity: 0.7;
}
.cp-error {
  padding: 40px 20px;
  text-align: center;
}
.cp-error-msg {
  color: #d4351c;
  font-size: 15px;
  margin: 0 0 16px;
  line-height: 1.6;
}
.cp-retry-btn {
  background: #1d70b8;
  color: #fff;
  border: none;
  font-size: 15px;
  font-weight: 700;
  padding: 10px 24px;
  cursor: pointer;
}
.cp-retry-btn:hover { background: #003078; }
.cp-list { list-style: none; margin: 0; padding: 0; }
.cp-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-left: 6px solid #1d70b8;
  margin-bottom: var(--space-md);
}
.cp-card-link {
  display: flex;
  text-decoration: none;
  color: inherit;
  padding: var(--space-md);
  gap: var(--space-md);
}
.cp-cover {
  flex: none;
  width: 96px;
  height: 72px;
  background-size: cover;
  background-position: center;
  background-color: #f3f2f1;
}
.cp-card-body { flex: 1; min-width: 0; }
.cp-card-top { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap; }
.cp-card-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
}
.cp-card-summary {
  font-size: 14px;
  color: var(--text-secondary);
  margin: 0 0 8px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.cp-card-meta {
  font-size: 13px;
  color: var(--text-muted);
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.cp-dot { color: var(--text-muted); }
.cp-wx-pushed { color: var(--brand, #1d70b8); font-weight: 600; }
.cp-tag {
  background: #f3f2f1;
  color: var(--text-secondary);
  padding: 1px 8px;
  font-size: 12px;
}
.cp-pinned {
  background: #1d70b8;
  color: #fff;
  padding: 1px 8px;
  font-size: 12px;
  font-weight: 700;
}
.cp-link-pin {
  background: transparent;
  border: none;
  color: #1d70b8;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
}
.cp-link-pin:hover { text-decoration: underline; }
.cp-badge {
  font-size: 12px;
  font-weight: 700;
  padding: 1px 8px;
}
.cp-badge--draft { background: #fff; color: #b1b4b6; border: 1px solid #b1b4b6; }
.cp-badge--pub { background: #1d70b8; color: #fff; }
.cp-badge--sched { background: #ffdd00; color: #0b0c0c; border: 1px solid #ffdd00; }
.cp-card-actions {
  display: flex;
  gap: var(--space-md);
  padding: 0 var(--space-md) var(--space-md);
}
.cp-link-edit {
  color: #1d70b8;
  font-size: 14px;
  font-weight: 700;
  text-decoration: underline;
}
.cp-link-del {
  background: none;
  border: none;
  color: #d4351c;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
}

/* 窄屏：Tab 栏字号与内边距收窄，让折行更少、每行容纳更多选项 */
@media (max-width: 768px) {
  .cp-tab { padding: 8px 12px; font-size: 17px; }
  .cp-subtab { padding: 8px 10px; font-size: 14px; }
}
</style>
