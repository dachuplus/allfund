<template>
  <div class="dp-layout" v-if="article">
    <!-- 左侧文章列表 -->
    <aside class="dp-sidebar">
      <h3 class="dp-sidebar-title">文章列表</h3>
      <ul v-if="articleList.length" class="dp-sidebar-list">
        <li v-for="a in articleList" :key="a.id"
            :class="['dp-sidebar-item', { active: Number(a.id) === Number(currentId) }]">
          <a href="#" class="dp-sidebar-link" @click.prevent="switchArticle(a)">
            <span class="dp-sidebar-title-text">{{ a.title }}</span>
            <span class="dp-sidebar-date">{{ formatDateTime(a.published_at || a.updated_at) }}</span>
          </a>
        </li>
      </ul>
      <div v-else class="dp-sidebar-empty">暂无文章</div>
    </aside>

    <!-- 右侧正文 -->
    <main class="dp-main">
      <article class="dp-article">
        <h1 class="dp-title">{{ article.title }}</h1>
        <div class="dp-meta">
          <span>个人观点</span>
          <span class="dp-cat">{{ catLabel(article.category) }}</span>
          <span v-if="article.published_at">· {{ formatDateTime(article.published_at) }}</span>
          <span>· {{ article.views || 0 }} 浏览</span>
          <span v-if="isOwner" class="dp-edit-wrap">· <button class="dp-edit" @click="router.push((article.category === 'blog' ? '/blog/editor/' : '/content/editor/') + article.id)">编辑</button></span>
        </div>
        <div v-if="article.cover_image" class="dp-cover">
          <img :src="article.cover_image" :alt="article.title" />
        </div>
        <div class="dp-content" v-html="renderedContent"></div>
        <div v-if="article.tags && article.tags.length" class="dp-tags">
          <span v-for="t in article.tags" :key="t" class="dp-tag">{{ t }}</span>
        </div>
      </article>
    </main>
  </div>
  <div v-else-if="loading" class="dp-loading">加载中…</div>
  <div v-else-if="blocked" class="dp-empty">该观点内容已关闭，暂不可访问。</div>
  <div v-else class="dp-empty">文章不存在或尚未发布。</div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getArticle, incrementViews, listArticles, NETWORK_SLOW_MSG, isNetworkError } from '../../api/articles'
import { renderMarkdown } from '../../utils/markdown'
import { toast } from '../../composables/useToast.js'
import { useAuth } from '../../composables/useAuth'
import { useFeatureFlags } from '../../composables/useFeatureFlags'

const route = useRoute()
const router = useRouter()
const { isOwner } = useAuth()
const article = ref(null)
const loading = ref(false)
const articleList = ref([])
const { featureEnabled } = useFeatureFlags()
const blocked = ref(false)  // 博客关闭时禁止访问博客文章

// 当前显示的文章 ID（用于侧边栏高亮）
const currentId = computed(() => article.value?.id)

const renderedContent = computed(() => renderMarkdown(article.value?.content || ''))

/** 分类 key → 中文标签（缺省回退「博客」） */
function catLabel(c) {
  const map = { blog: '观点', film: '影视', food: '美食', game: '游戏' }
  return map[c] || '观点'
}

/** 加载单篇文章（正文与附属请求解耦，附属失败绝不清空已渲染正文） */
async function loadArticle(id) {
  loading.value = true
  // 1. 正文主体：只负责取文章，失败时不影响「页面上已经显示着的」正文
  let a
  try {
    a = await getArticle(id)
  } catch (e) {
    // 关键：仅当当前没有任何正文可显示时才置空。
    // 此前这里无条件 article.value = null —— 后台重取/切卷时任一网络抖动
    // 都会把已经正常显示的文章抹掉，并误报「文章不存在或尚未发布」。
    if (!article.value) article.value = null
    // 瞬时网络故障（504/超时/断网）→ 统一友好提示，正文保留
    if (isNetworkError(e)) toast(NETWORK_SLOW_MSG, 'error')
    loading.value = false
    return
  }
  // 博客分类：功能关闭时禁止访问（与路由 / 列表层一致）
  if (a && a.category === 'blog' && !featureEnabled('content-blog')) {
    article.value = null
    blocked.value = true
    loading.value = false
    return
  }
  article.value = a || null
  // 2. 附属请求与正文解耦：阅读量自增完全非阻塞，失败不影响渲染。
  // 作者信息此前在此 await，但模板从未使用 author，且该请求走跨境代理链路，
  // 一旦超时会走上面的 catch 清空正文 → 表现为「看一分钟文章自动消失」，故移除。
  if (a && a.status === 'published') incrementViews(id).catch(() => {})
  loading.value = false
}

/** 切换文章（右侧就地切换 + 更新 URL） */
async function switchArticle(a) {
  if (Number(a.id) === currentId.value) return
  // 用 replace 更新 URL（不触发组件重建），用户可分享/刷新回到当前文章
  // 博客分类走 /blog/:id，其余走 /content/:id，保证顶部导航高亮正确
  const prefix = a.category === 'blog' ? '/blog/' : '/content/'
  router.replace(prefix + a.id)
  await loadArticle(a.id)
}

async function load() {
  const id = route.params.id
  // 并行加载侧边栏列表（只加载一次）；后台刷新有新文章时实时更新侧栏
  if (!articleList.value.length) {
    const list = await listArticles({
      status: 'published',
      limit: 200,
      onRefresh: (fresh) => { articleList.value = fresh },
    }).catch(() => [])
    // 博客关闭时不展示博客文章入口
    articleList.value = list.filter(a => a.category !== 'blog' || featureEnabled('content-blog'))
  }
  blocked.value = false
  await loadArticle(id)
}

function formatDateTime(s) {
  if (!s) return ''
  const d = new Date(s)
  if (isNaN(d.getTime())) return ''
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

onMounted(load)
// 监听路由变化（浏览器前进/后退 / 直接输入 URL）：只切换右侧文章，不重建组件
watch(() => route.params.id, (newId) => {
  if (newId && Number(newId) !== currentId.value) {
    loadArticle(newId)
  }
})
</script>

<style scoped>
/* 三列 Grid：左空间 | 文章主体(680px居中) | 右空间 */
.dp-layout {
  max-width: var(--pc-max-width);
  margin: 0 auto;
  padding: var(--space-md);
  display: grid;
  grid-template-columns: 1fr 680px 1fr;
  align-items: start;
  gap: var(--space-lg);
}

/* 左侧边栏 - 在左侧空间内居中 */
.dp-sidebar {
  width: 220px;
  grid-column: 1;
  justify-self: center;
  position: sticky;
  top: var(--space-md);
}
.dp-sidebar-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 var(--space-sm);
  padding-bottom: var(--space-xs);
  border-bottom: 2px solid #1d70b8;
}
.dp-sidebar-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.dp-sidebar-item {
  border-left: 3px solid transparent;
  transition: border-color 0.15s, background 0.15s;
}
.dp-sidebar-item.active {
  border-left-color: #1d70b8;
  background: #f3f2f1;
}
.dp-sidebar-link {
  display: block;
  padding: 8px 10px;
  text-decoration: none;
  color: inherit;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dp-sidebar-item.active .dp-sidebar-link {
  color: var(--text-primary);
  font-weight: 600;
}
.dp-sidebar-link:hover {
  background: #f9f9f9;
}
.dp-sidebar-title-text {
  font-size: 14px;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: #1d70b8;
}
.dp-sidebar-item.active .dp-sidebar-title-text {
  color: var(--text-primary);
}
.dp-sidebar-date {
  font-size: 12px;
  color: var(--text-muted);
}
.dp-sidebar-empty {
  padding: var(--space-md) 0;
  color: var(--text-secondary);
  font-size: 14px;
}

/* 右侧正文 - 占据中间列，自然居中 */
.dp-main {
  grid-column: 2;
  min-width: 0;
}
.dp-article {
  /* 由 dp-main 控制宽度 */
}
.dp-disclaimer {
  background: #f3f2f1;
  border-left: 4px solid #b1b4b6;
  padding: 10px 12px;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin-bottom: var(--space-md);
}
.dp-disclaimer--footer {
  margin-top: var(--space-lg);
  border-left-color: #d4351c;
}
.dp-title {
  font-size: 26px;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 var(--space-sm);
  line-height: 1.35;
}
.dp-meta {
  font-size: 13px;
  color: var(--text-muted);
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: var(--space-md);
}
.dp-edit-wrap { display: inline-flex; align-items: center; }
.dp-edit {
  background: none;
  border: none;
  padding: 0;
  margin: 0;
  color: #1d70b8;
  font-size: 13px;
  text-decoration: underline;
  cursor: pointer;
}
.dp-edit:hover { color: #003078; }
.dp-cat {
  background: #1d70b8;
  color: #fff;
  padding: 0 8px;
  font-weight: 700;
}
.dp-cover {
  margin-bottom: var(--space-md);
}
.dp-cover img {
  width: 100%;
  display: block;
}
.dp-content {
  font-size: 17px;
  line-height: 1.6;
  text-align: justify;
  text-justify: inter-ideograph;
  color: var(--text-primary);
  word-break: break-word;
}
.dp-content :deep(h1),
.dp-content :deep(h2),
.dp-content :deep(h3),
.dp-content :deep(h4) {
  color: var(--text-primary);
  margin: var(--space-lg) 0 var(--space-sm);
  line-height: 1.4;
}
.dp-content :deep(h1) { font-size: 22px; }
.dp-content :deep(h2) { font-size: 20px; }
.dp-content :deep(h3) { font-size: 18px; }
.dp-content :deep(p) { margin: 0 0 24px; }
.dp-content :deep(ul),
.dp-content :deep(ol) { padding-left: 24px; margin: 0 0 var(--space-md); }
.dp-content :deep(li) { margin-bottom: 6px; }
.dp-content :deep(a) { color: #1d70b8; }
.dp-content :deep(blockquote) {
  border-left: 4px solid #b1b4b6;
  margin: 0 0 var(--space-md);
  padding: 4px 14px;
  color: var(--text-secondary);
  background: #f3f2f1;
}
.dp-content :deep(code) {
  background: #f3f2f1;
  padding: 1px 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 14px;
}
.dp-content :deep(pre) {
  background: #0b0c0c;
  color: #fff;
  padding: 12px 14px;
  overflow-x: auto;
  margin: 0 0 var(--space-md);
  white-space: pre;
}
.dp-content :deep(pre code) {
  background: transparent;
  color: #fff;
  padding: 0;
  white-space: pre;
}
.dp-content :deep(img) {
  max-width: 100%;
  display: block;
  margin: var(--space-md) 0;
}
.dp-content :deep(hr) {
  border: none;
  border-top: 1px solid var(--border);
  margin: var(--space-lg) 0;
}
/* GFM 表格：方角、细边框、表头浅灰底（gov.uk 风格，无圆角/阴影） */
.dp-content :deep(table) { width: 100%; border-collapse: collapse; margin: 0 0 var(--space-md); font-size: 15px; }
.dp-content :deep(th),
.dp-content :deep(td) { border: 1px solid var(--border); padding: 8px 10px; text-align: left; vertical-align: top; }
.dp-content :deep(th) { background: #f3f2f1; font-weight: 700; }
.dp-content :deep(.table-scroll) { width: 100%; overflow-x: auto; margin: 0 0 var(--space-md); }
.dp-content :deep(.table-scroll table) { margin: 0; min-width: 480px; }
.dp-content :deep(.align-left) { text-align: left; }
.dp-content :deep(.align-center) { text-align: center; }
.dp-content :deep(.align-right) { text-align: right; }
.dp-content :deep(.align-justify) { text-align: justify; }
.dp-content :deep(.align-center img) { margin-left: auto; margin-right: auto; }
.dp-content :deep(.align-right img) { margin-left: auto; margin-right: 0; }
.dp-tags { margin-top: var(--space-lg); display: flex; gap: 8px; flex-wrap: wrap; }
.dp-tag {
  background: #f3f2f1;
  color: var(--text-secondary);
  padding: 2px 10px;
  font-size: 13px;
}
.dp-loading, .dp-empty {
  padding: 60px 0;
  text-align: center;
  color: var(--text-secondary);
}

/* 移动端：侧边栏隐藏，正文全宽 */
@media (max-width: 768px) {
  .dp-layout {
    grid-template-columns: 1fr;
    padding: var(--space-md);
    max-width: 100%;
  }
  .dp-sidebar {
    display: none;
  }
  .dp-main {
    grid-column: 1;
    max-width: 100%;
  }
}
</style>
