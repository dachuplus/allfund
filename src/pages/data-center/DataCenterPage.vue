<template>
  <div class="page-placeholder">
    <!-- 页面标题 -->
    <h1 class="page-title">管理</h1>

    <!-- 无访问权限提示（仅授权账户可见） -->
    <div class="no-access" v-if="!isOwner">
      <p class="no-access__title">无访问权限</p>
      <p class="no-access__desc">管理仅对授权账户开放，如需访问请使用授权账户登录。</p>
    </div>

    <template v-else>
    <p class="page-desc">ALLFUND 数据库全部表一览。选择需要下载的数据表，点击下载 Excel 文件。数据每日 21:30（北京时间）自动更新。</p>

    <!-- 管理中心 header + tab 导航 -->
    <div class="mgmt-header">
      <h1 class="mgmt-title">管理</h1>
      <div class="mgmt-tabs">
        <button
          type="button"
          class="mgmt-tab"
          :class="{ 'mgmt-tab--active': activeTab === 'users' }"
          @click="activeTab = 'users'"
        >用户管理</button>
        <button
          type="button"
          class="mgmt-tab"
          :class="{ 'mgmt-tab--active': activeTab === 'download' }"
          @click="activeTab = 'download'"
        >数据下载</button>
        <button
          type="button"
          class="mgmt-tab"
          :class="{ 'mgmt-tab--active': activeTab === 'intro' }"
          @click="activeTab = 'intro'"
        >项目简介</button>
        <button
          type="button"
          class="mgmt-tab"
          :class="{ 'mgmt-tab--active': activeTab === 'scoring' }"
          @click="activeTab = 'scoring'"
        >评分模型</button>
      </div>
    </div>

    <!-- 更新简报 -->
    <div class="card" v-if="etlBriefReady" v-show="activeTab==='download'">
      <div class="card-title">更新简报</div>
      <!-- 多日汇总 -->
      <div class="brief-summary" v-if="etlDaySummaries.length > 0">
        <span class="ok">最近 {{ etlDaySummaries.length }} 天</span>
        <span class="sep">／</span>
        <span class="ok">完成 {{ totalSuccessDays }} 天</span>
        <span class="sep">／</span>
        <span :class="totalMissingDays > 0 ? 'warn' : 'muted'">未运行 {{ totalMissingDays }} 天</span>
        <span v-if="totalFailDays > 0">
          <span class="sep">／</span><span class="fail">失败 {{ totalFailDays }} 天</span>
        </span>
      </div>

      <!-- 按日期分组展示（可展开；用 etlDaySummaries 而非 etlLogs 控制显隐，确保无记录的天也以「未运行」展示） -->
      <table class="data-table etl-day-table" v-if="etlDaySummaries.length > 0">
        <thead>
          <tr>
            <th class="col-etl-date">日期</th>
            <th class="col-etl-step">步骤</th>
            <th class="col-etl-desc">说明</th>
            <th class="col-etl-status">状态</th>
            <th class="col-etl-rows">影响行数</th>
            <th class="col-etl-time">执行时间</th>
            <th class="col-etl-duration">耗时</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="(dayGroup, dateKey) in etlLogByDate" :key="dateKey">
            <!-- 日期行 -->
            <tr class="date-row" @click="toggleDateExpand(dateKey)">
              <td class="col-etl-date" :colspan="dayExpanded[dateKey] ? 1 : 7">
                <span class="date-label">{{ formatDateLabel(dateKey) }}</span>
                <span class="date-summary" :class="getDayStatusClass(dayGroup)">
                  {{ getDaySummary(dayGroup) }}
                </span>
                <span v-if="!dayGroup || dayGroup.length === 0" class="date-missing-hint">· {{ getMissingReasonShort(dateKey) }}</span>
                <span class="date-toggle">{{ dayExpanded[dateKey] ? '收起 ▲' : '展开 ▼' }}</span>
              </td>
            </tr>
            <!-- 展开的步骤行 -->
            <template v-if="dayExpanded[dateKey]">
              <tr v-if="dayGroup.length === 0" class="etl-empty-row">
                <td :colspan="7">
                  <div class="missing-title">未更新成功</div>
                  <div class="missing-reason"><span class="reason-label">未更新成功原因：</span>{{ getMissingReason(dateKey) }}</div>
                </td>
              </tr>
              <tr v-for="(log, i) in dayGroup" :key="dateKey + '-' + i">
                <td class="col-etl-step">
                  <div class="step-name"><code>{{ log.step_name || log.name || log.step || '—' }}</code></div>
                  <div class="step-title">{{ stepView(log).title }}</div>
                  <div class="progress" :class="'pg-' + stepView(log).state">
                    <div class="progress-bar" :style="{ width: stepView(log).pct + '%' }"></div>
                  </div>
                </td>
                <td class="col-etl-desc">
                  <div class="step-desc">{{ stepView(log).desc }}</div>
                  <div class="step-reason" v-if="stepView(log).reason">
                    <span class="reason-label">失败原因：</span>{{ stepView(log).reason }}
                  </div>
                  <div class="step-suggestion" v-if="stepView(log).suggestion">
                    <span class="reason-label">解决建议：</span>{{ stepView(log).suggestion }}
                  </div>
                </td>
                <td class="col-etl-status">
                  <span class="status-badge" :class="badgeClass(log.status)">{{ statusLabel(log.status) }}</span>
                </td>
                <td class="col-etl-rows">{{ formatNum(log.rows_affected ?? log.rows ?? log.count) }}</td>
                <td class="col-etl-time">{{ fmtTime(log.start_time ?? log.created_at) }}</td>
                <td class="col-etl-duration">{{ log.duration_seconds != null ? formatDuration(log.duration_seconds) : '—' }}</td>
              </tr>
            </template>
          </template>
        </tbody>
      </table>
      <p class="section-desc" v-else>暂无运行记录，等待每日 21:30 自动执行。</p>
      <div class="brief-footer" v-if="etlLastRunTime">
        最近一次执行：{{ etlLastRunTime }}
      </div>
    </div>

    <!-- 项目简介 -->
    <div class="card" v-show="activeTab==='intro'">
      <div class="card-title">项目简介 · ALLFUND</div>
      <p class="section-desc">本页面与整个 ALLFUND 项目均托管于 GitHub，可依据本文档从零重新搭建网站。以下为项目全貌，供二次开发与部署参考。</p>
      <div class="intro-grid">
        <div class="intro-row">
          <div class="intro-key">项目功能</div>
          <div class="intro-val">
            基金「靠谱指数」量化评分（V7 算法：收益 50% + 回撤 25% + 夏普 25%）、热门基金行业/概念标签、AI 智能组合（DeepSeek / 百炼大模型选基）、资产 / 风格 / 宏观信号、基金组合回测、每日数据更新简报、全量数据库下载中心。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">技术栈 · 网站</div>
          <div class="intro-val">
            Vue 3 + Vite + Vue Router 4 + supabase-js；gov.uk 设计风格（品牌蓝 <code>#1d70b8</code>，无圆角 / 无阴影）；图表统一以表格呈现（不再依赖 ECharts）。构建产物经 EdgeOne Pages 部署上线。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">前端服务</div>
          <div class="intro-val">
            网站：EdgeOne Pages（海外节点部署）。直连 Supabase REST API 读取数据，无需自建后端应用服务器。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">后端 / 数据服务</div>
          <div class="intro-val">
            Supabase（PostgreSQL + PostgREST + 认证 + 存储 + Edge Functions）。数据 ETL 由 Python 脚本完成，经 GitHub Actions 每日 21:30（北京时间）自动运行：抓取公开网络数据 → 计算评分 → 写入 Supabase。AI 选基接入 DeepSeek 与阿里百炼（豆包 / 智谱）大模型 API。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">数据库</div>
          <div class="intro-val">
            Supabase PostgreSQL。核心表：<code>fund_scores</code>（主表，约 2 万只基金 V7 评分）、<code>fund_tag_funds</code>（标签-基金映射）、<code>fund_tag_perf</code>（板块各周期涨跌 + 资金流）、<code>fund_tags</code>、<code>fund_combined</code>、<code>etl_run_log</code>、<code>user_ai_models</code>、<code>jqr_indicators</code>、<code>macro_history</code>、<code>tougu_products</code>、<code>user_profiles</code> 等。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">基金规模数据源</div>
          <div class="intro-val">
            现库 <code>fund_scale</code> 取天天基金 pingzhongdata 的 <code>Data_assetAllocation</code> 净资产末点（<strong>主体合并口径</strong>，A/C 等份额已合并，本站要的就是这个值）。另已登记东财移动端轻量接口 <code>FundMNBasicInformation</code>（单只约 2KB / 180ms，返回 <code>ENDNAV</code> 净资产、<code>FEGM</code> 份额、<code>FEGMRQ</code> 报告期）。<strong>注意</strong>：其 <code>ENDNAV</code> 是<strong>单份额</strong>口径（010377 A=19.09 亿、010378 C=7.15 亿，相加才等于合并值 26.24 亿），不能直接替换合并规模；若要用它需先取同主体全部份额再求和。详见下方「数据接口文档 · 4b」。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">云服务</div>
          <div class="intro-val">
            Supabase（数据库 / 认证 / 函数）、EdgeOne Pages（静态托管 + 全球 CDN）、GitHub Actions（CI/CD 与定时数据流水线）、DeepSeek / 阿里百炼（AI 大模型）。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">GitHub 保存路径</div>
          <div class="intro-val">
            网站仓库：<code>github.com/dachuplus/allfund</code>。本地与远程仓库保持逐字节一致，推送使用受控脚本（非 git push 直推）。
          </div>
        </div>
        <div class="intro-row">
          <div class="intro-key">本地构建与部署</div>
          <div class="intro-val">
            网站：<code>cd allfund &amp;&amp; npm install &amp;&amp; npm run build</code> → <code>npx edgeone makers deploy dist.zip -n dachu -a overseas -t $EDGEONE_PAGES_API_TOKEN</code>。数据更新：<code>python3 scripts/sync_tag_performance.py</code> 等由 GitHub Actions 自动调度，详见仓库 <code>.github/workflows</code>。
          </div>
        </div>
      </div>

      <hr class="intro-divider" />

      <div class="version-block">
        <div class="version-block-title">当前线上部署 · Live Deployment</div>
        <p class="section-desc">
          以下四项由页面运行时读取线上 <code>/version.json</code> 自动生成，随每次部署刷新，无需手工维护。
          部署版本号即本次 EdgeOne Pages 部署的入口 chunk 哈希；将其与<b>最新一次推送的 commit</b> 一并记录，即可完整追溯线上代码来源。
        </p>
        <div class="intro-grid">
          <div class="intro-row">
            <div class="intro-key">部署版本号</div>
            <div class="intro-val">
              <code>{{ liveVersion.h || '读取中…' }}</code>
              <span v-if="liveVersion.h">（EdgeOne Pages 本次部署产物标识，变化即代表线上已换新构建）</span>
            </div>
          </div>
          <div class="intro-row">
            <div class="intro-key">构建时间</div>
            <div class="intro-val">
              {{ liveVersion.buildTime || '--' }}
              <span v-if="liveVersion.buildTime">（北京时间，来自 <code>version.json</code> 的 <code>t</code> 时间戳）</span>
            </div>
          </div>
          <div class="intro-row">
            <div class="intro-key">package.json 版本</div>
            <div class="intro-val"><code>{{ liveVersion.bv || '--' }}</code></div>
          </div>
          <div class="intro-row">
            <div class="intro-key">构建时 Git Commit</div>
            <div class="intro-val">
              <code>{{ liveVersion.commit || '--' }}</code>
              <span v-if="liveVersion.commit">（打包时仓库 HEAD，对应 <code>github.com/dachuplus/allfund</code> 该 commit 的源码快照）</span>
            </div>
          </div>
          <div class="intro-row">
            <div class="intro-key">部署位置</div>
            <div class="intro-val">https://www.dachu.me —— EdgeOne Pages 海外节点，云项目名 <code>dachu</code>，部署区域 <code>overseas</code>。</div>
          </div>
        </div>
      </div>

      <hr class="intro-divider" />

      <div class="version-block">
        <div class="version-block-title">稳定版本 · Stable Releases</div>
        <p class="section-desc">每次发版同步更新 package.json、GitHub tag、EdgeOne Pages 部署。本节作为版本锚点，供回滚与比对参考；同一版本号的多次线上部署也逐条记录（日期 + Git Commit）。</p>

        <table class="version-table">
          <thead>
            <tr><th>版本</th><th>日期</th><th>Git Commit</th><th>状态</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>v{{ liveVersion.bv || '4.0.57' }}</strong></td>
              <td>{{ liveVersion.buildTime ? liveVersion.buildTime.slice(0, 10) : '读取中…' }}</td>
              <td><code>{{ liveVersion.commit ? liveVersion.commit.slice(0, 8) : '读取中…' }}</code></td>
              <td><span class="version-current">当前线上</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-30</td>
              <td><code>814840ca</code></td>
              <td><span class="version-history">历史版本（默认筛选调整为偏股混合/主代码/无限制/定开否/规模全部/状态不限）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-30</td>
              <td><code>51f86362</code></td>
              <td><span class="version-history">历史版本（清空全部筛选、基金分类重置、更多筛选重置均改为清空所有条件而非回到默认值）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-28</td>
              <td><code>326d08cd</code></td>
              <td><span class="version-history">历史版本（写文章页去掉摘要、标签、分类、封面图 URL 四个字段）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-27</td>
              <td><code>11be7c80</code></td>
              <td><span class="version-history">历史版本（公众号正文前置上限由 2 万字符放宽到 5 万字符，保留 1MB 上限）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-27</td>
              <td><code>15e03103</code></td>
              <td><span class="version-history">历史版本（文章列表新增即时搜索框，按标题/摘要/标签/推送公众号过滤）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-27</td>
              <td><code>5ec1abcc</code></td>
              <td><span class="version-history">历史版本（文章发布时间行显示已推送到的公众号，推送成功后写回 wechat_pushed_to）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-27</td>
              <td><code>97ab7a57</code></td>
              <td><span class="version-history">历史版本（公众号推送失败显示具体错误，微信标题字数前置校验）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-26</td>
              <td><code>3b1eafbb</code></td>
              <td><span class="version-history">历史版本（修复微信图片上传 41005：手动拼 multipart 字节流；常州小厨默认封面更换）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-25</td>
              <td><code>a55ac462</code></td>
              <td><span class="version-history">历史版本（公众号推送区补齐 draft/add 全参数与封面/正文图片上传）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-24</td>
              <td><code>622ef73d</code></td>
              <td><span class="version-history">历史版本（公众号推送区开放留言、原文链接、摘要、自定义作者参数）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-24</td>
              <td><code>da039c56</code></td>
              <td><span class="version-history">历史版本（文章编辑器新增格式刷，与清除格式并列）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-24</td>
              <td><code>1c010490</code></td>
              <td><span class="version-history">历史版本（文章列表显示编辑/发布时间精确到分，草稿按最后编辑时间排序）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-24</td>
              <td><code>34f48f9e</code></td>
              <td><span class="version-history">历史版本（π计算固定 2 位小数，去掉精度切换）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-24</td>
              <td><code>8006fe91</code></td>
              <td><span class="version-history">历史版本（π计算速查表按 π=3.14 计算）</span></td>
            </tr>
            <tr>
              <td>v4.3.0</td>
              <td>2026-12-24</td>
              <td><code>a13e2571</code></td>
              <td><span class="version-history">历史版本（文章编辑器工具栏按钮按选区格式实时高亮）</span></td>
            </tr>
            <tr>
              <td>v4.2.9</td>
              <td>2026-12-14</td>
              <td><code>c7fe0b09</code></td>
              <td><span class="version-history">历史版本（DB 真实 SQL 自愈与免费实例减负）</span></td>
            </tr>
            <tr>
              <td>v4.2.8</td>
              <td>2026-12-14</td>
              <td><code>a7ab9aa6</code></td>
              <td><span class="version-history">历史版本（修复普通文字粘贴怪换行）</span></td>
            </tr>
            <tr>
              <td>v4.2.7</td>
              <td>2026-12-13</td>
              <td><code>474aaae0</code></td>
              <td><span class="version-history">历史版本（文章编辑器新增「清除格式」按钮）</span></td>
            </tr>
            <tr>
              <td>v4.2.6</td>
              <td>2026-12-13</td>
              <td><code>51a67546</code></td>
              <td><span class="version-history">历史版本（文章页浏览器标题去掉「写写文章」）</span></td>
            </tr>
            <tr>
              <td>v4.2.5</td>
              <td>2026-12-12</td>
              <td><code>9fc0a789</code></td>
              <td><span class="version-history">历史版本（文章编辑器改为整篇所见即所得）</span></td>
            </tr>
            <tr>
              <td>v4.2.4</td>
              <td>2026-12-12</td>
              <td><code>bf091edf</code></td>
              <td><span class="version-history">历史版本（编辑器下方表格可视化编辑，已由整篇所见即所得替换）</span></td>
            </tr>
            <tr>
              <td>v4.1.8</td>
              <td>2026-12-11</td>
              <td><code>e0b79ba6</code></td>
              <td><span class="version-history">历史版本（AI 大 PK 增加真实免费模型并标注停更）</span></td>
            </tr>
            <tr>
              <td>v4.1.7</td>
              <td>2026-12-11</td>
              <td><code>b49313a8</code></td>
              <td><span class="version-history">历史版本（补全 Requesty 免费模型并默认只勾选首个）</span></td>
            </tr>
            <tr>
              <td>v4.1.6</td>
              <td>2026-12-11</td>
              <td><code>c92d5ee5</code></td>
              <td><span class="version-history">历史版本（AI 大 PK 标注欠费停机模型）</span></td>
            </tr>
            <tr>
              <td>v4.1.5</td>
              <td>2026-12-11</td>
              <td><code>593f9b7c</code></td>
              <td><span class="version-history">历史版本（大模型问答显示思考过程）</span></td>
            </tr>
            <tr>
              <td>v4.1.4</td>
              <td>2026-12-11</td>
              <td><code>d48787c7</code></td>
              <td><span class="version-history">历史版本（修复首页问答输入框不发送）</span></td>
            </tr>
            <tr>
              <td>v4.1.3</td>
              <td>2026-12-11</td>
              <td><code>e0402c98</code></td>
              <td><span class="version-history">历史版本（大模型问答做成网站首页）</span></td>
            </tr>
            <tr>
              <td>v4.1.2</td>
              <td>2026-12-11</td>
              <td><code>b1abf72e</code></td>
              <td><span class="version-history">历史版本（大模型平台独立 tab + 今日用量统计）</span></td>
            </tr>
            <tr>
              <td>v4.1.1</td>
              <td>2026-12-10</td>
              <td><code>232c3694</code></td>
              <td><span class="version-history">历史版本（大模型 tab 接入 Requesty 第二平台）</span></td>
            </tr>
            <tr>
              <td>v4.1.0</td>
              <td>2026-12-10</td>
              <td><code>4e11f5a9</code></td>
              <td><span class="version-history">历史版本（大模型最新回答置顶）</span></td>
            </tr>
            <tr>
              <td>v4.0.99</td>
              <td>2026-12-10</td>
              <td><code>a33b45b3</code></td>
              <td><span class="version-history">历史版本（大模型模型名加厂商前缀，便于查找）</span></td>
            </tr>
            <tr>
              <td>v4.0.98</td>
              <td>2026-12-10</td>
              <td><code>0feb09c0</code></td>
              <td><span class="version-history">历史版本（大模型 tab 扩充到 OpenRouter 全部免费模型 12 项）</span></td>
            </tr>
            <tr>
              <td>v4.0.97</td>
              <td>2026-12-10</td>
              <td><code>4fdb8347</code></td>
              <td><span class="version-history">历史版本（工具下新增大模型 tab：OpenRouter 免费模型多选并排问答）</span></td>
            </tr>
            <tr>
              <td>v4.0.96</td>
              <td>2026-12-10</td>
              <td><code>bde2c189</code></td>
              <td><span class="version-history">历史版本（博客 tab 改名为观点）</span></td>
            </tr>
            <tr>
              <td>v4.0.95</td>
              <td>2026-12-10</td>
              <td><code>e8c0538d</code></td>
              <td><span class="version-history">历史版本（修复写文章时间长后发布失败：发布前主动刷新登录态）</span></td>
            </tr>
            <tr>
              <td>v4.0.94</td>
              <td>2026-12-10</td>
              <td><code>957deca9</code></td>
              <td><span class="version-history">历史版本（娱乐二级 tab 改名：影视→9+1、评分→片库）</span></td>
            </tr>
            <tr>
              <td>v4.0.93</td>
              <td>2026-12-10</td>
              <td><code>0cb392de</code></td>
              <td><span class="version-history">历史版本（经理映射接入调度中心每晚 CI）</span></td>
            </tr>
            <tr>
              <td>v4.0.92</td>
              <td>2026-12-09</td>
              <td><code>814bcf1a</code></td>
              <td><span class="version-history">历史版本（基金经理列直跳天天基金经理页）</span></td>
            </tr>
            <tr>
              <td>v4.0.91</td>
              <td>2026-12-09</td>
              <td><code>d3e20c93</code></td>
              <td><span class="version-history">历史版本（博客文章支持表格：粘贴 HTML 表格转 GFM + 渲染/样式）</span></td>
            </tr>
            <tr>
              <td>v4.0.90</td>
              <td>2026-12-08</td>
              <td><code>bc145003</code></td>
              <td><span class="version-history">历史版本（修复分类项双方框回归）</span></td>
            </tr>
            <tr>
              <td>v4.0.89</td>
              <td>2026-12-08</td>
              <td><code>d6935e20</code></td>
              <td><span class="version-history">历史版本（更多筛选项改打钩形式）</span></td>
            </tr>
            <tr>
              <td>v4.0.80</td>
              <td>2026-12-03</td>
              <td><code>ca6849a3</code></td>
              <td><span class="version-history">历史版本（一级/二级分类勾选联动修正）</span></td>
            </tr>
            <tr>
              <td>v4.0.79</td>
              <td>2026-12-02</td>
              <td><code>bf41e60b</code></td>
              <td><span class="version-history">历史版本（小托福加油站 Week10 上线）</span></td>
            </tr>
            <tr>
              <td>v4.0.78</td>
              <td>2026-12-02</td>
              <td><code>11723a85</code></td>
              <td><span class="version-history">历史版本（传媒研究看板自动抓取补齐：控制页字段、TapTap 预约榜、版号数量）</span></td>
            </tr>
            <tr>
              <td>v4.0.77</td>
              <td>2026-12-01</td>
              <td><code>3738d6cb</code></td>
              <td><span class="version-history">历史版本（娱乐新增看板 tab + 8 张 sheet）</span></td>
            </tr>
            <tr>
              <td>v4.0.76</td>
              <td>2026-11-30</td>
              <td><code>aef5a039</code></td>
              <td><span class="version-history">历史版本（分片抓取改严格单路 max-parallel=1）</span></td>
            </tr>
            <tr>
              <td>v4.0.75</td>
              <td>2026-11-29</td>
              <td><code>d7e6087f</code></td>
              <td><span class="version-history">历史版本（公众号署名按账号区分：小厨 / 大厨）</span></td>
            </tr>
            <tr>
              <td>v4.0.74</td>
              <td>2026-11-29</td>
              <td><code>b6bdab3f</code></td>
              <td><span class="version-history">历史版本（补齐 tag-perf staging 唯一键，修复 InvalidColumnReference）</span></td>
            </tr>
            <tr>
              <td>v4.0.73</td>
              <td>2026-11-29</td>
              <td><code>0f510593</code></td>
              <td><span class="version-history">历史版本（评分表四表拆分 + 读视图 + gmbd 6 列停用 + 电影评分按周分片）</span></td>
            </tr>
            <tr>
              <td>v4.0.72</td>
              <td>2026-11-29</td>
              <td><code>416b3f2d</code></td>
              <td><span class="version-history">历史版本（全局单写库收口 + holder-backfill 按周1/7分片）</span></td>
            </tr>
            <tr>
              <td>v4.0.71</td>
              <td>2026-11-29</td>
              <td><code>3e1b8f06</code></td>
              <td><span class="version-history">历史版本（周更/月更/季更每日化 + 投资风格增量补漏）</span></td>
            </tr>
            <tr>
              <td>v4.0.70</td>
              <td>2026-11-29</td>
              <td><code>e053bff6</code></td>
              <td><span class="version-history">历史版本（规模三列口径修正：评分切换备份优先 + 视图刷新不被慢任务拖累）</span></td>
            </tr>
            <tr>
              <td>v4.0.69</td>
              <td>2026-11-28</td>
              <td><code>2fb9d9cc</code></td>
              <td><span class="version-history">历史版本（MV 刷新收口链尾 + 分类索引 + 服务端超时 + 计数/分类查询减压）</span></td>
            </tr>
            <tr>
              <td>v4.0.68</td>
              <td>2026-11-28</td>
              <td><code>4e6b7427</code></td>
              <td><span class="version-history">历史版本（bot UA 403 + 直连 Supabase 短路 + 昂贵的分类/深分页查询治理）</span></td>
            </tr>
            <tr>
              <td>v4.0.67</td>
              <td>2026-11-28</td>
              <td><code>889fe35e</code></td>
              <td><span class="version-history">历史版本（日期门控单任务模式修复）</span></td>
            </tr>
            <tr>
              <td>v4.0.66</td>
              <td>2026-11-28</td>
              <td><code>12c13bc0</code></td>
              <td><span class="version-history">历史版本（手动触发自动转交调度中心排队 + 并发排队门）</span></td>
            </tr>
            <tr>
              <td>v4.0.65</td>
              <td>2026-11-28</td>
              <td><code>61af9f51</code></td>
              <td><span class="version-history">历史版本（分类兜底游标分批 + 手动触发门控调度中心 + 标签重复刷新消除）</span></td>
            </tr>
            <tr>
              <td>v4.0.64</td>
              <td>2026-11-28</td>
              <td><code>9b08845e</code></td>
              <td><span class="version-history">历史版本（基金经理姓名跳转 + 物化视图减负 + 深分页限流）</span></td>
            </tr>
            <tr>
              <td>v4.0.63</td>
              <td>2026-11-28</td>
              <td><code>a0bb688f</code></td>
              <td><span class="version-history">历史版本（生产写入串行铁律 + fund_scores 分批写生产 + SEO 爬虫防护）</span></td>
            </tr>
            <tr>
              <td>v4.0.62</td>
              <td>2026-11-28</td>
              <td><code>bfd6bc66</code></td>
              <td><span class="version-history">历史版本（全部 21 个写库 CI 纳入调度中心严格 needs 串行 + 4 个日期门控）</span></td>
            </tr>
            <tr>
              <td>v4.0.61</td>
              <td>2026-11-28</td>
              <td><code>58eb9330</code></td>
              <td><span class="version-history">历史版本（全部数据更新 CI 改到 00:10 后，调度中心统一 00:10 入口）</span></td>
            </tr>
            <tr>
              <td>v4.0.60</td>
              <td>2026-11-27</td>
              <td><code>75f5f342</code></td>
              <td><span class="version-history">历史版本（小托福加油站新增 Week8 阅读指代题 + Week9 听力语用定语从句）</span></td>
            </tr>
            <tr>
              <td>v4.0.59</td>
              <td>2026-11-27</td>
              <td><code>c4be9101</code></td>
              <td><span class="version-history">历史版本（B+C 减负自愈：分类清单静态化+夜间CI错峰+DB探活自动重启；基金评分默认3年降序）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>ba074008</code></td>
              <td><span class="version-history">历史版本（基金评分冻结列背景跟随斑马纹，左侧四列与右侧底色一致）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>f477675e</code></td>
              <td><span class="version-history">历史版本（一级/二级分类多选勾选框，默认偏股混合，组内并集组间交集）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>dd05a752</code></td>
              <td><span class="version-history">历史版本（上季规模、规模增长表头支持点击排序）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>5995bb52</code></td>
              <td><span class="version-history">历史版本（二级分类按一级分类分组展示，层级更清晰）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>3747d77b</code></td>
              <td><span class="version-history">历史版本（二级分类默认全部铺开，全部加勾选框，去掉选中粗下划线）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>d2940eb3</code></td>
              <td><span class="version-history">历史版本（分类筛选按一级分组：组内AND组间OR，债券型勾全部含所有二级）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>35044578</code></td>
              <td><span class="version-history">历史版本（PCF历史数据改同源代理优先，修复跨日对比不显示）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>ceafd801</code></td>
              <td><span class="version-history">历史版本（二级按一级独立勾选，全部显式可取消，勾二级自动勾一级）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-25</td>
              <td><code>f139eb80</code></td>
              <td><span class="version-history">历史版本（分类静态骨架首屏强制展示，勾选框与选中态去掉加粗）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-26</td>
              <td><code>9eaa2587</code></td>
              <td><span class="version-history">历史版本（基金评分横向滚动固定列漏缝修复：动态测量列宽计算 sticky 偏移，边框独立渲染）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-26</td>
              <td><code>6ab9cf2f</code></td>
              <td><span class="version-history">历史版本（一级「全部」勾选改为真全选，所有一级/二级框同步打钩；取消则空结果）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-26</td>
              <td><code>b2a1078f</code></td>
              <td><span class="version-history">历史版本（修复多标签页登录态丢失：关闭自动刷新、storage 手写 session 同步、修登录时间 key 重名）</span></td>
            </tr>
            <tr>
              <td>v4.0.58</td>
              <td>2026-11-26</td>
              <td><code>6eeed6c2</code></td>
              <td><span class="version-history">历史版本（二级「全部」联动勾选该组所有二级；选中行整行浅蓝高亮，修复仅左四列变色）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>67893351</code></td>
              <td><span class="version-history">历史版本（基金评分表新增上季规模/规模增长%，当季规模刷新；夜间CI中间表校验后写生产）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>bcdd237f</code></td>
              <td><span class="version-history">历史版本（写文章编辑框精确测量高度，修复输入时跳到屏幕底部）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>76a387f7</code></td>
              <td><span class="version-history">历史版本（写文章编辑框输入时保持光标位置，恢复右下角拖拽调整高度手柄）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>71f19d4a</code></td>
              <td><span class="version-history">历史版本（写文章编辑框自动撑高显示全文，编辑框上下显示正文字数）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>30547b5f</code></td>
              <td><span class="version-history">历史版本（PCF页面去白底简化；基金评分表表头增加横向滚动条，代码/简称取消粗体）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>791afb91</code></td>
              <td><span class="version-history">历史版本（主动ETF PCF：成分明细去分页全显示+行业穿透汇总，CI注入行业字段）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-24</td>
              <td><code>59233889</code></td>
              <td><span class="version-history">历史版本（基金评分表横向滚动锁定前四列：基金代码/简称/经理/二级分类）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>ca026071</code></td>
              <td><span class="version-history">历史版本（主动ETF PCF：新增同源代理 /api/pcf-data 作为 CDN 国内回退）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>068673c2</code></td>
              <td><span class="version-history">历史版本（主动ETF PCF组合观察：沪深18只盘前申赎清单，静态JSON+独立pcf-data分支CDN，不落库）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>f403240d</code></td>
              <td><span class="version-history">历史版本（正文默认排版17px/1.6/段后24/两端对齐，公众号草稿同步）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>b4d574bd</code></td>
              <td><span class="version-history">历史版本（基金评分更多筛选默认值）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>20d4c0fb</code></td>
              <td><span class="version-history">历史版本（公众号密钥入库,代码明文清零）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>f642c509</code></td>
              <td><span class="version-history">历史版本（公众号无发布权限降级草稿箱）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>4f2f57b2</code></td>
              <td><span class="version-history">历史版本（公众号发布 40007 修复）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-23</td>
              <td><code>a8544a32</code></td>
              <td><span class="version-history">历史版本（公众号预设账号选项）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-19</td>
              <td><code>54e298a7</code></td>
              <td><span class="version-history">历史版本（小托福不规则动词表）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-19</td>
              <td><code>d0c99a73</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-19</td>
              <td><code>efd14f3c</code></td>
              <td><span class="version-history">历史版本（股票风格因子修复）</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-19</td>
              <td><code>1b2b10c7</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-11-18</td>
              <td><code>67a4b136</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.57</td>
              <td>2026-10-28</td>
              <td><code>早期版本</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td><strong>v4.0.49</strong></td>
              <td>2026-10-14</td>
              <td><code>fc8089a</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td><strong>v4.0.48</strong></td>
              <td>2026-10-14</td>
              <td><code>ae62f80</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td><strong>v4.0.47</strong></td>
              <td>2026-10-04</td>
              <td><code>未单独提交</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.32</td>
              <td>2026-10-04</td>
              <td><code>74e48a6</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.31</td>
              <td>2026-10-04</td>
              <td><code>48763d9</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.30</td>
              <td>2026-10-04</td>
              <td><code>a54e7ff</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.29</td>
              <td>2026-10-04</td>
              <td><code>e3f3854</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.28</td>
              <td>2026-10-04</td>
              <td><code>bd5962c</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.27</td>
              <td>2026-10-04</td>
              <td><code>514eb58</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.26</td>
              <td>2026-10-04</td>
              <td><code>50775c8</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.25</td>
              <td>2026-10-04</td>
              <td><code>44a356a</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.24</td>
              <td>2026-10-04</td>
              <td><code>ef56c93</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.23</td>
              <td>2026-10-04</td>
              <td><code>d0d7444</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.22</td>
              <td>2026-10-04</td>
              <td><code>9b929b9</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.21</td>
              <td>2026-10-03</td>
              <td><code>a1dad1e4</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.20</td>
              <td>2026-10-03</td>
              <td><code>e7b82348</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.19</td>
              <td>2026-10-03</td>
              <td><code>436c0359</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.18</td>
              <td>2026-10-03</td>
              <td><code>9df54d69</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.17</td>
              <td>2026-10-03</td>
              <td><code>17a3aa2a</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.16</td>
              <td>2026-10-03</td>
              <td><code>71c3bc05</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.15</td>
              <td>2026-10-02</td>
              <td><code>720e39a9</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.14</td>
              <td>2026-10-02</td>
              <td><code>e5d4e1d</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.13</td>
              <td>2026-10-02</td>
              <td><code>8714ae4</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.12</td>
              <td>2026-10-02</td>
              <td><code>7666d7b2</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.11</td>
              <td>2026-10-01</td>
              <td><code>be24fcd9</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.10</td>
              <td>2026-10-01</td>
              <td><code>a648050e</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.9</td>
              <td>2026-10-01</td>
              <td><code>84cb531b</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.8</td>
              <td>2026-09-30</td>
              <td><code>1ad95337</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.7</td>
              <td>2026-09-30</td>
              <td><code>8594d2bf</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.6</td>
              <td>2026-09-30</td>
              <td><code>0e472750</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.4</td>
              <td>2026-09-29</td>
              <td><code>890a2a06</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.3</td>
              <td>2026-09-28</td>
              <td><code>c14647bc</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.2</td>
              <td>2026-09-28</td>
              <td><code>d5cb7257602b2fca28e69053c212d388dd57750a</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0.1</td>
              <td>2026-09-24</td>
              <td><code>337e165c</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v4.0</td>
              <td>2026-09-10</td>
              <td><code>7caa3077</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
            <tr>
              <td>v3.3</td>
              <td>2026-06-15</td>
              <td><code>ac2a6226</code></td>
              <td><span class="version-history">历史版本</span></td>
            </tr>
          </tbody>
        </table>

        <div class="vd-title">v4.0.78 · 本次变更</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>娱乐新增「看板」tab</strong>：位于「影视」之前，含控制页 / 宏观与政策 / 游戏 / 影视院线 / 广告营销 / 出版 / 数字媒体与微短剧 / 公司跟踪 + 决策日志共 8 张 sheet。</li>
              <li><strong>字段纪律写进真源</strong>：Sheet 1–6 只填数字和文件标题，主观词软提示；口径一年不改、季度字段瘦身；申万传媒二级分类只锁五个，电视广播 / 社交Ⅱ 进观察池。</li>
              <li><strong>数据抓取入调度中心</strong>：<code>fetch_media_dashboard.py</code> 抓东财行情的沪深300 / 创业板指 / 申万传媒周涨跌幅，staging → 校验（至少 2 个有效指数）→ 生产 <code>media_dashboard</code>；其余字段管理员在看板手工录入。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.78 · 本次变更</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>看板字段自动抓取补齐</strong>：控制页周次 / 统计区间 / 数据截止日 / 三大指数 / 五子行业由脚本自动写入；修正申万二级 secid（BK1046 / BK1220 / BK1222 / BK1221 / BK1218），避免把错误指数写进生产。</li>
              <li><strong>TapTap 预约榜 TOP10</strong>：从原始 HTML 的 JSON-LD 取榜单，详情页取预约量 / 供应商，按上周同产品计算周增量，staging → 校验 → 生产写入 <code>games</code>。</li>
              <li><strong>版号数量自动抓取</strong>：国家新闻出版署国产 / 进口网络游戏审批公示页，按表格行数统计，写入 <code>macro</code>；其余需登录 / 付费来源明确标注「无免费公开源」，不再留空。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.89 · 本次变更</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>更多筛选项改为打钩形式</strong>：修复「更多筛选」弹窗里默认选中的项（主代码、定开=否、持有期=无限制等）看不出已选中的问题。现在每个筛选项前都有方角勾选框，选中为蓝底白勾，与一级/二级分类的勾选形式一致，一眼可辨哪些条件已生效（gov.uk 风格，无圆角/阴影）。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.88 · 2026-12-07（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>筛选计数防陈旧缓存</strong>：计数接口返回的「筛选结果」被 CDN 缓存 5 分钟，夜间写库窗口的瞬时空结果可能被缓存、导致页面持续显示「0 只 / 没有找到符合条件的基金」。现在计数为 0 时自动绕过缓存回源复核一次，复核仍为 0 才采信，避免误显示空列表。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.87 · 2026-12-07（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>清盘检测每日自动化</strong>：新增「每日清盘基金检测」纳入调度中心夜间 CI，直接用东财 f10 的净值停滞判据（最后净值日距今 &gt; 30 天 = 清盘，实测清盘停 95~3045 天、存续仅 4 天），不再依赖主列表差集（主列表更新滞后会漏检）。抓数 → staging → 校验 → 生产，不自刷物化视图，由链尾统一刷新。</li>
              <li><strong>4-9 开头历史回补</strong>：新增 4-9 段（81 个前缀、8.1 万代码）清盘基金回补 workflow，放 GitHub runner 直连扫描（本地代理高并发会 502），幂等只新增；补齐此前只扫了 00-02/15-16 段的历史缺口。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.86 · 2026-12-07（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>基金状态筛选</strong>：新增「基金状态」标签（正常/新发/清盘），默认只勾「正常」；列表对清盘/新发基金打标记。清盘基金不参与靠谱指数排名。</li>
              <li><strong>历史清盘基金入库</strong>：从东财 f10 接口扫描全市场代码，抓回 1107 只已下架/清盘基金的历史档案（含清盘前收益/规模/经理），可勾选「清盘」查看。</li>
              <li><strong>分类勾选框修正</strong>：全选态下点某个分类现在是「取消该项」而非「只保留该项」，勾选框行为符合常规。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.85 · 2026-12-07（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>评分表列顺序调整</strong>：「投资风格 / 概念 / 行业」三列从二级分类后移到「3年评分」列之后（CSV 导出同步）。</li>
              <li><strong>分类错误根治</strong>：删除抓取脚本的 QDII 强制归一与 promote 的分类回钉/关键词猜测，统一按接口原值；订正 45 只（QDII 下海外股票 42 + 股票型下指数股票 3）。</li>
              <li><strong>停用季度评分链</strong>：quarterly-shard/score/rebuild-combined 加开关默认关闭（fund_combined 仅下载验证、网站不读），每日省去占写库窗口数小时。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.84 · 2026-12-05（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>分类筛选加「应用筛选」按钮</strong>：勾选一级/二级分类只更新选择、不再每点一次就查询；连选多个分类后点「应用筛选」一次性生效，避免多次慢查询。搜索 / 更多筛选等仍即时生效。</li>
              <li><strong>基金分类口径统一为接口原值</strong>：三处抓取脚本 <code>map_type()</code> 改为 <code>t0=type.split('-')[0]</code>、<code>t1_tt=接口原值</code>，不再按关键词猜分类；按此订正 1978 只历史错分类（指数型 5462→7133），分类快照同步刷新。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.82 · 2026-12-04（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>文章发布后立即可见</strong>：发布/更新成功后清本机列表缓存并打 60s 强制回源标记，跳回列表跳过静态快照与带缓存的边缘接口直接取最新，解决「发完文章要刷新好几次才看得到」。</li>
              <li><strong>评分表列精简</strong>：去掉「近5年收益」与「5年评分」两列（桌面/移动/CSV 同步）；投票列只保留一个 gov.uk 线性风格点赞图标，移除吐槽 / 加入组合 / 关注三个图标。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.81 · 2026-12-04（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>promote 回滚护栏修正</strong>：L3 分母从东财主列表 U 改为 max(切换前生产备份, staging)；数据源扩容导致的新增基金未进本轮 staging，不再误判为切换丢数据并回滚，真实丢数仍会回滚。</li>
              <li><strong>分类字段取值修正</strong>：<code>get_universe()</code> 改读主列表 <code>row[3]</code>（基金类型）；此前误读 <code>row[2]</code>（基金名称），导致 L1 分类基准错误。</li>
              <li><strong>覆盖面提示保留</strong>：U 仍写入 <code>fund_scores_meta.interface_total</code>，并在切换后输出覆盖率参考；低于 95% 仅提示，不阻断。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.80 · 2026-12-03（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>一级分类勾选联动修正</strong>：取消某一级下最后一个二级分类时，同步取消该一级勾选；此前只清二级、一级仍显示勾选，视觉上误以为仍选中基金。</li>
              <li><strong>显式勾一级 = 该组全部二级</strong>：点击一级分类时自动勾选该组「全部」，避免一级亮着但二级全空、结果为空的不一致状态。</li>
              <li><strong>组内/组间口径不变</strong>：组内并集、组间交集，一级「全部」与二级「全部」维持既有语义；仅修正勾选框视觉与筛选状态同步。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.76 · 2026-11-30（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>分片抓取改严格单路</strong>：<code>update-allocation-quarterly.yml</code> 的 <code>allocation-shard</code> 与 <code>quarterly-shard</code> 两条 8 片链，<code>max-parallel</code> 从 2 改为 <strong>1</strong>，一次只抓 1 片。两链本身已串行，调度中心 job 之间也仍是单链，因此夜间抓取与写库均为单任务。</li>
              <li><strong>代价</strong>：分片链总时长会增加；代价是避免多片同时打第三方接口与生产库。job 内脚本自身的 <code>--workers</code> 并发未改（属于单任务内部并行）。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.75 · 2026-11-29（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>公众号文章署名按账号区分</strong>：推送到「常州小厨」的作者显示 <code>小厨</code>，推送到「常州大厨」的作者显示 <code>大厨</code>，不再统一显示 <code>ALLFUND</code>。</li>
              <li><strong>服务端权威映射</strong>：<code>functions/api/wechat-publish.js</code> 按 <code>account</code> 覆盖 <code>author</code>，前端旧调用方即使继续传 <code>ALLFUND</code> 也不会误署名；自定义公众号沿用调用方传入的作者。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.74 · 2026-11-29（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>修复标签资金流 staging 唯一键缺失</strong>：<code>fund_tag_perf_staging</code> 原用 <code>LIKE ... INCLUDING DEFAULTS</code> 建表，不复制主键，导致 <code>ON CONFLICT (tag_index_code)</code> 抛 <code>InvalidColumnReference</code>；10 个抓取批次全部写不进中间表，校验按设计终止、生产表 185 行旧数据未受影响。脚本幂等补建唯一索引 <code>idx_fund_tag_perf_staging_code</code>，线上已同步执行。</li>
              <li><strong>核查同链路其它 staging 表</strong>：<code>fund_scores_allocation</code> / <code>scale</code> / <code>style</code> / <code>core</code> / <code>movie_ratings_staging</code> / <code>movie_ratings_shard_progress</code> 均已有唯一键；其余 staging 表不使用 UPSERT，不存在同类问题。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.73 · 2026-11-29（历史）</div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>停用 6 列份额/规模变动字段</strong>：<code>sub_purchase</code> / <code>sub_redemption</code> / <code>net_sub_share</code> / <code>total_share_end</code> / <code>net_asset_end</code> / <code>nav_change_rate</code>，fundf10 的 gmbd 接口不再抓取写入。</li>
              <li><strong>评分表拆分 + 读视图</strong>：按列组拆分为 <code>fund_scores_core</code> / <code>fund_scores_scale</code> / <code>fund_scores_allocation</code> / <code>fund_scores_style</code> 四张新表，并新增读视图 <code>v_fund_scores_all</code>（列名与原表一一对应，另提供 <code>n AS name</code>、<code>t1_tt AS t2</code> 兼容别名）。</li>
              <li><strong>前端切读视图</strong>：所有 <code>.from('fund_scores')</code> 统一改为 <code>.from('v_fund_scores_all')</code>；原 <code>fund_scores</code> 表保留用于回滚，回滚只需把视图名改回原表。</li>
              <li><strong>电影评分按星期分片</strong>：TMDB Top1万 抓取按北京时间星期几分为 1/7 分片，本周 <strong>7 片齐全</strong>后校验并单事务切正式表，避免 1/7 数据覆盖正式表。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.11 · 2026-10-01（当前线上）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.11</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dpl5qkk91anj</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>be24fcd98a8d59e76e4965752ca93d262828fe18</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.10 → v4.0.11）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>「更多筛选」的份额 / 持有期 / 规模改为多选</strong>（同一行内多选取并集，不同行之间取交集）。</li>
              <li><strong>份额多选</strong>：可同时选「主代码」与多个份额字母。原为客户端逐条过滤，现改为<strong>服务端名称正则下推</strong> —— 因为列表查询不带 <code>count=exact</code>，客户端过滤会使命中数与分页计数失真；多选后「主代码」与字母档必须是并集，客户端无法与已有的服务端条件叠加。<strong>与旧版逐档结果完全一致</strong>（对 11 个档位全量核对，差值均为 0）。</li>
              <li><strong>持有期多选</strong>：各档 token 合并进同一个正则分支，「无限制」用负向前瞻 <code>^(?:[^持]|持(?!有))*$</code> 作为独立分支 OR。</li>
              <li><strong>规模多选</strong>：多段区间用 <code>or=(and(fund_scale.gte.A,fund_scale.lte.B),...)</code> 下推；单段仍走 <code>gte</code>/<code>lte</code>，与旧行为一致。「自定义」区间与预设区间互斥。</li>
              <li><strong>验证</strong>：12 个组合场景在线上代理实测，首页条数与数据库精确计数<strong>逐条吻合</strong>（未触发 1000 行上限的场景为 252 / 389 / 78，精确一致）；另用真实浏览器对该页做点击实测 —— 请求 URL 中的三个条件正确、界面显示「筛选结果：30 只」与数据库精确值 30 完全一致。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.10 · 2026-10-01（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.10</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dp8m3cden8i9</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>a648050e542bb1bca1b0938f425f0ebe8b2522d4</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.9 → v4.0.10）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>「持有期」新增「无限制」档</strong>：全库<strong>不存在</strong>名称含「无限制」的基金（实测 0 条），故该档定义为<strong>「名称不含『持有』字样」</strong>＝无持有期条款的常规开放式产品，服务端按 <code>not.match</code> 取反匹配，全市场 <strong>18989</strong> 只。其中含 49 只定期开放产品（名称不含「持有」），可用弹窗内既有的「定开」筛选进一步区分。</li>
              <li><strong>「持有期」新增「7天」档</strong>：按名称中的 <code>7天</code>/<code>7日</code> 归类，全市场 <strong>105</strong> 只（如「XX中证同业存单AAA指数7天持有」）。</li>
              <li><strong>各档互斥且可枚举</strong>：已用管理口 SQL 全量核对 —— 无限制 18989 与 7天 105 <strong>无交集</strong>，并集 19094 与「无限制 ∪ 7天」的实测计数值一致；7天 ∩ 主代码 = 105（该档全部为主代码份额）。</li>
              <li>同步更新弹窗内「筛选说明」文案，写明「无限制」的口径与定开叠加用法。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.9 · 2026-10-01（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.9</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dphayvc0ok7f</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>84cb531bd9feafe8924a3cfd1d541710c3c8dd9b</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.8 → v4.0.9）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>「更多筛选」份额新增「主代码」选项</strong>：此前份额只能按 A/B/C/D/E/F/H/I/R/T/Y 类后缀筛选，<strong>只有一个份额、名称无类别字母的基金无法被筛出</strong>。现新增「主代码」（名称末位既非份额字母、也非 ETF/LOF/FOF/QDII/REIT 产品类型后缀），全市场命中约 2168 只。</li>
              <li><strong>「更多筛选」新增「持有期」筛选</strong>：支持 30天 / 60天 / 90天 / 120天 / 180天 / 1年 / 2年 / 3年 / 5年 共 9 档。数据库<strong>无持有期字段</strong>，改为按基金名称中的持有期字样（如「30天」「1个月」「一年」「三个月」）归类；数字型词前要求边界（避免「210天」被「10天」误命中），中文型词不加前导边界（否则「养老目标2060五年持有」会被误排除）。</li>
              <li><strong>两项筛选均下推到服务端（PostgREST regex <code>match</code>）</strong>：因为列表查询不带 <code>count=exact</code>（会触发 <code>57014</code> statement timeout），前端总数恒为 <code>null</code> 并以已加载条数兜底，<strong>若只在客户端过滤会导致首页命中数偏少、翻页计数与列表不一致</strong>。两个 <code>n=match.</code> 条件在服务端为 AND 关系（如「主代码 ∩ 30天持有」→ 2 只）。</li>
              <li>同步更新弹窗内「筛选说明」文案，明确持有期口径基于基金名称识别。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.8 · 2026-09-30（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.8</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dpe120o3rde8</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>1ad953371b5545774ef1fca5f40c7d3ed93e837a</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.7 → v4.0.8）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>删除无引用的 <code>MobileTabBar.vue</code> 组件</strong>：v4.0.7 去掉底部 TabBar 后该组件已无任何引用，本次彻底删除源文件。因该组件从未被 import，构建产物<strong>逐字节不变</strong>（入口 chunk 名与 md5 均与 v4.0.7 一致），属仓库清理，无任何线上可见变化。</li>
              <li><strong>修复推送脚本的删除支持</strong>：<code>scripts/push_files_explicit.py</code> 的 <code>local_file_set()</code> 会把「本地已删除但仍在 <code>git status</code> 中出现的路径」当作本地文件，随后 <code>open()</code> 抛 <code>FileNotFoundError</code>，导致<strong>删除永远推不上 GitHub</strong>。现改为只收「磁盘上真实存在」的文件，并显式跳过删除态（<code>D</code>）、正确处理重命名（<code>R</code>）。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.7 · 2026-09-30（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.7</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dp5jmyz9q4l0</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>8594d2bf208e48ea65c3dfa12fcfe140b4c43e3e</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.6 → v4.0.7）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>移动端顶部导航统一（去掉底部 TabBar）</strong>：移除移动端底部 <code>MobileTabBar</code>，移动端与 PC 一致使用顶部 <code>govuk-header</code> 导航；同时去掉移动端专属的「返回/标题」栏（<code>mobile-header</code>）。窄屏（≤768px）下顶部导航改为换行布局：第一行「logo + 个人中心」，第二行导航项（想法 / 策略 / 选品 / 组合 / 管理）自动换行；并移除原先为底部 TabBar 预留的 <code>--tab-height</code> 底部内边距。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.6 · 2026-09-30（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.6</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dpid29i5x6ih</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>0e472750d54882df20011b128f9c2dcfd9571bc3</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">若干 commit（v4.0.4 → v4.0.6）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>管理 tab 子 tab 拆分</strong>：在「管理」下新增「项目简介」「评分模型」两个并列子 tab，与既有的「用户管理」「数据下载」并列。将「项目简介」与「数据接口文档」两块内容迁移至「项目简介」tab；将「评分方法论」迁移至「评分模型」tab。导航区四按钮（用户管理 / 数据下载 / 项目简介 / 评分模型）通过 <code>activeTab</code> 的 <code>users / download / intro / scoring</code> 四态切换对应内容卡片（<code>v-show</code>）。</li>
              <li><strong>修复「想法 → 博客」加载失败显示 <code>[object Object]</code></strong>：博客列表因带 <code>category</code> 过滤跳过静态 <code>/articles-list.json</code> 快路径，直接回源 Supabase，回源失败时错误对象 <code>{error:'upstream error'}</code> 被 <code>String()</code> 渲染成 <code>[object Object]</code>。现改为：①带分类的公开列表优先走静态 JSON + 客户端按 <code>category</code> 过滤（毫秒级 CDN 兜底）；②新增 <code>toErrorMessage()</code> 归一化任意错误形态，杜绝不可读文案；③<code>isNetworkError()</code> 识别 <code>{error:'…'}</code> 扁平对象，瞬时故障统一提示「网络速度慢，请稍后再试。」。</li>
              <li><strong>一并落地本地累积改动</strong>：SignalPage 宏观指标列表优化、FundRankPage 移动端修复、HotTags 适配 gov.uk 风格、部署/推送脚本可移植化（去除 <code>/Users/maoshanbo</code> 绝对路径，改为按 <code>$HOME</code> 解析）。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.4 · 2026-09-29（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.4</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dpnl6up7919x</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>890a2a0650b6b02cfddd776b70fc5daad6549f10</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.3 → v4.0.4）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>热门板块关联基金修复（HotTags.vue · loadTagFunds）</strong>：<code>fund_scores</code> 表无 <code>date</code> 列，原代码 <code>.select('c,n,fund_manager,r1y,k1,fund_scale,date')</code> 触发 Postgres <code>42703 column does not exist</code>，导致补充经理/规模/收益的查询返回 400。已移除 <code>date</code> 列与 <code>nav_date</code> 兜底赋值，弹窗改由 <code>fundMetaUpdateTime</code> / 标签 <code>updated_at</code> 兜底「截止时间」。</li>
              <li><strong>附带说明（运行态阻塞，非本修复范围）</strong>：部署当下 Supabase 新加坡实例连接池吃紧，代理 <code>/api/sb-proxy</code> 8s 上游上限被触发返回 502，<code>fund_tag_funds</code> 与 <code>fund_scores</code> 两条查询均超时。代码层修复已就位，但需数据库侧恢复/扩容后弹窗方能正常显示关联基金。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.3 · 2026-09-28（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.3</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dpyvkr9te4w8</code>（入口 chunk 名随构建变化，详见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>c14647bc306b049cd44d3f3ad50a705ce7859029</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.2 → v4.0.3）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>QDII 二级分类修复</strong>：生产 <code>fund_scores</code> 中 2 只 QDII 基金（华泰柏瑞恒生消费 ETF 发起式联接 A/C，024189.OF / 024190.OF）的 <code>t1_tt</code> 从「指数型-股票」修正为「QDII-海外股票」，QDII 一级分类下不再出现指数型二级分类。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.2 · 2026-09-28（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.2</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me 生产环境（部署 ID 见线上 <code>version.json</code> hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>d5cb7257602b2fca28e69053c212d388dd57750a</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0.1 → v4.0.2）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>基金分类脏数据修复</strong>：生产 <code>fund_scores</code> 中 7 条 <code>t0</code> 带「基金」后缀（股票型基金 / 混合型基金 / 债券型基金）归一化为标准 7 大类；其中 1 只 <code>t1_tt='指数型-股票'</code> 误归股票型的基金（安信量化沪深300增强Y）改归<strong>指数型</strong>一级分类。</li>
              <li><strong>FundRankPage 二级分类去重</strong>：<code>fetchCategories()</code> 构建 <code>t1Map</code> 时按 <code>t1_tt</code> 合并计数，防止上游脏数据导致同一二级分类在筛选时重复出现（如两个「债券型-混合二级」）。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0.1 · 2026-09-24（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.1</code></span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me，部署 ID <code>dp2xbjlgftxt</code>（入口 chunk 名随构建变化，详见线上 version.json hash）</span></div>
        <div class="vd-row"><span class="vd-key">GitHub Commit</span><span class="vd-val"><code>337e165c9c454114e399c724d935af854576a75c</code></span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">1 个 commit（v4.0 → v4.0.1）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>SignalPage 宏观指标（实时）列表展示优化</strong>：去掉 OMO「建设中」项；日期去掉 <code>00:00:00</code> 后缀；10Y-2Y 利差单位由 <code>pp</code> 改为 <code>%</code>；重写行内对齐样式（指标名左对齐，数值与日期右端垂直堆叠）。</li>
              <li><strong>推送脚本升级</strong>：从写死 <code>FILES</code> 列表改为自动对账本地工作树 vs GitHub HEAD，每次一键全量同步改动到云端。</li>
            </ol>
          </span>
        </div>

        <div class="vd-title">v4.0 · 2026-09-10（历史）</div>
        <div class="vd-row"><span class="vd-key">package.json</span><span class="vd-val"><code>version: 4.0.0</code>（同步修正长期未维护的占位值 1.0.0）</span></div>
        <div class="vd-row"><span class="vd-key">EdgeOne 部署</span><span class="vd-val">www.dachu.me 权限墙版，部署 ID <code>dpn7odsislil</code>，全局 CSS <code>index-BaxHFwTw.css</code> 188409B text/css（合并修复生效）</span></div>
        <div class="vd-row"><span class="vd-key">距上一版本</span><span class="vd-val">397 个 commit（v3.3 → v4.0）</span></div>
        <div class="vd-row">
          <span class="vd-key">主要变更</span>
          <span class="vd-val">
            <ol class="vd-list">
              <li><strong>权限体系恢复</strong>：从「全开放」反转回「需授权」——登录墙 + 功能权限墙（<code>useFeatureFlags</code>：信号 / 选基 / 组合 / 内容 + 首页权限墙）+ 数据中心仅管理员 + 权限申请流程（<code>PermissionRequestDialog</code>）</li>
              <li><strong>AI 大 PK 月度调仓修复</strong>：Supabase Management API 加重试（180s / 3 次 / 退避 10s）+ call_qwen 超时 150→300s + 失败模型汇总后 <code>sys.exit(1)</code>，不再用绿灯掩盖部分失败。9 月已补跑至 5/7（豆包 403 / Kimi 404 / 文心 403 待授权）</li>
              <li><strong>UI 样式根治</strong>：vite <code>build.cssCodeSplit: false</code>，把全部 CSS 合并到单个全局样式（188KB），根治 EdgeOne 不改写 JS 内 CSS 引用导致的页面级 CSS 404 → SPA fallback → 全站无样式</li>
              <li><strong>登录稳定性</strong>：LoginDialog 自动重试 + 中断按钮 + 清晰错误文案；<code>HARD_INIT_TIMEOUT_MS=8000</code>；认证双路并行 race（direct Supabase + sb-proxy）</li>
              <li><strong>移除微信扫码登录</strong>：登录按钮 / wechatLogin / 回调页 / edge function 源码全清</li>
            </ol>
          </span>
        </div>
        <div class="vd-row">
          <span class="vd-key">后端 / 数据中心</span>
          <span class="vd-val">
            Supabase 项目 <code>tqhtegazxykkqfcpejky</code>（新加坡）正常。每日 GitHub Actions 流水线（按北京时间错峰）：
            <ul class="vd-list">
              <li><code>update-scores.yml</code>：每日 21:30 增量更新 fund_scores（3 级流水线 staging → test → promote）</li>
              <li><code>update-allocation-quarterly.yml</code>：每日 22:30 资产配置 / 季度评分更新</li>
              <li><code>update-stock-scores.yml</code>：每日 23:20 股票全市场评分（东财源，写入 stock_scores）</li>
              <li><code>update-index-scores.yml</code>：每日 00:40 指数「靠谱指数」五维评分（中证源；云 IP 受 WAF 限制时护栏保持旧版本）</li>
            </ul>
            估值（选品·估值页）为实时拉取蛋卷接口、不落库，故不计入 ETL 步骤；其余 ETL 步骤通过 <code>etl_run_log</code> 表上报状态，前端通过本页「数据下载」卡实时查看。
          </span>
        </div>
      </div>
    </div>

    <!-- 用户权限管理（仅管理员可见） -->
    <div class="card" v-if="isOwner" v-show="activeTab==='users'">
      <div class="card-title">用户权限管理</div>
      <p class="section-desc">为注册用户开通功能：勾选需开通的功能后点击「保存」生效。未开通任何功能的用户登录后将显示「陌生人，无访问权限」。勾选「管理员」即授予该用户数据中心(管理)管理权限，可继续管理其他用户（主管理员账号固定不可改）。「删除」为永久注销该账号及其全部数据（含权限记录），不可恢复。</p>

      <!-- 添加用户 -->
      <div class="perm-add">
        <input
          v-model.trim="newEmail"
          class="perm-email-input"
          type="email"
          placeholder="输入用户邮箱，如 user@example.com"
          @keyup.enter="addPermission"
        />
        <div class="perm-features">
          <label v-for="f in permFeatures" :key="f.key" class="perm-feature">
            <input type="checkbox" :value="f.key" v-model="newFeatures" /> {{ f.label }}
          </label>
        </div>
        <div class="perm-quick">
          <button type="button" class="btn-all" @click="newFeatures = FEATURES.map(f => f.key)">全部</button>
          <button type="button" class="btn-none" @click="newFeatures = []">全否</button>
        </div>
        <button class="btn-login" :disabled="permSaving || !newEmail" @click="addPermission">添加并保存</button>
      </div>

      <div v-if="permMsg" class="perm-msg" :class="permMsgType">{{ permMsg }}</div>

      <!-- 用户权限列表 -->
      <table class="data-table perm-table" v-if="permUsers.length > 0">
        <thead>
          <tr>
            <th class="col-perm-email">用户名</th>
            <th class="col-perm-features">开通功能</th>
            <th class="col-perm-granted">开通人</th>
            <th class="col-perm-pwd">密码状态</th>
            <th class="col-perm-action">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in permUsers" :key="row.user_email">
            <td class="col-perm-email">
              <span
                class="ua-name-link"
                role="button"
                tabindex="0"
                :title="row.user_email === adminEmail ? '管理员账户' : '点击查看用户详情'"
                @click="openUserDetail(row)"
                @keydown.enter="openUserDetail(row)"
              >{{ displayUsername(row.user_email) }}</span>
            </td>
            <td class="col-perm-features">
              <span v-if="row.user_email === adminEmail" class="perm-all">全部功能（主管理员）</span>
              <template v-else>
                <div class="perm-quick">
                  <button type="button" class="btn-all" @click="row._features = FEATURES.map(f => f.key)">全部</button>
                  <button type="button" class="btn-none" @click="row._features = []">全否</button>
                </div>
                <label v-for="f in permFeatures" :key="f.key" class="perm-feature">
                  <input type="checkbox" :value="f.key" v-model="row._features" /> {{ f.label }}
                </label>
              </template>
            </td>
            <td class="col-perm-granted">{{ row.granted_by || '—' }}</td>
            <td class="col-perm-pwd">
              <template v-if="passwordInfo[row.user_email]">
                <span class="pwd-tag" :class="passwordInfo[row.user_email].is_weak_password ? 'pwd-weak' : 'pwd-ok'">
                  {{ passwordInfo[row.user_email].is_weak_password ? '弱密码 123456' : '已自定义' }}
                </span>
                <div class="pwd-time">{{ passwordInfo[row.user_email].last_change ? fmtTime(passwordInfo[row.user_email].last_change) : '—' }}</div>
              </template>
              <span v-else class="text-muted">—</span>
            </td>
            <td class="col-perm-action">
              <button class="btn-download" :disabled="row._saving" @click="saveRow(row)">保存</button>
              <button class="btn-reset" :disabled="row._saving || row.user_email === adminEmail" @click="resetPassword(row)">重置密码</button>
              <button class="btn-remove" :disabled="row._saving || row.user_email === adminEmail" @click="removeRow(row)">删除</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="section-desc" v-else>暂无用户权限记录。</p>
    </div>

    <!-- 新建用户（仅管理员可见） -->
    <div class="card" v-if="isOwner" v-show="activeTab==='users'">
      <div class="card-title">新建用户</div>
      <p class="section-desc">在后台直接创建账号：填写用户名（登录邮箱）与密码，对方即可用「用户名 + 密码」登录。可同时勾选开通功能，使其登录后立即可用（不勾则登录后为「陌生人」需另行开通）。</p>
      <div class="perm-add">
        <input
          v-model.trim="newUserEmail"
          class="perm-email-input"
          type="text"
          placeholder="用户名 / 登录邮箱，如 user@example.com"
          @keyup.enter="createUser"
        />
        <input
          v-model="newUserPassword"
          class="perm-email-input"
          type="password"
          placeholder="登录密码（至少 6 位）"
          @keyup.enter="createUser"
        />
        <div class="perm-features">
          <label v-for="f in permFeatures" :key="f.key" class="perm-feature">
            <input type="checkbox" :value="f.key" v-model="newUserFeatures" /> {{ f.label }}
          </label>
        </div>
        <div class="perm-quick">
          <button type="button" class="btn-all" @click="newUserFeatures = FEATURES.map(f => f.key)">全部</button>
          <button type="button" class="btn-none" @click="newUserFeatures = []">全否</button>
        </div>
        <button class="btn-login" :disabled="createUserSaving" @click="createUser">新建并保存</button>
      </div>
      <div v-if="createUserMsg" class="perm-msg" :class="createUserMsgType">{{ createUserMsg }}</div>
    </div>

    <!-- 权限申请（陌生人 → 管理员审批） -->
    <div class="card" v-show="activeTab==='users'">
      <div class="card-title">权限申请</div>
      <p class="section-desc">陌生人提交权限申请后在此审批。通过 将按所选功能写入用户权限；驳回 仅标记状态。</p>

      <div v-if="permReqLoading" class="section-desc">加载中…</div>
      <table class="data-table perm-req-table" v-else-if="requests.length > 0">
        <thead>
          <tr>
            <th class="col-req-email">用户邮箱</th>
            <th class="col-req-source">来源</th>
            <th class="col-req-name">真实姓名</th>
            <th class="col-req-phone">手机号</th>
            <th class="col-req-extra">补充信息</th>
            <th class="col-req-features">开通功能</th>
            <th class="col-req-status">状态</th>
            <th class="col-req-action">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in requests" :key="row.user_email">
            <td class="col-req-email"><code :title="row.user_email">{{ displayUsername(row.user_email) }}</code></td>
            <td class="col-req-source">
              <span class="source-badge" :class="row.source === 'mp' ? 'source-mp' : 'source-web'">{{ row.source === 'mp' ? '小程序' : '网页' }}</span>
            </td>
            <td class="col-req-name">{{ row.real_name || '—' }}</td>
            <td class="col-req-phone">{{ row.phone || '—' }}</td>
            <td class="col-req-extra">{{ row.extra || '—' }}</td>
            <td class="col-req-features">
              <label v-for="f in FEATURES" :key="f.key" class="perm-feature">
                <input type="checkbox" :value="f.key" v-model="row._features" :disabled="row._saving" /> {{ f.label }}
              </label>
            </td>
            <td class="col-req-status">
              <span
                class="status-badge"
                :class="row.status === 'pending' ? 'status-pending' : (row.status === 'approved' ? 'status-approved' : 'status-rejected')"
              >{{ row.status === 'pending' ? '待审批' : (row.status === 'approved' ? '已通过' : '已驳回') }}</span>
            </td>
            <td class="col-req-action">
              <template v-if="row.status === 'pending'">
                <button class="btn-download" :disabled="row._saving" @click="approveRequest(row, row._features)">通过</button>
                <button class="btn-remove" :disabled="row._saving" @click="rejectRequest(row)">驳回</button>
              </template>
              <span v-else class="text-muted">—</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="section-desc" v-else>暂无权限申请。</p>
    </div>

    <!-- 用户分析 -->
    <div class="card" v-if="userAnalyticsReady" v-show="activeTab==='users'">
      <div class="card-title">用户分析</div>
      <div class="analytics-summary">
        <div class="stat">
          <div class="stat-num">{{ activeNow }}</div>
          <div class="stat-label">当前在线活跃用户</div>
        </div>
        <div class="stat">
          <div class="stat-num">{{ activeToday }}</div>
          <div class="stat-label">当日累计活跃用户</div>
        </div>
        <div class="stat">
          <div class="stat-num">{{ visitorList.length }}</div>
          <div class="stat-label">活跃用户清单（去重）</div>
        </div>
      </div>
      <table class="data-table" v-if="visitorList.length > 0">
        <thead>
          <tr>
            <th class="col-ua-name">用户名</th>
            <th class="col-ua-ip">IP 地址</th>
            <th class="col-ua-region">地区</th>
            <th class="col-ua-pwd">密码</th>
            <th class="col-ua-firstvisit">首次访问时间</th>
            <th class="col-ua-duration">在线时间</th>
            <th class="col-ua-paths">访问路径</th>
            <th class="col-ua-action">用户操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(v, i) in visitorList" :key="i">
            <td class="col-ua-name">
              <span
                v-if="v.name !== '匿名访客'"
                class="ua-name-link"
                role="button"
                tabindex="0"
                @click="openUserPortfolios(v)"
                @keydown.enter="openUserPortfolios(v)"
              >{{ v.name }}</span>
              <code v-else>{{ v.name }}</code>
            </td>
            <td class="col-ua-ip">{{ v.ip }}</td>
            <td class="col-ua-region">{{ v.region || '—' }}</td>
            <td class="col-ua-pwd">
              <template v-if="v.email && v.email !== 'anonymous' && v.email !== 'authenticated' && passwordInfo[v.email]">
                <span class="pwd-tag" :class="passwordInfo[v.email].is_weak_password ? 'pwd-weak' : 'pwd-ok'">
                  {{ passwordInfo[v.email].is_weak_password ? '弱密码 123456' : '已自定义' }}
                </span>
                <div class="pwd-time">{{ passwordInfo[v.email].last_change ? fmtTime(passwordInfo[v.email].last_change) : '—' }}</div>
              </template>
              <span v-else class="text-muted">—</span>
            </td>
            <td class="col-ua-firstvisit">{{ v.firstVisit ? fmtTime(v.firstVisit) : '—' }}</td>
            <td class="col-ua-duration">{{ v.durationMin > 0 ? v.durationMin + ' 分钟' : '—' }}</td>
            <td class="col-ua-paths">
              <span class="path-tag" v-for="(p, j) in v.paths" :key="j">{{ p }}</span>
            </td>
            <td class="col-ua-action">
              <template v-if="v.name !== '匿名访客'">
                <button class="btn-download ua-action-btn" type="button" :disabled="v.email === adminEmail" @click="kickUser(v)">踢出</button>
                <button class="btn-remove ua-action-btn" type="button" :disabled="v.email === adminEmail" @click="blockVisitor(v.email)">拉黑</button>
              </template>
              <span v-else class="text-muted">—</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="section-desc" v-else>今日暂无访问记录。</p>
    </div>

    <!-- 用户组合明细弹窗 -->
    <Teleport to="body">
      <div v-if="portfolioModal.open" class="ua-mask" @click.self="closePortfolioModal()">
        <div class="ua-modal" role="dialog" aria-modal="true" aria-label="用户组合明细">
          <div class="ua-modal__header">
            <span class="ua-modal__title">{{ portfolioModal.email }}</span>
            <button class="ua-modal__close" type="button" @click="closePortfolioModal()" aria-label="关闭">×</button>
          </div>

          <div v-if="portfolioModal.loading" class="ua-modal__loading">加载中…</div>

          <div v-else-if="portfolioModal.error" class="ua-modal__error">{{ portfolioModal.error }}</div>

          <div v-else class="ua-modal__body">
            <div class="ua-section">
              <div class="ua-section__title">自建组合（{{ portfolioModal.selfBuilt.length }}）</div>
              <ul v-if="portfolioModal.selfBuilt.length" class="ua-list">
                <li v-for="(p, i) in portfolioModal.selfBuilt" :key="'self-' + i" class="ua-item">
                  <span class="ua-item__name">{{ p.name }}</span>
                  <span class="ua-item__meta">{{ getFundCount(p) }} 只 · 更新 {{ fmtTime(p.updated_at) }}</span>
                </li>
              </ul>
              <p v-else class="ua-empty">暂无</p>
            </div>

            <div class="ua-section">
              <div class="ua-section__title">AI 生成组合（{{ portfolioModal.aiGenerated.length }}）</div>
              <ul v-if="portfolioModal.aiGenerated.length" class="ua-list">
                <li v-for="(p, i) in portfolioModal.aiGenerated" :key="'ai-' + i" class="ua-item">
                  <span class="ua-item__name">{{ p.name }}</span>
                  <span class="ua-item__meta">{{ getFundCount(p) }} 只 · 更新 {{ fmtTime(p.updated_at) }}</span>
                </li>
              </ul>
              <p v-else class="ua-empty">暂无</p>
            </div>
          </div>

          <div class="ua-modal__footer">
            <button class="btn-login" type="button" @click="closePortfolioModal()">关闭</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 用户详情弹窗（权限管理 → 点击用户名） -->
    <Teleport to="body">
      <div v-if="userDetailModal.open" class="ua-mask" @click.self="closeUserDetail()">
        <div class="ua-modal" role="dialog" aria-modal="true" aria-label="用户详情">
          <div class="ua-modal__header">
            <span class="ua-modal__title">{{ userDetailModal.email }}</span>
            <button class="ua-modal__close" type="button" @click="closeUserDetail()" aria-label="关闭">×</button>
          </div>

          <div v-if="userDetailModal.loading" class="ua-modal__loading">加载中…</div>

          <div v-else-if="userDetailModal.error" class="ua-modal__error">{{ userDetailModal.error }}</div>

          <div v-else class="ua-modal__body">
            <div class="ua-section">
              <div class="ua-section__title">基本信息</div>
              <ul class="ua-list ua-info">
                <li class="ua-item">
                  <span class="ua-item__name">注册时间</span>
                  <span class="ua-item__meta">{{ userDetailModal.registeredAt ? fmtTime(userDetailModal.registeredAt) : '—' }}</span>
                </li>
                <li class="ua-item">
                  <span class="ua-item__name">注册地区</span>
                  <span class="ua-item__meta">{{ userDetailModal.region || '—' }}</span>
                </li>
                <li class="ua-item">
                  <span class="ua-item__name">性别</span>
                  <span class="ua-item__meta">{{ userDetailModal.gender }}</span>
                </li>
                <li class="ua-item">
                  <span class="ua-item__name">年龄</span>
                  <span class="ua-item__meta">{{ userDetailModal.age }}</span>
                </li>
              </ul>
            </div>

            <div class="ua-section">
              <div class="ua-section__title">自建组合（{{ userDetailModal.portfolios.length }}）</div>
              <ul v-if="userDetailModal.portfolios.length" class="ua-list">
                <li v-for="(p, i) in userDetailModal.portfolios" :key="'pd-' + i" class="ua-item">
                  <span class="ua-item__name">{{ p.name }}</span>
                  <span class="ua-item__meta">{{ getFundCount(p) }} 只 · 更新 {{ fmtTime(p.updated_at) }}</span>
                </li>
              </ul>
              <p v-else class="ua-empty">暂无</p>
            </div>

            <p class="section-desc">注：性别、年龄未在注册流程中收集，故显示「未收集」；AI 组合仅保存在客户端，服务端不可见。</p>
          </div>

          <div class="ua-modal__footer">
            <button class="btn-login" type="button" @click="closeUserDetail()">关闭</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 未登录提示横幅 -->
    <div class="login-banner" v-if="!isLoggedIn">
      <div class="login-banner-text">
        <strong>数据库导出需管理员权限</strong>
        <span>导出文件存放于私有存储，不对外公开；须先注册登录并经管理员开通权限后方可下载。</span>
      </div>
      <button class="btn-login" @click="showLogin()">登录 / 注册</button>
    </div>

    <!-- 功能开放控制（仅主管理员可调） -->
    <div class="card" v-show="activeTab==='users'">
      <div class="card-title">功能开放控制</div>
      <p class="section-desc">
        当前登录账号：<strong>{{ user?.email || '未登录' }}</strong>　·　权限：<strong>{{ isSuperAdmin ? '可修改' : '只读' }}</strong>
      </p>
      <p class="section-desc">
        每个功能可设为三态：<strong>公开</strong>（展示且任何人可访问）、<strong>需权限</strong>（展示但需登录并申请权限后才能访问）、<strong>关闭</strong>（不展示、不可访问，且父级关闭会连带关闭全部子级）。
        仅主管理员 <strong>{{ adminEmail }}</strong> 可修改，其余授权账户仅可查看。
      </p>
      <div v-if="flagDiag" class="flag-diag" :class="flagDiag.ok ? 'flag-diag--ok' : 'flag-diag--err'" role="status">
        <strong>最近一次开关操作：{{ flagDiag.ok ? '成功' : '失败' }}</strong>
        <span>{{ flagDiag.text }}</span>
      </div>
      <div class="feature-tree-toolbar">
        <span class="feature-tree-hint">默认折叠：点 ▸ 展开下级，先看全貌再改开关</span>
        <button type="button" class="ft-bulk-btn" @click="expandAllFeatureNodes">全部展开</button>
        <button type="button" class="ft-bulk-btn" @click="collapseAllFeatureNodes">全部折叠</button>
      </div>
      <div class="feature-tree">
        <div v-for="lvl1 in featureTree" :key="lvl1.key" class="ft-node ft-lvl1">
          <div class="feature-flag-row">
            <button v-if="lvl1.children.length" type="button" class="ft-toggle"
              :aria-expanded="isFeatureExpanded(lvl1.key)" :aria-label="(isFeatureExpanded(lvl1.key) ? '收起 ' : '展开 ') + lvl1.label"
              @click="toggleFeatureNode(lvl1.key)">{{ isFeatureExpanded(lvl1.key) ? '▾' : '▸' }}</button>
            <div class="feature-flag-info">
              <div class="feature-flag-label">{{ lvl1.label }}<span class="ft-level">一级</span><span v-if="lvl1.children.length" class="ft-child-count">{{ lvl1.children.length }} 个二级</span></div>
              <div class="feature-flag-desc">{{ lvl1.desc }}</div>
            </div>
            <div class="ft-state" :class="{ 'ft-state--disabled': !isSuperAdmin }">
              <button type="button" :class="['ft-state__opt', { active: featureOpenRaw(lvl1.key) && !featureRestrictedRaw(lvl1.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl1.key" @click="setFeatureState(lvl1.key, 'open')">公开</button>
              <button type="button" :class="['ft-state__opt', { active: featureOpenRaw(lvl1.key) && featureRestrictedRaw(lvl1.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl1.key" @click="setFeatureState(lvl1.key, 'restricted')">需权限</button>
              <button type="button" :class="['ft-state__opt', { active: !featureOpenRaw(lvl1.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl1.key" @click="setFeatureState(lvl1.key, 'closed')">关闭</button>
            </div>
          </div>
          <!-- 二级 Tab（挂在该一级下） -->
          <div class="ft-children" v-if="lvl1.children.length && isFeatureExpanded(lvl1.key)">
            <div v-for="lvl2 in lvl1.children" :key="lvl2.key" class="ft-node">
              <div class="feature-flag-row">
                <button v-if="lvl2.children.length" type="button" class="ft-toggle"
                  :aria-expanded="isFeatureExpanded(lvl2.key)" :aria-label="(isFeatureExpanded(lvl2.key) ? '收起 ' : '展开 ') + lvl2.label"
                  @click="toggleFeatureNode(lvl2.key)">{{ isFeatureExpanded(lvl2.key) ? '▾' : '▸' }}</button>
                <div class="feature-flag-info">
                  <div class="feature-flag-label">{{ lvl2.label }}<span class="ft-level">二级</span><span v-if="lvl2.children.length" class="ft-child-count">{{ lvl2.children.length }} 个三级</span></div>
                  <div class="feature-flag-desc">{{ lvl2.desc }}</div>
                </div>
                <div class="ft-state" :class="{ 'ft-state--disabled': !isSuperAdmin }">
                  <button type="button" :class="['ft-state__opt', { active: featureOpenRaw(lvl2.key) && !featureRestrictedRaw(lvl2.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl2.key" @click="setFeatureState(lvl2.key, 'open')">公开</button>
                  <button type="button" :class="['ft-state__opt', { active: featureOpenRaw(lvl2.key) && featureRestrictedRaw(lvl2.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl2.key" @click="setFeatureState(lvl2.key, 'restricted')">需权限</button>
                  <button type="button" :class="['ft-state__opt', { active: !featureOpenRaw(lvl2.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl2.key" @click="setFeatureState(lvl2.key, 'closed')">关闭</button>
                </div>
              </div>
              <!-- 三级 Tab（挂在该二级下） -->
              <div class="ft-children" v-if="lvl2.children.length && isFeatureExpanded(lvl2.key)">
                <div v-for="lvl3 in lvl2.children" :key="lvl3.key" class="ft-node">
                  <div class="feature-flag-row">
                    <div class="feature-flag-info">
                      <div class="feature-flag-label">{{ lvl3.label }}<span class="ft-level">三级</span></div>
                      <div class="feature-flag-desc">{{ lvl3.desc }}</div>
                    </div>
                    <div class="ft-state" :class="{ 'ft-state--disabled': !isSuperAdmin }">
                      <button type="button" :class="['ft-state__opt', { active: featureOpenRaw(lvl3.key) && !featureRestrictedRaw(lvl3.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl3.key" @click="setFeatureState(lvl3.key, 'open')">公开</button>
                      <button type="button" :class="['ft-state__opt', { active: featureOpenRaw(lvl3.key) && featureRestrictedRaw(lvl3.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl3.key" @click="setFeatureState(lvl3.key, 'restricted')">需权限</button>
                      <button type="button" :class="['ft-state__opt', { active: !featureOpenRaw(lvl3.key) }]" :disabled="!isSuperAdmin || savingFlag === lvl3.key" @click="setFeatureState(lvl3.key, 'closed')">关闭</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p v-if="!isSuperAdmin" class="feature-flag-readonly">
        当前账户 {{ user?.email }} 为授权管理员但非主管理员，功能开关为只读。如需调整请联系主管理员 {{ adminEmail }}。
      </p>
    </div>

    <!-- 数据库表列表 -->
    <div class="card" v-show="activeTab==='download'">
      <div class="card-title">数据库表 ({{ visibleTables.length }} 张)</div>
      <table class="data-table">
        <thead>
          <tr>
            <th class="col-name">表名</th>
            <th class="col-desc">说明</th>
            <th class="col-rows">行数</th>
            <th class="col-size">大小</th>
            <th class="col-action">下载</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in visibleTables" :key="t.key">
            <td class="col-name">
              <code>{{ t.key }}</code>
            </td>
            <td class="col-desc">{{ t.desc }}</td>
            <td class="col-rows">{{ formatNum(t.rows) }}</td>
            <td class="col-size">{{ formatSizeMB(t.size) }}</td>
            <td class="col-action">
              <button
                v-if="canDownload"
                type="button"
                class="btn-download"
                :disabled="downloadingKey !== null"
                @click="downloadTable(t)"
              >
                {{ downloadingKey === t.key ? '下载中 ' + downloadPercent + '%' : '下载 Excel' }}
              </button>
              <span v-else class="text-muted">无下载权限</span>
            </td>
          </tr>
        </tbody>
      </table>
      
      <div class="table-footer">
        <p class="update-time" v-if="updateTime">
          数据更新时间：{{ updateTime }}
        </p>
        <p class="download-hint">
          全部导出文件存放于私有存储，仅「已注册登录 + 已开通管理员权限」的账户可下载，不对外公开。
        </p>
        <p class="download-error" v-if="downloadError">{{ downloadError }}</p>
      </div>
    </div>

    <!-- 评分方法论 -->
    <div class="card" v-show="activeTab==='scoring'">
      <div class="card-title">评分方法论 — 基金 V7 / 股票成长 v1 / 指数评分</div>
      <p class="section-desc">ALLFUND 当前对外提供三套相互独立的量化评分：基金「靠谱指数」（V7）、股票「靠谱成长」（v1）、指数「靠谱指数」（选品·指数 Tab）。三者数据源、公式、流水线均不共享，以下分节说明。</p>

      <!-- 第一步 -->
      <h2 class="method-step-title">第一步：原始数据采集</h2>
      <p>评分系统使用两类原始数据，分别来自不同的公开网络 API：</p>
      <table class="field-table">
        <thead><tr><th>数据类别</th><th>数据来源</th><th>字段</th><th>说明</th></tr></thead>
        <tbody>
          <tr>
            <td><strong>阶段收益率</strong></td>
            <td><code>FundGuideapi</code></td>
            <td>r0w / r1m / r3m / r6m / r1y / r2y / r3y / r5y</td>
            <td>公开网络直接返回的百分比收益率（如 12.35 表示 +12.35%），无需自行计算</td>
          </tr>
          <tr>
            <td><strong>风险指标</strong></td>
            <td><code>pingzhongdata</code></td>
            <td>dd1y~dd5y（最大回撤%）<br>sr1y~sr5y（夏普比率）</td>
            <td>从每日净值历史计算得出。回撤为负数（如 -15.23 表示最大回撤 15.23%），夏普为原始数值</td>
          </tr>
          <tr>
            <td><strong>风险指标补充</strong></td>
            <td><code>tsdata</code> (HTML 页面)</td>
            <td>sr1y~sr3y（夏普比率）<br>stddev1y~stddev3y（标准差）</td>
            <td>公开网络预计算的风险指标，补充 pingzhongdata 未覆盖的基金（如部分可转债/二级债基），优先级低于 pingzhongdata</td>
          </tr>
          <tr>
            <td><strong>货币基金收益率</strong></td>
            <td><code>rankhandler</code> (POST)</td>
            <td>f[9]=YTD / f[10]=近1年 / f[12]=近3年</td>
            <td>货币型基金使用独立的 rankhandler API（字段布局与 FundGuideapi 不同）</td>
          </tr>
        </tbody>
      </table>

      <!-- 第二步 -->
      <h2 class="method-step-title">第二步：单周期评分计算（k0w / k1m / k3m / k6m / k1 / k2 / k3 / k5）</h2>
      <p>将全市场每只基金的各项指标分别进行<strong>百分位排名</strong>，换算为 0~100 的得分：</p>

      <div class="formula-box">
        <div class="formula-title">百分位排名公式</div>
        <div class="formula-body">
          <strong>percentile = (1 − rank / (N − 1)) × 100</strong>
        </div>
        <div class="formula-note">
          其中 rank 为降序排序后的位置（rank=0 表示最优，rank=N−1 表示最差），N 为全市场有效基金数量。<br>
          最优基金得分 100，最差基金得分 0。
        </div>
      </div>

      <h3 class="method-subtitle">2.1 短周期评分（k0w / k1m / k3m / k6m）— 仅收益维度</h3>
      <p>短周期（1周/1月/3月/6月）缺乏可靠的风险指标（dd/sr），仅使用收益率排名：</p>
      <div class="formula-box">
        <div class="formula-body">
          <strong>k<sub>short</sub> = ret_percentile</strong>
        </div>
      </div>
      <p>即：按该周期收益率（r0w / r1m / r3m / r6m）在全市场中降序排名，直接转换为 0~100 得分。</p>

      <h3 class="method-subtitle">2.2 长周期评分（k1 / k2 / k3 / k5）— 三维度加权（V7 算法）</h3>
      <p>长周期（1年/2年/3年/5年）同时考虑收益、风险和风险调整后收益三个维度：</p>
      <div class="formula-box">
        <div class="formula-title">V7 长周期评分公式</div>
        <div class="formula-body">
          <strong>k<sub>long</sub> = 50% × ret_percentile + 25% × dd_percentile + 25% × sr_percentile</strong>
        </div>
        <div class="formula-note">
          各维度分别按全样本折算为 0~100 的百分位得分，然后加权合成。
        </div>
      </div>

      <div class="dimension-grid">
        <div class="dimension-card">
          <div class="dim-header">收益率维度 (50%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：该周期的阶段收益率（如 k1 用 r1y）<br>
            <strong>排序</strong>：收益率越高，排名越好（降序）<br>
            <strong>含义</strong>：衡量基金的绝对收益能力
          </div>
        </div>
        <div class="dimension-card">
          <div class="dim-header">最大回撤维度 (25%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：pingzhongdata 返回的 dd1y~dd5y（负数）<br>
            <strong>排序</strong>：回撤负数越大（越接近 0），排名越好（降序）<br>
            <strong>含义</strong>：衡量基金的下行风险控制能力<br>
            <strong>公式</strong>：<code>dd_max = −max(peak − nav<sub>i</sub>) / peak × 100</code>
          </div>
        </div>
        <div class="dimension-card">
          <div class="dim-header">夏普比率维度 (25%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：pingzhongdata 返回的 sr1y~sr5y<br>
            <strong>排序</strong>：夏普比率越高，排名越好（降序）<br>
            <strong>含义</strong>：衡量基金的风险调整后收益（每单位风险获得的超额收益）<br>
            <strong>公式</strong>：<code>Sharpe = (E[R<sub>daily</sub>] − R<sub>f</sub>) / σ<sub>daily</sub> × √250</code><br>
            <strong>无风险利率</strong>：R<sub>f</sub> = 2%（年化），即每日 0.02/250 = 0.00008
          </div>
        </div>
      </div>

      <!-- 第三步 -->
      <h2 class="method-step-title">第三步：综合评分 k_all — 多周期加权汇总</h2>
      <p>将 8 个周期的评分按权重合成一个综合评分，以中长周期（1~3 年）为主要权重来源：</p>

      <div class="formula-box">
        <div class="formula-title">k_all 加权公式</div>
        <div class="formula-body">
          <strong>k_all = (k0w×5 + k1m×5 + k3m×10 + k6m×15 + k1×20 + k2×20 + k3×15 + k5×10) / total_weight</strong>
        </div>
        <div class="formula-note">
          仅对 k_i > 0（有有效数据）的周期参与加权。若某周期数据缺失，该周期排除，剩余权重按比例重新归一化。<br>
          权重总和 = 5+5+10+15+20+20+15+10 = 100（权重天然归一化）。
        </div>
      </div>

      <table class="field-table">
        <thead><tr><th>周期评分</th><th>对应收益</th><th>权重</th><th>组合维度</th><th>说明</th></tr></thead>
        <tbody>
          <tr><td><code>k0w</code></td><td>近1周 (r0w)</td><td style="text-align:center">5%</td><td>收益</td><td>仅内部加权，不对外展示</td></tr>
          <tr><td><code>k1m</code></td><td>近1月 (r1m)</td><td style="text-align:center">5%</td><td>收益</td><td>仅内部加权，不对外展示</td></tr>
          <tr><td><code>k3m</code></td><td>近3月 (r3m)</td><td style="text-align:center">10%</td><td>收益</td><td>中线趋势</td></tr>
          <tr><td><code>k6m</code></td><td>近6月 (r6m)</td><td style="text-align:center">15%</td><td>收益</td><td>中长线趋势</td></tr>
          <tr><td><code>k1</code></td><td>近1年 (r1y)</td><td style="text-align:center"><strong>20%</strong></td><td>收益+回撤+夏普</td><td>核心长周期（权重最高）</td></tr>
          <tr><td><code>k2</code></td><td>近2年 (r2y)</td><td style="text-align:center"><strong>20%</strong></td><td>收益+回撤+夏普</td><td>核心长周期（权重最高）</td></tr>
          <tr><td><code>k3</code></td><td>近3年 (r3y)</td><td style="text-align:center">15%</td><td>收益+回撤+夏普</td><td>长周期稳定性</td></tr>
          <tr><td><code>k5</code></td><td>近5年 (r5y)</td><td style="text-align:center">10%</td><td>收益+回撤+夏普</td><td>超长周期稳定性</td></tr>
        </tbody>
      </table>

      <!-- 第四步 -->
      <h2 class="method-step-title">第四步：分值档位（score_grade）— 百分位分档</h2>
      <p>将全样本中有 k_all 的基金按得分从高到低排序，根据百分位分入四个档位：</p>

      <div class="formula-box">
        <div class="formula-title">百分位计算公式</div>
        <div class="formula-body">
          <strong>pct = (1 − rank / (N−1)) × 100</strong>
        </div>
      </div>

      <table class="field-table">
        <thead><tr><th>百分位范围</th><th>档位</th><th>区间标签</th><th>数量占比</th></tr></thead>
        <tbody>
          <tr><td>pct ≥ 80</td><td><span class="grade-badge grade-green">green</span></td><td style="color:#00703c;font-weight:700">前 20%</td><td>约 3,865 只 (18.7%)</td></tr>
          <tr><td>50 ≤ pct &lt; 80</td><td><span class="grade-badge grade-blue">blue</span></td><td style="color:#1d70b8;font-weight:700">20%~50%</td><td>约 5,798 只 (28.1%)</td></tr>
          <tr><td>0 &lt; pct &lt; 50</td><td><span class="grade-badge grade-orange">orange</span></td><td style="color:#d4351c;font-weight:700">后 50%</td><td>约 9,660 只 (46.8%)</td></tr>
          <tr><td>无 k_all</td><td><span class="grade-badge grade-gray">gray</span></td><td style="color:#6b7280;font-weight:700">无数据</td><td>约 1,354 只 (6.5%)</td></tr>
        </tbody>
      </table>
      <p class="formula-note">合规口径：本页为内部方法说明。不对外展示任何期间少于 3 个月的排序/档位结果——导出的数据文件与页面列表均已剔除低于 3 个月的周期列，相关周期仅参与综合评分内部加权。</p>

      <!-- 第五步：完整数据流 -->
      <h2 class="method-step-title">完整数据流</h2>
      <div class="flow-diagram">
        <div class="flow-row">
          <div class="flow-node">FundGuideapi<br><small>阶段收益率</small></div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">全市场<br>百分位排名</div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">8 周期评分<br>k0w~k5</div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">加权汇总<br>k_all</div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">百分位分档<br>score_grade</div>
        </div>
        <div class="flow-row flow-row-aux">
          <div class="flow-node flow-node-aux">pingzhongdata<br><small>回撤(dd) + 夏普(sr)</small></div>
          <div class="flow-arrow flow-arrow-up">↗</div>
          <div class="flow-node flow-node-aux">tsdata<br><small>夏普(sr) 补充</small></div>
          <div class="flow-arrow flow-arrow-up">↗</div>
          <div style="width:80px"></div>
          <div style="width:80px"></div>
          <div style="width:80px"></div>
        </div>
      </div>

      <h2 class="method-step-title">算法版本演进</h2>
      <table class="field-table">
        <thead><tr><th>版本</th><th>公式</th><th>说明</th></tr></thead>
        <tbody>
          <tr><td><strong>V5</strong> (旧)</td><td>k = 60%×ret + 30%×dd + 10%×sr</td><td>偏重收益，已废弃</td></tr>
          <tr><td><strong>V7</strong> (当前)</td><td>k = 50%×ret + 25%×dd + 25%×sr</td><td>收益与风险平衡，当前生产使用</td></tr>
        </tbody>
      </table>
      <p class="api-note" style="margin-top:var(--space-md)">📐 用户可在"评分"页面自定义收益/回撤/夏普/卡玛/信息比率/跟踪误差的权重，实时计算个性化评分。</p>

      <!-- 股票评分模型 -->
      <h2 class="method-step-title">附一：股票评分模型（靠谱成长 v1）— 独立于基金评分</h2>
      <p>股票评分用于「选品·股票」Tab，目标是筛选<strong>基本面高分成长股</strong>。它使用一套<strong>完全独立</strong>的五维公式，<strong>不复用</strong>基金的 V7 靠谱指数算法，覆盖沪深京港全市场（A 股 + 港股 + 北交所），当前覆盖约 9,067 只。</p>

      <div class="formula-box">
        <div class="formula-title">靠谱成长 v1 综合得分</div>
        <div class="formula-body">
          <strong>k_stock = 30% × 成长 + 25% × 质量 + 20% × 健康 + 15% × 估值 + 10% × 动量</strong>
        </div>
        <div class="formula-note">五个维度分别按全市场横截面折算为 0~100 的百分位得分后加权合成。</div>
      </div>

      <div class="dimension-grid">
        <div class="dimension-card">
          <div class="dim-header">成长维度 (30%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：营收 / 利润同比增速、复合增长率<br>
            <strong>含义</strong>：衡量企业业务扩张的速度与持续性
          </div>
        </div>
        <div class="dimension-card">
          <div class="dim-header">质量维度 (25%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：ROE / ROIC、毛利率、经营性现金流质量<br>
            <strong>含义</strong>：衡量盈利的真实质量与资本回报效率
          </div>
        </div>
        <div class="dimension-card">
          <div class="dim-header">健康维度 (20%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：资产负债率、流动性比率、偿债覆盖<br>
            <strong>含义</strong>：衡量财务稳健性与违约/清盘风险
          </div>
        </div>
        <div class="dimension-card">
          <div class="dim-header">估值维度 (15%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：PE / PB / PS 历史分位<br>
            <strong>含义</strong>：衡量当前定价的相对贵贱
          </div>
        </div>
        <div class="dimension-card">
          <div class="dim-header">动量维度 (10%)</div>
          <div class="dim-detail">
            <strong>数据</strong>：价格相对强度、中期趋势<br>
            <strong>含义</strong>：衡量市场认同度与趋势延续性
          </div>
        </div>
      </div>

      <h2 class="method-step-title">股票评分数据流与护栏</h2>
      <table class="field-table">
        <thead><tr><th>阶段</th><th>脚本 / 表</th><th>说明</th></tr></thead>
        <tbody>
          <tr><td>拉取</td><td><code>fetch_stock_scores.py</code></td><td>东方财富 <code>datacenter-web</code> 源；港股年报 + 中报均覆盖</td></tr>
          <tr><td>暂存</td><td><code>stock_scores_staging</code></td><td>写入过渡表，不对外暴露</td></tr>
          <tr><td>晋升</td><td><code>promote_stock_scores.py</code></td><td>护栏校验通过后原子切换至生产表 <code>stock_scores</code></td></tr>
        </tbody>
      </table>
      <p class="formula-note">护栏阈值：staging 有效条数 ≥ 5,000（A 股）/ 港股 ≥ 800，未达标则保留上一版本、不切换。前端进度以 0–100% 百分比展示（不显示 1/N 分式）。</p>

      <!-- 指数评分模型 -->
      <h2 class="method-step-title">附二：指数评分模型 — 选品·指数 Tab</h2>
      <p>指数评分用于「选品·指数」Tab，数据源为<strong>中证（csindex）</strong>——全市场广覆盖的权威指数源。指数按属性分入三个池：<strong>broad（宽基）/ sector（行业）/ fixed（固定收益·主题）</strong>，<strong>不同池的分数不可横向比较</strong>；<code>mktcap_total</code> ≠ <code>mktcap_weighted</code>。</p>

      <h2 class="method-step-title">指数评分三级流水线 + 护栏</h2>
      <div class="flow-diagram">
        <div class="flow-row">
          <div class="flow-node">fetch_index_raw.py<br><small>中证源</small></div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">index_scores_raw<br><small>L1 原始</small></div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">compute_index_scores.py<br><small>L2 不联网</small></div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">index_scores_staging</div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">promote_index_scores.py<br><small>L3 护栏</small></div>
          <div class="flow-arrow">→</div>
          <div class="flow-node">index_scores</div>
        </div>
      </div>
      <p class="formula-note"><code>setup_index_rpc.py</code> 建立 <code>index_scores_stats</code> / <code>index_scores_pool_total</code> 统计视图，供护栏与分页查询。</p>

      <table class="field-table">
        <thead><tr><th>护栏项</th><th>阈值</th><th>说明</th></tr></thead>
        <tbody>
          <tr><td>总条数</td><td style="text-align:center">≥ 60</td><td>晋升前指数总量下限</td></tr>
          <tr><td>k_all 非空率</td><td style="text-align:center">≥ 80%</td><td>有效评分占比</td></tr>
          <tr><td>PE 分位非空率</td><td style="text-align:center">≥ 90%</td><td>估值分位覆盖</td></tr>
          <tr><td>broad / sector 各</td><td style="text-align:center">≥ 3</td><td>两池至少各有 3 只，避免空池</td></tr>
        </tbody>
      </table>
      <p class="formula-note">WAF 限制：中证为 IP 级防火墙，云 CI 环境（GitHub / Azure）首请求即 403，本地非云 IP 才可通过，约 13 分钟恢复；请求间隔 &lt;1s 必触发、≥2s 安全。命中 WAF 时整批短路并保留上一版本（护栏兜底），生产表不更新、简报显示「跳过 / 限流兜底」。</p>
    </div>

    <!-- API 接口文档 -->
    <div class="card" v-show="activeTab==='intro'">
      <div class="card-title">数据接口文档</div>
      <p class="section-desc">以下是 本站 使用的所有外部数据接口，所有接口均来源于公开数据平台。</p>

      <!-- 调度中心 · 数据抓取 CI 清单 -->
      <h2 class="api-group-title">调度中心 · 数据抓取 CI 清单</h2>
      <p class="section-desc">
        网站所需的全部后台数据抓取，统一由 <strong>调度中心</strong>（<code>.github/workflows/data-center-orchestrator.yml</code>，北京时间每日 00:10 触发）编排。
        调度中心把 <strong>21 个写库任务</strong>串成一条 <strong>needs 串行链</strong>，并插入 4 个不写库的日期门控：<strong>上一个任务完整走完「抓取 → staging → 校验 → 写生产 → 后置刷新」后才开始下一个</strong>，不再依赖 cron 时间点错开，同一时刻只有一个任务写 Supabase，避免并发打满免费实例导致整库不可用。
        <strong>抓数铁律：所有覆盖型写入均为「抓取 → staging 中间表 → 校验 → 分批写生产」，校验不过绝不写生产。</strong>
        <strong>生产写入串行铁律：前一个任务的生产表写入（含物化视图/标签等后置刷新）未结束，后一个任务不得开始写生产。</strong>
        <strong>减负：fund_scores 写生产按每批 2000 个基础代码分批提交（可用 <code>--batch-size</code> 调整），不再一次性 2.8 万行长事务。</strong>
      </p>

      <h3 class="api-name">一、调度中心串行链（每日 00:10 起，严格排队执行）</h3>
      <table class="field-table">
        <thead><tr><th>#</th><th>数据 / 任务</th><th>数据源接口</th><th>抓取脚本</th><th>落地方式（staging→生产）</th></tr></thead>
        <tbody>
          <tr><td>①</td><td>基金核心评分（净值/收益/分类/风险）</td><td>天天基金 rankhandler、FundGuideapi、fundcode_search.js、pingzhongdata、fundf10 jbgk/tsdata、腾讯 gtimg</td><td><code>fetch_and_import_funds.py</code> 等</td><td>fund_scores_staging → 校验 → promote（刷 main 视图）</td></tr>
          <tr><td>②</td><td>板块涨跌幅 + 资金流</td><td>东财 ZTJJ <code>GetBKListByBKTypeNew</code> / <code>GetBKDetailInfoNew</code>、push2 clist 资金流</td><td><code>sync_tag_performance.py</code></td><td>抓取 → fund_tag_perf_staging → 校验 → 单事务切换</td></tr>
          <tr><td>③</td><td>股票全市场评分</td><td>东财 datacenter-web / push2his、新浪财经、腾讯 gu.qq.com</td><td><code>fetch_stock_scores.py</code></td><td>stock_scores_staging → 校验 → promote</td></tr>
          <tr><td>④</td><td>风格因子（股票/债券/大宗）</td><td>新浪财经 K 线、腾讯指数行情、macro_history</td><td><code>build_style_factors.py --to-staging / --promote</code></td><td>抓取 → style_factors_staging → 校验 → 单事务切换</td></tr>
          <tr><td>⑤</td><td>指数五维评分</td><td>东财 datacenter-web 成分接口、腾讯 gtimg、内部 stock_scores</td><td><code>fetch_index_raw.py</code> → <code>compute_index_scores.py</code></td><td>index_scores_raw → staging → 校验 → promote</td></tr>
          <tr><td>⑥</td><td>基金组合月度收益记录</td><td>内部 fund_scores（读近1月收益）</td><td><code>record_ai_pk_monthly_returns.py</code></td><td>append 历史表（PK 幂等，不覆盖）</td></tr>
          <tr><td>⑦</td><td>股票组合周度收益记录</td><td>内部 stock_scores</td><td><code>record_stock_pk_monthly_returns.py</code></td><td>append 历史表（PK 幂等，不覆盖）</td></tr>
          <tr><td>⑧</td><td>定投 PE 历史缓存</td><td>同源边缘函数 <code>/api/dtip-pe-sync</code>（7 指数全量 PE 日史）</td><td><code>dtip_pe_sync.py</code></td><td>增量 append（ON CONFLICT DO NOTHING）</td></tr>
          <tr><td>⑨</td><td>基金规模增长（上季/当季/增长%）</td><td>天天基金 pingzhongdata（主体合并口径）</td><td><code>refresh_fund_scale_growth.py</code></td><td>fund_scale_snapshot → 校验 → 分批 promote；增长率 = (当季−上季)/上季，权威三列在评分切换时以备份优先保护</td></tr>
          <tr><td>⑩</td><td>资产配置 + 季度评分（最重）</td><td>东财 fundf10 <code>FundArchivesDatas.aspx</code> / cyrjg / zcpz（gmbd 已停用）</td><td><code>fetch_fund_allocation.py</code> 等（8+8 分片，max-parallel 2）</td><td>fund_scores_staging → test 镜像 → 生产（COALESCE 保护）；刷 main 视图</td></tr>
          <tr><td>⑪</td><td>热门标签-基金映射</td><td>东财 ZTJJ 板块清单</td><td><code>tag_sync_daily.py</code></td><td>fund_tag_funds_staging → 校验 → 单事务落地（advisory lock）</td></tr>
          <tr><td>⑫</td><td>投顾产品每日更新</td><td>东财 WJLC GSRankList</td><td><code>fetch_tougu_products.py</code></td><td>每日，增量写库</td></tr>
          <tr><td>⑬</td><td>宏观历史日更</td><td>akshare==1.20.1（bond_zh_us_rate 等）</td><td><code>refresh_macro_history.py --to-staging / --promote</code></td><td>staging → 校验 → 增量 promote</td></tr>
          <tr><td>⑭</td><td>定投周投记录</td><td>同源 <code>/api/csi-pe</code>、新浪 K 线</td><td><code>dtip_weekly_commit.py</code></td><td>仅周一执行，append 定投流水</td></tr>
          <tr><td>⑮</td><td>股票 PK 每周重选</td><td>东财行情 + 百炼 / 火山方舟等 LLM</td><td><code>run_stock_pk_monthly.py</code></td><td>仅周一执行，staging → promote + 选股落库</td></tr>
          <tr><td>⑯</td><td>基金 AI 大 PK 月度调仓</td><td>内部 fund_scores + 百炼 / 火山方舟等 LLM</td><td><code>ai_pk_real.py</code></td><td>仅每月 1 号执行，调仓落库</td></tr>
          <tr><td>⑰</td><td>基金规模季度回刷</td><td>天天基金 pingzhongdata</td><td><code>backfill_fund_scale.py --resume</code></td><td>仅 2/5/8/11 月 1 号执行，全量幂等回刷</td></tr>
          <tr><td>⑱</td><td>资讯 SPA 聚合爬虫</td><td>搜狐等公开页面（Playwright）</td><td><code>news_spa_crawler.py</code></td><td>每日执行，内容增量落库</td></tr>
          <tr><td>⑲</td><td>投教内容聚合爬虫</td><td>投教站点公开页面（Playwright）</td><td><code>toujiao_crawler.py</code></td><td>每日执行，内容增量落库</td></tr>
          <tr><td>⑳</td><td>基金投资风格 F10</td><td>东财 fundf10 tsdata 页面</td><td><code>fetch_invest_style.py</code></td><td>每日增量补漏（--only-missing），main 视图由链尾统一刷新</td></tr>
          <tr><td>㉑</td><td>电影评分 Top1万</td><td>TMDB Discover API</td><td><code>fetch_tmdb_top_movies.py</code></td><td>每日执行（日期门控恒放行），staging → 校验 → 单事务切换；写独立 movie_ratings 表</td></tr>
          <tr><td>㉒</td><td>传媒研究看板</td><td>东财行情历史（沪深300 / 创业板指 / 传媒行业 + 申万二级五行业）、TapTap 预约榜、国家新闻出版署版号公示</td><td><code>fetch_media_dashboard.py</code></td><td>每日执行，按 sheet staging → 校验 → 生产 <code>media_dashboard</code>；控制页 / TapTap 预约榜 / 版号数量自动抓，其余需登录付费来源标注「无免费公开源」</td></tr>
        </tbody>
      </table>
      <p class="api-note">①②⑤⑨⑪⑬㉑ 为覆盖型写入，全部走 staging → 校验 → 生产三段式；⑥⑦⑧⑭ 为 append-only 历史记录表（主键幂等、不覆盖生产），故无需 staging。</p>
      <p class="api-note"><strong>每日化改造（v4.0.71，2026-11-29）：</strong>原周更/月更/季更任务由 4 个日期门控（monday / monthly / quarterly / sunday gate）按周一月一季初放行，现全部改为<strong>每日抓取</strong>（门控恒 <code>run=true</code>），把写库压力摊到每天，避免集中在同一天冲击免费实例。业务日期语义保持不变：定投仍记本周一（主键 <code>(index_code, trade_date)</code> 幂等跳过）、PK 仍按周/月期次、规模回刷 <code>--resume</code> 已抓的跳过，数据口径不变。投资风格改为每日增量补漏（<code>--only-missing</code>，只抓尚无风格的基金），不再每晚全量抓 1.5 万只。实战依据：2026-11-29 夜间 run 中投资风格全量抓 11516 只仅耗 40.5 分钟（每只 0.21 秒），真正的 6 小时黑洞是持有人回补分片 <code>holder-backfill</code> 跑满超时，与风格抓取本身无关。</p>

      <h3 class="api-name">二、独立调度任务（守护 / 不写 Supabase，不进串行链）</h3>
      <table class="field-table">
        <thead><tr><th>任务</th><th>调度时机</th><th>数据源接口</th><th>抓取脚本</th><th>说明</th></tr></thead>
        <tbody>
          <tr><td>DB 健康自愈</td><td>每 15 分钟</td><td>Supabase Management API（探活 / 重启）</td><td><code>supabase_healthcheck.py</code></td><td>守护任务，必须独立，连续异常才重启；排在被保护链里会失效</td></tr>
          <tr><td>主动 ETF PCF</td><td>交易日 08:30</td><td>上交所 query.sse.com.cn / 深交所报表 API</td><td><code>fetch_etf_pcf.py</code></td><td>写 pcf-data 独立分支，不写 Supabase</td></tr>
        </tbody>
      </table>
      <p class="api-note">其余所有数据抓取 CI 均已纳入调度中心串行链，各自独立 cron 已停用。任何写生产表的动作只能由调度中心执行：子 workflow 的手动 / 远程触发不会直接写库，而是由 <code>delegate-to-orchestrator</code> 自动转交调度中心（<code>only_task</code>=对应任务），按 needs 优先次序排队执行；调度中心自身还设有 <code>dispatch-queue-gate</code> 排队门，等待更早的调度中心 run 结束后才放行写库链，多个手动请求同时到达也不会并发写库。<code>from_orchestrator</code> 仅用于区分「调度中心回调」与「手动转交」，避免循环转交。</p>
      <p class="api-note"><strong>爬虫防护（2026-11-28）：</strong>上次挂库直接根因是 AhrefsBot 遍历分页。<code>/api/fs-count</code> 与 <code>/api/sb-proxy</code> 现在对 AhrefsBot / SemrushBot / MJ12bot / DotBot / Bytespider 等已知低价值 SEO 爬虫在边缘直接返回 403，不给回源机会；<code>/api/fs-count</code> 对相同筛选条件的总数缓存 5 分钟；<code>/api/sb-proxy</code> 对伪装 UA 的「大表深分页（offset≥4000）」按 IP 限流 20 次/分钟；<code>robots.txt</code> 同步声明禁止抓取。Googlebot / Bingbot / Baiduspider 正常放行。</p>
      <p class="api-note"><strong>二次盘点补强（v4.0.68）：</strong>再次挂库的根因是 AhrefsBot 会执行页面 JS，直接对 <code>*.supabase.co</code> 发起 <code>visitor_logs</code> 写入 / <code>feature_flags</code> / <code>get_visitor_count()</code>，这些请求不经过 <code>/api/*</code> 边缘函数，旧防护挡不到。现在前端在请求发出前对已知低价值 bot 短路返回空响应；同时 <code>/api/sb-proxy</code> 的 <code>__count=exact</code>（实测会触发 57014）按 IP 限流 8 次/分钟，<code>/api/fs-count</code> 按 IP 限流 30 次/分钟；<code>csi-pe</code> / <code>dtip-backtest</code> / <code>toujiao</code> / <code>news</code> / <code>wechat-publish</code> 五个直连 Supabase 的边缘函数统一加 bot 拦截、IP 限流、10 秒超时（无界翻页加 20 轮上限）；<code>toujiao</code> 的 company 参数限定为 102 个合法域名白名单，防止枚举绕过 CDN 缓存。所有限流的 Map 只淘汰过期键，不再全清，避免伪造转发头绕过。</p>
      <p class="api-note"><strong>物化视图统一收口（v4.0.69）：</strong><code>fund_scores_main</code> 是全量预计算的物化视图，重建会持强锁。旧实现每个写库任务都「顺手」刷一次（评分 2 次、规模 1 次、季度配置 1 次、标签 1 次、投资风格 9 次），每夜 5 次、周日约 14 次。现在刷新统一放到调度中心 <code>refresh-main-view</code> 链尾任务：全部写库任务完成后只重建一次；<code>apply_fund_tag_funds(p_from_staging, p_refresh_view)</code> 新增开关，夜里的任务一律传 <code>false</code>；规模/配置/投资风格脚本也都不再单独刷新。单任务模式仍会执行链尾刷新，保证主代码列表最终一致。</p>
      <p class="api-note"><strong>单写库节奏再收口（v4.0.72，2026-11-29）：</strong>审计确认调度中心 25 个业务 job 单 run 内由 <code>needs</code> 严格串行，21 个子 workflow 手动触发均转交排队；但 <code>refresh-main-view</code> 旧版未依赖 <code>invest-style</code> / <code>movie-ratings-weekly</code>，与两者形成真实并发窗口。现按「全局同时只能有一个写库任务」把这两个 job 重新纳入链尾 <code>needs</code>，MV 仍在所有生产写入完成后只刷一次；排队门的 GitHub API / jq 失败改为 fail-closed，不再因 <code>|| echo 0</code> 误判无在途 run。生产写入方式同步审计：<code>index_scores</code> 切换改为单事务 <code>BEGIN; TRUNCATE; INSERT; COMMIT</code>，消除空窗；<code>fund_tags</code> 从 TRUNCATE 全表重写改为按唯一键 <code>(name, tag_type)</code> UPSERT + 清理下线标签，不再每次全表清空。其余全量替换型表（stock_scores / style_factors / fund_tag_perf / tougu_products / fund_indices / movie_ratings）仍走 staging → 校验 → 切换，由调度中心串行约束，不在同夜并行。</p>
      <p class="api-note"><strong>持有人回补减负（v4.0.72）：</strong>硬证据：2026-11-28 run <code>46094976346</code> 的 <code>holder-backfill</code> 前两片各跑 129 分钟，后两片仅 22 秒；当前库内 9 列有 NULL 的行 11380 条，其中 gmbd 整组全 NULL 6909 条、cyrjg 整组全 NULL 3311 条。根因是 <code>--retry-null</code> 每晚把全部 NULL 行重抓，大量基金其实没有披露，重试 3 次也填不上，却仍每只打 6 次接口 + 退避。现改为按 <code>c</code> 哈希分 7 片，每天只处理 1/7（今日实测 1590 行 / gmbd 1243 组 / cyrjg 841 组），且只请求仍可能补齐的列组；写入只 UPDATE 本次抓到真值的列，不再用 NULL 覆盖已有正确值。job 超时从 180 分钟降到 90 分钟。</p>
      <p class="api-note"><strong>规模三列口径修正（v4.0.70）：</strong>「规模增长%」算法为 <code>(当季规模 − 上季规模) / 上季规模 × 100</code>（保留 2 位）。2026-11-29 发现的错值根因不是算法，而是评分切换脚本 <code>promote_staging.py</code> 把规模三列放进 <code>COALESCE(新值, 备份)</code> 回填：评分抓取脚本 staging 里也带 <code>fund_scale</code>，但是东财旧口径且明显滞后（实测 17.67 亿 vs 权威 24.27 亿），且不含上季/增长两列。切换后当季规模被 staging 旧值覆盖，而上季/增长两列因 staging 为 NULL 才从备份保住新值，三列口径被拆散，增长率自然对不上。现已改为规模三列<strong>备份优先</strong> <code>COALESCE(备份, 新值)</code>，权威值（独立规模流水线 <code>refresh_fund_scale_growth.py</code> 写入）在切换前生产表里，新基金备份缺失时才回退 staging 值。当时为让视图不被长任务拖住，曾把两个周任务从链尾 <code>needs</code> 中移除；后经实证「9 小时」是前置持有人回补超时所致，投资风格全量实测 11516 只仅 40.5 分钟，v4.0.72 已按全局单写库规则重新纳入链尾。</p>
      <p class="api-note"><strong>查询减压（v4.0.69）：</strong><code>/api/fs-count</code> 从最多 64 次 ×1000 行分页累加改为「1 行探针 + 倍增/二分」约 32 次 ×1 行，保留 5 分钟缓存、bot 403 与 IP 限流；基金指数页两路全表循环拉取（约 56 次请求 / 5.7 万行）改为服务端 RPC <code>get_fund_category_index(level)</code> 一次聚合（实测 290ms），口径与前端原等权平均一致；物化视图新增 <code>(t0,t1_tt)</code> 复合索引，分类筛选由 Seq Scan 变为 Index Scan。核心写库层统一设置服务端 <code>statement_timeout=660s</code>，客户端断开后服务端查询也会被终止。</p>
      <p class="api-note"><strong>分类兜底减负：</strong>四个静态源全不可用时，不再调用 <code>get_fund_categories()</code> 做 2.8 万行全表 GROUP BY（实测 57014），改为按 <code>c</code> 游标每批 2000 行读取并在前端聚合。</p>

      <h2 class="api-group-title">★ 优选数据接口速查（优先选用，状态实时更新）</h2>
      <p class="section-desc">下列接口为各功能域的<strong>成熟 / 首选</strong>数据源，新功能开发应优先复用，避免重复踩坑。状态含义：✅ 成熟稳定 · ⚠️ 受限需代理 · ❌ 当前不稳定。</p>
      <table class="field-table">
        <thead><tr><th>功能域</th><th>优选接口</th><th>状态</th><th>说明 / 备注</th></tr></thead>
        <tbody>
          <tr><td>基金基础 / 净值 / 分类</td><td>天天基金 fund.eastmoney.com（rankhandler / FundGuideapi / pingzhongdata）</td><td>✅ 成熟</td><td>CI 落地 fund_scores，稳定；分类以 t0 / t1_tt 为权威，不可漂移</td></tr>
          <tr><td>基金规模 / 基础信息（轻量）</td><td>东财移动端 <code>FundMNBasicInformation</code>（fundmobapi.eastmoney.com）</td><td>✅ 成熟</td><td>单只约 2KB / 180ms，返回 ENDNAV 净资产 + 份额 + 报告期 + 收益 + 风险指标。⚠️ ENDNAV 是单份额口径，本站 fund_scale 要的是份额合并规模（pingzhongdata 口径），直接用需先按主体汇总份额；当前仅登记备用，不改生产数值</td></tr>
          <tr><td>基金行情</td><td>东方财富 push2.eastmoney.com</td><td>✅ 成熟</td><td>CORS 直连，稳定</td></tr>
          <tr><td>股票行情 / 财务</td><td>东方财富 push2 / push2his</td><td>✅ 成熟</td><td>CORS 直连，secid 7/7 可用</td></tr>
          <tr><td>股票评分</td><td>stock_scores（落地表）</td><td>✅ 成熟</td><td>独立成长股公式，staging→promote 原子切换</td></tr>
          <tr><td>指数行情 / 价格 / 涨跌</td><td>东方财富 push2</td><td>✅ 成熟</td><td>与股票一致，首选；腾讯 gtimg 同源兜底</td></tr>
          <tr><td>指数估值 PE 历史</td><td>中证指数 csindex（经 /api/csi-pe 边缘函数）</td><td>⚠️ 受限→代理</td><td>云 CI / 前端不可直连（WAF 403），必须走海外边缘函数代取；7 目标指数全 200</td></tr>
          <tr><td>指数成分股（五维评分原料）</td><td>东方财富 datacenter-web 成分接口</td><td>❌ 不稳定</td><td>云 CI IP 被 WAF / 不可达，是当前指数评分流水线卡点（停滞 trade_date=20261008）</td></tr>
          <tr><td>指数估值补充</td><td>蛋卷 danjuan index_eva/dj</td><td>⚠️ 仅 3/7</td><td>沪深300 / 中证500 / 中证1000，不作主源；需 /api/danjuan-eva 代理</td></tr>
            <tr><td>宏观 / 策略 / 风格因子</td><td>macro_history（落地表）</td><td>✅ 合理落地</td><td>被 SignalPage 图表、build_style_factors、fetch_jqr_indicators 共用，后端计算须落地，非浪费</td></tr>
            <tr><td>QDII 全量名单</td><td>天天基金 fundcode_search.js（主列表）+ pingzhongdata（逐只）</td><td>✅ 成熟</td><td>东财批量排行对 QDII 取数被砍，QDII 名单改由 fundcode_search.js 主列表取（约 742 只），逐只 pingzhongdata 取净值/收益</td></tr>
          <tr><td>基金经理图鉴</td><td>东方财富 FundDataPortfolio_Interface（经 /api/fund-managers 边缘函数）</td><td>✅ 成熟</td><td>在线拉取不落库；覆盖全部/股票型/混合型/债券型/收益型，10 维度筛选；带 Referer+UA 代取</td></tr>
          </tbody>
      </table>

      <!-- 天天基金 API -->
      <h2 class="api-group-title">一、天天基金 API</h2>

      <!-- rankhandler -->
      <div class="api-item">
        <h3 class="api-name">1. rankhandler — 基金排行接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fund.eastmoney.com/data/rankhandler.aspx</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（普通排行）/ POST（货币基金排行）</td></tr>
          <tr><td class="meta-label">用途</td><td>获取基金按指定指标排序的列表，支持普通基金和货币基金两种模式</td></tr>
        </table>
        <p class="api-subtitle">GET 请求参数（普通基金排行）</p>
        <table class="field-table">
          <thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>op</code></td><td>string</td><td>是</td><td>操作类型：<code>ph</code>（排行）</td></tr>
            <tr><td><code>dt</code></td><td>string</td><td>是</td><td>数据类型：<code>kf</code>（开放式基金）</td></tr>
            <tr><td><code>ft</code></td><td>string</td><td>否</td><td>基金类型：<code>all</code>（全部）/ <code>gp</code>（股票）/ <code>zq</code>（债券）/ <code>hh</code>（混合）/ <code>qdii</code> / <code>fof</code></td></tr>
            <tr><td><code>sc</code></td><td>string</td><td>否</td><td>排序指标：<code>1nzf</code>（近1年涨幅）/ <code>3nzf</code>（近3年涨幅）/ <code>6yzf</code>（近6月）/ <code>jnzf</code>（今年以来）/ <code>dm</code>（最大回撤）/ <code>rf</code>（日涨幅）</td></tr>
            <tr><td><code>st</code></td><td>string</td><td>否</td><td>排序方向：<code>desc</code>（降序）/ <code>asc</code>（升序）</td></tr>
            <tr><td><code>pi</code></td><td>int</td><td>否</td><td>页码（默认1）</td></tr>
            <tr><td><code>pn</code></td><td>int</td><td>否</td><td>每页条数（默认10）</td></tr>
            <tr><td><code>zf</code></td><td>string</td><td>否</td><td>固定 <code>diy</code></td></tr>
            <tr><td><code>rs</code></td><td>string</td><td>否</td><td>留空</td></tr>
            <tr><td><code>gs</code></td><td>string</td><td>否</td><td>固定 <code>0</code></td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">POST 请求 Body 参数（货币基金排行）</p>
        <table class="field-table">
          <thead><tr><th>参数</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>op</code></td><td>string</td><td>固定 <code>ph</code></td></tr>
            <tr><td><code>dt</code></td><td>string</td><td>固定 <code>hb</code></td></tr>
            <tr><td><code>ft</code></td><td>string</td><td>固定 <code>hb</code></td></tr>
            <tr><td><code>sc</code></td><td>string</td><td>排序指标：<code>1nzf</code>（近1年涨幅）/ <code>6yzf</code>（近6月）</td></tr>
            <tr><td><code>st</code></td><td>string</td><td><code>desc</code> / <code>asc</code></td></tr>
            <tr><td><code>pi</code></td><td>int</td><td>页码</td></tr>
            <tr><td><code>pn</code></td><td>int</td><td>每页条数（建议5000）</td></tr>
            <tr><td><code>rs</code></td><td>string</td><td>留空</td></tr>
            <tr><td><code>gs</code></td><td>string</td><td>固定 <code>0</code></td></tr>
            <tr><td><code>zf</code></td><td>string</td><td>固定 <code>diy</code></td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">返回字段（datas 数组中每条数据用 | 分隔）</p>
        <table class="field-table">
          <thead><tr><th>索引</th><th>字段</th><th>说明</th><th>示例</th></tr></thead>
          <tbody>
            <tr><td>f[0]</td><td>基金代码</td><td>6位数字代码</td><td>000330</td></tr>
            <tr><td>f[1]</td><td>基金名称</td><td>完整名称</td><td>汇添富现金宝货币A</td></tr>
            <tr><td>f[2]</td><td>拼音简写</td><td>名称简拼</td><td>HTFXJBVOBA</td></tr>
            <tr><td>f[3]</td><td>基金类型</td><td>分类标签</td><td>货币型</td></tr>
            <tr><td>f[4]</td><td>万份收益</td><td>仅货币基金有值</td><td>0.2668</td></tr>
            <tr><td>f[5]</td><td>七日年化(%)</td><td>仅货币基金</td><td>0.911</td></tr>
            <tr><td>f[6]</td><td>近1周(%)</td><td>◀ 货币基金收益率从此开始</td><td>0.02</td></tr>
            <tr><td>f[7]</td><td>近1月(%)</td><td></td><td>0.08</td></tr>
            <tr><td>f[8]</td><td>近3月(%)</td><td></td><td>0.25</td></tr>
            <tr><td>f[9]</td><td>近6月/今年来(%)</td><td></td><td>0.51</td></tr>
            <tr><td>f[10]</td><td>近1年(%)</td><td></td><td>1.06</td></tr>
            <tr><td>f[11]</td><td>近2年(%)</td><td></td><td>2.48</td></tr>
            <tr><td>f[12]</td><td>近3年(%)</td><td></td><td>4.38</td></tr>
            <tr><td>f[13]</td><td>成立以来(%)</td><td></td><td>68.52</td></tr>
            <tr><td>f[14]</td><td>日期</td><td>净值日期</td><td>2025-06-27</td></tr>
            <tr><td>f[15]</td><td>净值/万份收益</td><td>数值</td><td>—</td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">返回元数据</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>allRecords</code></td><td>int</td><td>总记录数</td></tr>
            <tr><td><code>allPages</code></td><td>int</td><td>总页数</td></tr>
            <tr><td><code>datas</code></td><td>string[]</td><td>数据数组（每项为 | 分隔字符串）</td></tr>
            <tr><td><code>datacount</code></td><td>int</td><td>数据条数</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 货币型基金（ft=hb）必须使用 POST 方式请求，与 FundGuideapi 不通用。</p>
      </div>

      <!-- FundGuideapi -->
      <div class="api-item">
        <h3 class="api-name">2. FundGuideapi — 基金分类/排行接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fund.eastmoney.com/data/FundGuideapi.aspx</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>按分类获取基金列表，支持5大类型（股票/债券/混合/QDII/FOF）的分类标签和基本收益数据</td></tr>
        </table>
        <p class="api-subtitle">请求参数</p>
        <table class="field-table">
          <thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>dt</code></td><td>string</td><td>是</td><td>固定 <code>0</code></td></tr>
            <tr><td><code>ft</code></td><td>string</td><td>是</td><td>基金类型：<code>gp</code>（股票型）/ <code>zq</code>（债券型）/ <code>hh</code>（混合型）/ <code>qdii</code> / <code>fof</code></td></tr>
            <tr><td><code>sc</code></td><td>string</td><td>否</td><td>排序指标：<code>3nzf</code>（近3年）/ <code>1nzf</code>（近1年）/ <code>6yzf</code>（近6月）/ <code>jnzf</code>（今年来）</td></tr>
            <tr><td><code>st</code></td><td>string</td><td>否</td><td>排序方向：<code>desc</code> / <code>asc</code></td></tr>
            <tr><td><code>pi</code></td><td>int</td><td>否</td><td>页码</td></tr>
            <tr><td><code>pn</code></td><td>int</td><td>否</td><td>每页条数（建议5000）</td></tr>
            <tr><td><code>sh</code></td><td>string</td><td>否</td><td>固定 <code>list</code>（列表模式，返回完整字段）</td></tr>
            <tr><td><code>zf</code></td><td>string</td><td>否</td><td>固定 <code>diy</code></td></tr>
            <tr><td><code>sd</code></td><td>string</td><td>否</td><td>起始日期</td></tr>
            <tr><td><code>ed</code></td><td>string</td><td>否</td><td>截止日期</td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">返回字段（datas 数组中每条数据用 | 分隔）</p>
        <table class="field-table">
          <thead><tr><th>索引</th><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td>f[0]</td><td>基金代码</td><td>6位数字代码</td></tr>
            <tr><td>f[1]</td><td>基金名称</td><td>完整名称</td></tr>
            <tr><td>f[2]</td><td>拼音简写</td><td>名称简拼</td></tr>
            <tr><td>f[3]</td><td>基金类型(t2)</td><td>完整分类标签，如"债券型-混合一级"、"混合型-偏股"</td></tr>
            <tr><td>f[4]</td><td>今年来(%)</td><td>YTD 收益率</td></tr>
            <tr><td>f[5]</td><td>近1周(%)</td><td></td></tr>
            <tr><td>f[6]</td><td>近1月(%)</td><td></td></tr>
            <tr><td>f[7]</td><td>近3月(%)</td><td></td></tr>
            <tr><td>f[8]</td><td>近6月(%)</td><td></td></tr>
            <tr><td>f[9]</td><td>近1年(%)</td><td></td></tr>
            <tr><td>f[10]</td><td>近2年(%)</td><td></td></tr>
            <tr><td>f[11]</td><td>近3年(%)</td><td></td></tr>
            <tr><td>f[12]</td><td>近5年(%)</td><td></td></tr>
            <tr><td>f[13]</td><td>成立以来(%)</td><td></td></tr>
            <tr><td>f[14]</td><td>手续费</td><td></td></tr>
            <tr><td>f[15]</td><td>净值日期</td><td>YYYY-MM-DD</td></tr>
            <tr><td>f[16]</td><td>单位净值</td><td></td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ FundGuideapi 不支持货币型（ft=hb），货币基金需单独使用 rankhandler POST 方式拉取。</p>
      </div>

      <!-- pingzhongdata -->
      <div class="api-item">
        <h3 class="api-name">3. pingzhongdata — 基金净值/风险指标数据接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>http://fund.eastmoney.com/pingzhongdata/{基金代码}.js</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>获取单只基金的历史净值趋势、累计净值、资产配置、基金经理信息、风险指标等</td></tr>
        </table>
        <p class="api-subtitle">返回的 JS 变量（实测可解析字段，2026-10-19 校验）</p>
        <table class="field-table">
          <thead><tr><th>变量名</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>var fS_name</code></td><td>string</td><td>基金名称（如「华夏成长混合」）</td></tr>
            <tr><td><code>var syl_1y</code></td><td>string</td><td>近1月收益率(%)</td></tr>
            <tr><td><code>var syl_3y</code></td><td>string</td><td>近3月收益率(%)</td></tr>
            <tr><td><code>var syl_6y</code></td><td>string</td><td>近6月收益率(%)</td></tr>
            <tr><td><code>var syl_1n</code></td><td>string</td><td>近1年收益率(%)</td></tr>
            <tr><td><code>Data_netWorthTrend</code></td><td>列表</td><td>每日单位净值 [{x:ts, y:nav, equityReturn, unitMoney}]（ts 毫秒时间戳）</td></tr>
            <tr><td><code>Data_ACWorthTrend</code></td><td>列表</td><td>累计复权净值全历史 <b>[[ts, val], ...]</b>（二维数组，ts 毫秒时间戳、val 累计复权净值；<b>非对象数组</b>）</td></tr>
            <tr><td><code>Data_assetAllocation</code></td><td>列表</td><td>资产配置（净资产 = gpsz）</td></tr>
            <tr><td><code>Data_currentFundManager</code></td><td>列表</td><td>基金经理信息（姓名、任职日期）</td></tr>
            <tr><td><code>Data_buySedemption</code></td><td>列表</td><td>申购赎回状态</td></tr>
            <tr><td><code>Data_millionCopiesIncome</code></td><td>列表</td><td>万份收益（货币基金专用）</td></tr>
            <tr><td><code>Data_sevenDaysYearIncome</code></td><td>列表</td><td>七日年化（货币基金专用）</td></tr>
            <tr><td><code>Data_fluctuationScale</code></td><td>JSON</td><td>最大回撤（近1年/2年/3年/5年 dd1y/dd2y/dd3y/dd5y，负数%）</td></tr>
            <tr><td><code>Data_sharpeRatio</code></td><td>JSON</td><td>夏普比率（近1年/2年/3年/5年 sr1y/sr2y/sr3y/sr5y）</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 实测（2026-10-19，以 118001 / 027766 / 008751 等验证）：该接口<b>不返回</b> <code>Data_fundYear</code>（年度收益率）与 <code>Data_quarter</code>（季度涨跌幅）——许多旧文档误列此二项，实际响应里不存在。可用的高频收益字段为 <code>syl_1y/syl_3y/syl_6y/syl_1n</code>（近1月/近3月/近6月/近1年）；更长周期（近2年/3年/5年/年初至今）须由 <code>Data_ACWorthTrend</code> 累计复权净值全历史<b>反算</b>：<code>(最新val / N天前val − 1) × 100</code>（2年=730天、3年=1095天、5年=1825天、YTD=年初至今）。</p>
        <p class="api-note">📌 <strong>QDII 全量取数（2026-10-19 起）</strong>：东财批量排行接口(FundGuideapi/rankhandler)对 QDII 取数范围被砍（现仅吐约 115 只，生产历史 399 只、主列表全量 742 只），导致 staging QDII 严重不足。现改为：先以 <code>fundcode_search.js</code> 全量主列表取 QDII 代码+类型（见第十组第 19 项），再对每只走 <code>pingzhongdata</code> 取净值/收益，覆盖不丢、口径统一。故本站 QDII 数据<b>全部且唯一</b>来自 pingzhongdata，不再混合 FundGuideapi。</p>
      </div>

      <!-- F10 页面 -->
      <div class="api-item">
        <h3 class="api-name">4. fundf10 — 基金基本信息页面</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fundf10.eastmoney.com/jbgk_{基金代码}.html</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">返回</td><td>HTML</td></tr>
          <tr><td class="meta-label">提取数据</td><td>基金经理(fund_manager)、管理人/公司名(company)、一级分类+二级分类(t0/t1)、净值规模(fund_scale)、份额规模(share_scale)、管理费率(manage_fee)、托管费率(custody_fee)、销售服务费率(sale_fee)、成立日期(found_date) — 通过正则表达式解析 HTML 表格</td></tr>
        </table>
      </div>

      <!-- pingzhongdata 规模 -->
      <div class="api-item">
        <h3 class="api-name">4a. pingzhongdata — 基金主体合并规模（新增）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fund.eastmoney.com/pingzhongdata/{裸基金代码}.js</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">返回</td><td>JS（内含 JSON 变量）</td></tr>
          <tr><td class="meta-label">提取数据</td><td>非货币：<code>Data_assetAllocation.series[净资产]</code>（已是主体合并口径，A/B/C/D/E/F/I/O/R/T/U/Y 等份额不再相加）；货币：<code>Data_fluctuationScale.series[].y</code>（单份额规模，按主体求和）。产出 <code>fund_scale</code>（当季）、<code>fund_scale_prev</code>（上季）、<code>fund_scale_growth</code>（增长%，2 位小数）</td></tr>
        </table>
      </div>

      <!-- FundMNBasicInformation 轻量规模接口 -->
      <div class="api-item">
        <h3 class="api-name">4b. FundMNBasicInformation — 基金规模/基础信息轻量接口（大文件下载的替代）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fundmobapi.eastmoney.com/FundMNewApi/FundMNBasicInformation?FCODE={裸基金代码}&amp;deviceid=1&amp;plat=Android&amp;product=EFund&amp;version=1</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（返回 JSON，<code>Datas</code> 对象）</td></tr>
          <tr><td class="meta-label">返回体积</td><td>单只约 <strong>2KB</strong>（对比 pingzhongdata 单只 156KB～749KB、平均约 400KB）</td></tr>
          <tr><td class="meta-label">用途</td><td>一次请求直接拿到基金净资产/份额/报告期 + 收益 + 净值 + 经理/公司 + 风险指标，用于替代「下载整个 pingzhongdata 大文件只取一个净资产末点」的重型抓取；季度规模回刷可据此从「8.8GB / 70 分钟」降到几十 MB / 数分钟</td></tr>
          <tr><td class="meta-label">关键字段</td><td><code>ENDNAV</code> 基金净资产（元，÷1e8 得亿元）、<code>FEGM</code> 基金份额、<code>FEGMRQ</code> 净资产对应报告期（如 2026-09-30）、<code>FSRQ</code> 净值日期、<code>DWJZ</code> 单位净值、<code>SYL_1N/2N/3N</code> 近1/2/3年收益、<code>SYL_JN</code> 今年来、<code>JJJL</code> 基金经理、<code>JJGS</code> 基金公司、<code>SHARP1/MAXRETRA1/STDDEV1</code> 夏普/最大回撤/标准差（近1年）</td></tr>
          <tr><td class="meta-label">性能实测</td><td>单只 155～184ms、约 2KB。6 并发 + 200ms 全局限流 ≈ 4.9 只/秒；20 并发 + 去掉全局锁 ≈ <strong>94.9 只/秒</strong>（约 20 倍）。注意：仅加并发不改全局限流锁不会提速（限流锁是瓶颈）</td></tr>
          <tr><td class="meta-label">口径提醒</td><td>⚠️ <code>ENDNAV</code> / <code>FEGM</code> 是<strong>单份额</strong>口径：010377（A）ENDNAV=19.09 亿、010378（C）=7.15 亿，两者相加 26.24 亿才等于现库 <code>fund_scale</code>（pingzhongdata <code>Data_assetAllocation</code> 净资产末点，主体合并值 26.2381）。本站需要的是<strong>份额合并规模</strong>，不能直接用单只 ENDNAV 替换。本接口单请求只接受一个 FCODE、不返回同主体份额列表，<code>FundMNRank</code> 的 ENDNAV 同为单份额；若要取合并规模须先拿到同主体全部份额代码再求和。切换前本接口仅作登记/备用，不改动生产脚本与线上数值</td></tr>
        </table>
        <p class="api-subtitle">全部返回字段（共 111 项，2026-12-18 实测）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td><code>FCODE</code></td><td>基金代码（裸码，无 .OF）</td></tr>
            <tr><td><code>SHORTNAME</code></td><td>基金简称</td></tr>
            <tr><td><code>FTYPE</code></td><td>基金类型（一级-二级，如 混合型-偏股）</td></tr>
            <tr><td><code>FUNDTYPE</code></td><td>基金类型代码（002=混合型等）</td></tr>
            <tr><td><code>FEATURE</code></td><td>基金特征标签代码（逗号分隔）</td></tr>
            <tr><td><code>BFUNDTYPE</code></td><td>基础基金类型代码</td></tr>
            <tr><td><code>PLTDATE</code></td><td>平台日期（通常 --）</td></tr>
            <tr><td><code>ISEXCHG</code></td><td>是否场内基金（0=否）</td></tr>
            <tr><td><code>FSRQ</code></td><td>净值日期（如 2026-12-17）</td></tr>
            <tr><td><code>RZDF</code></td><td>日涨跌幅（%）</td></tr>
            <tr><td><code>DWJZ</code></td><td>单位净值</td></tr>
            <tr><td><code>ESTDIFF</code></td><td>估算偏差</td></tr>
            <tr><td><code>SYI</code></td><td>累计净值（部分基金=单位净值）</td></tr>
            <tr><td><code>LJJZ</code></td><td>累计净值</td></tr>
            <tr><td><code>FTYI</code></td><td>近1年以外收益（通常 --）</td></tr>
            <tr><td><code>TEYI</code></td><td>特定区间收益（通常 --）</td></tr>
            <tr><td><code>TFYI</code></td><td>特定区间收益（通常 --）</td></tr>
            <tr><td><code>SYL_Z</code></td><td>近1周收益（%）</td></tr>
            <tr><td><code>SYL_Y</code></td><td>近1月收益（%）</td></tr>
            <tr><td><code>SYL_3Y</code></td><td>近3月收益（%）</td></tr>
            <tr><td><code>SYL_6Y</code></td><td>近6月收益（%）</td></tr>
            <tr><td><code>SYL_1N</code></td><td>近1年收益（%）</td></tr>
            <tr><td><code>SYL_2N</code></td><td>近2年收益（%）</td></tr>
            <tr><td><code>SYL_3N</code></td><td>近3年收益（%）</td></tr>
            <tr><td><code>SYL_JN</code></td><td>今年来收益（%）</td></tr>
            <tr><td><code>SYL_LN</code></td><td>成立以来收益（%）</td></tr>
            <tr><td><code>SGZT</code></td><td>申购状态（开放申购/限大额/暂停申购等）</td></tr>
            <tr><td><code>SGZTMARK</code></td><td>申购状态说明（限大额时的上限描述）</td></tr>
            <tr><td><code>SHZT</code></td><td>赎回状态</td></tr>
            <tr><td><code>DUEDATE</code></td><td>封闭期到期日</td></tr>
            <tr><td><code>PRSVPERIOD</code></td><td>封闭期</td></tr>
            <tr><td><code>SOURCERATE</code></td><td>原费率（申购）</td></tr>
            <tr><td><code>RATE</code></td><td>现费率（打折后申购费率）</td></tr>
            <tr><td><code>MINSG</code></td><td>最小申购金额（元）</td></tr>
            <tr><td><code>MAXSG</code></td><td>最大申购金额（元）</td></tr>
            <tr><td><code>ISSBDATE</code></td><td>开始申购日期时间</td></tr>
            <tr><td><code>ISSEDATE</code></td><td>结束申购日期时间</td></tr>
            <tr><td><code>SUBSCRIBETIME</code></td><td>接口查询时间戳</td></tr>
            <tr><td><code>RISKLEVEL</code></td><td>风险等级（1-5）</td></tr>
            <tr><td><code>FEGM</code></td><td>基金份额（份，单份额口径）</td></tr>
            <tr><td><code>ENDNAV</code></td><td>基金净资产（元，单份额口径；÷1e8=亿元）</td></tr>
            <tr><td><code>RLEVEL_SZ</code></td><td>风险等级补充（-- 表示无）</td></tr>
            <tr><td><code>JJGS</code></td><td>基金公司</td></tr>
            <tr><td><code>JJGSID</code></td><td>基金公司ID</td></tr>
            <tr><td><code>JJJL</code></td><td>基金经理（多人逗号分隔）</td></tr>
            <tr><td><code>FUNDINVEST</code></td><td>前十大重仓股/债券名称（逗号分隔）</td></tr>
            <tr><td><code>FUNDBONUS</code></td><td>基金分红信息（对象或 null）</td></tr>
            <tr><td><code>ISHAREBONUS</code></td><td>是否有份额分红</td></tr>
            <tr><td><code>FUNDTYPESE</code></td><td>基金类型细分（通常 null）</td></tr>
            <tr><td><code>FUNDSUBJECTLIST</code></td><td>基金主题板块列表（对象数组）</td></tr>
            <tr><td><code>FundSubjectURL</code></td><td>基金主题页链接</td></tr>
            <tr><td><code>MINRG</code></td><td>最小赎回份额</td></tr>
            <tr><td><code>SSBCFMDATA</code></td><td>申购确认天数标记</td></tr>
            <tr><td><code>RDMCFMDATA</code></td><td>赎回确认天数标记</td></tr>
            <tr><td><code>DRAWCFMDATA</code></td><td>赎回到账天数标记</td></tr>
            <tr><td><code>TSRQ</code></td><td>定投日期（通常 --）</td></tr>
            <tr><td><code>TTYPENAME</code></td><td>主题行业名称（指数基金有值，如 食品饮料）</td></tr>
            <tr><td><code>TTYPE</code></td><td>主题行业代码（如 801120）</td></tr>
            <tr><td><code>BAGTYPE</code></td><td>包装类型（0=普通）</td></tr>
            <tr><td><code>CASHBUY</code></td><td>是否支持现金购买（1=是）</td></tr>
            <tr><td><code>SALETOCASH</code></td><td>是否支持卖出到现金</td></tr>
            <tr><td><code>STKTOCASH</code></td><td>是否支持股票转现金</td></tr>
            <tr><td><code>STKEXCHG</code></td><td>是否支持场内交易</td></tr>
            <tr><td><code>BUY</code></td><td>是否可购买（布尔）</td></tr>
            <tr><td><code>ISSALES</code></td><td>是否正在销售</td></tr>
            <tr><td><code>MINDT</code></td><td>定投最小金额</td></tr>
            <tr><td><code>DTZT</code></td><td>定投状态标记</td></tr>
            <tr><td><code>REALSGCODE</code></td><td>实际申购代码</td></tr>
            <tr><td><code>QDTCODE</code></td><td>前端代码</td></tr>
            <tr><td><code>BACKCODE</code></td><td>后端代码</td></tr>
            <tr><td><code>ISNEW</code></td><td>是否新发（通常 --）</td></tr>
            <tr><td><code>ISFNEW</code></td><td>是否首发（0=否）</td></tr>
            <tr><td><code>ISNEWSH</code></td><td>是否新发份额</td></tr>
            <tr><td><code>OPENTYPE</code></td><td>开放类型</td></tr>
            <tr><td><code>KFR</code></td><td>客服相关信息</td></tr>
            <tr><td><code>CYCLE</code></td><td>运作周期</td></tr>
            <tr><td><code>_estabdate</code></td><td>成立日期（下划线前缀版本）</td></tr>
            <tr><td><code>ESTABDATE</code></td><td>成立日期</td></tr>
            <tr><td><code>OPESTART</code></td><td>开放起始日</td></tr>
            <tr><td><code>OPEEND</code></td><td>开放结束日</td></tr>
            <tr><td><code>OPEYIELD</code></td><td>运作期收益率</td></tr>
            <tr><td><code>FIXINCOME</code></td><td>固定收益标记</td></tr>
            <tr><td><code>APPOINTMENT</code></td><td>预约信息</td></tr>
            <tr><td><code>APPOINTMENTURL</code></td><td>预约链接</td></tr>
            <tr><td><code>ISABNORMAL</code></td><td>是否异常（0=正常）</td></tr>
            <tr><td><code>YZBA</code></td><td>赎回到账时间描述（如 7个交易日左右）</td></tr>
            <tr><td><code>FBYZQ</code></td><td>分红到账周期描述（如 一般3个月内）</td></tr>
            <tr><td><code>KFSGSH</code></td><td>客服说明（如 基金公司公告为准）</td></tr>
            <tr><td><code>ABNORMALDATE</code></td><td>异常日期</td></tr>
            <tr><td><code>IPESTART1</code></td><td>预估收益起日</td></tr>
            <tr><td><code>IPEEND1</code></td><td>预估收益止日</td></tr>
            <tr><td><code>MINSBSG</code></td><td>最小申购（补充字段）</td></tr>
            <tr><td><code>MINSBRG</code></td><td>最小赎回（补充字段）</td></tr>
            <tr><td><code>TRADEMARKLIST</code></td><td>交易限制标记列表（如单日限购说明）</td></tr>
            <tr><td><code>WARNLIST</code></td><td>风险提示列表</td></tr>
            <tr><td><code>LISTTEXCH</code></td><td>上市交易所代码</td></tr>
            <tr><td><code>INDEXCODE</code></td><td>跟踪指数代码（指数基金有值）</td></tr>
            <tr><td><code>INDEXNAME</code></td><td>跟踪指数名称（如 中证白酒指数）</td></tr>
            <tr><td><code>INDEXTEXCH</code></td><td>指数交易所代码</td></tr>
            <tr><td><code>SSBCFDAY</code></td><td>申购确认日</td></tr>
            <tr><td><code>LINKZSB</code></td><td>链接指数标记</td></tr>
            <tr><td><code>UPGRADE</code></td><td>升级标记</td></tr>
            <tr><td><code>TRIGGERCOND</code></td><td>触发条件</td></tr>
            <tr><td><code>UDFCODE</code></td><td>自定义代码</td></tr>
            <tr><td><code>UDFNAME</code></td><td>自定义名称</td></tr>
            <tr><td><code>CURRENTDAYMARK</code></td><td>当日交易标记（如 今日15点前）</td></tr>
            <tr><td><code>BUYMARK</code></td><td>购买标记</td></tr>
            <tr><td><code>SHARP1</code></td><td>夏普比率（近1年）</td></tr>
            <tr><td><code>MAXRETRA1</code></td><td>最大回撤（近1年，%）</td></tr>
            <tr><td><code>STDDEV1</code></td><td>标准差（近1年，%）</td></tr>
            <tr><td><code>FEGMRQ</code></td><td>净资产/份额对应报告期（如 2026-09-30）</td></tr>
          </tbody>
        </table>
      </div>

      <!-- tsdata -->
      <div class="api-item">
        <h3 class="api-name">5. tsdata — 基金特色数据页面（风险指标+风险等级）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fundf10.eastmoney.com/tsdata_{基金代码}.html</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">返回</td><td>HTML（服务端渲染，直接解析）</td></tr>
          <tr><td class="meta-label">用途</td><td>补充 pingzhongdata 未覆盖的基金风险指标，提供预计算的夏普比率和标准差</td></tr>
        </table>
        <p class="api-subtitle">提取数据</p>
        <table class="field-table">
          <thead><tr><th>数据项</th><th>字段</th><th>周期</th><th>说明</th></tr></thead>
          <tbody>
            <tr>
              <td><strong>夏普比率</strong></td>
              <td>sr1y / sr2y / sr3y</td>
              <td>近1年/近2年/近3年</td>
              <td>天天基金预计算的夏普比率，用于补充 pingzhongdata 缺失的基金（如部分可转债/二级债基）</td>
            </tr>
            <tr>
              <td><strong>标准差</strong></td>
              <td>stddev1y / stddev2y / stddev3y</td>
              <td>近1年/近2年/近3年</td>
              <td>反映基金收益率的波动程度，越小越稳定</td>
            </tr>
            <tr>
              <td><strong>风险等级</strong></td>
              <td>chooseLow CSS class</td>
              <td>全市场/同类</td>
              <td>低/中低/中/中高/高 五级分类</td>
            </tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ tsdata 的夏普比率与 pingzhongdata 计算的夏普比率可能存在微小差异（计算窗口/无风险利率不同），优先使用 pingzhongdata，tsdata 仅作为补充数据源。</p>
      </div>

      <!-- 东财 ZTJJ GetBKDetailInfoNew -->
      <div class="api-item">
        <h3 class="api-name">6. GetBKDetailInfoNew — 主题板块(行业/概念)实时涨跌接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>http://api.fund.eastmoney.com/ztjj/GetBKDetailInfoNew</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（JSONP，需 callback 参数）</td></tr>
          <tr><td class="meta-label">用途</td><td>获取单个主题板块（行业/概念）的各周期涨跌幅、区间排名、同类总数。热门基金「实时 / 近1周 / 近1月 / 近3月 / 近1年 / 今年来」排序即来源于此接口的<strong>板块级</strong>数据</td></tr>
          <tr><td class="meta-label">实时性</td><td><code>D</code>（日涨跌）为板块当日涨跌幅，<strong>盘中实时更新</strong>；其余周期字段（W/M/Q/Y/SY）为历史阶段涨跌幅，每日收盘更新（非实时）</td></tr>
        </table>
        <p class="api-subtitle">请求参数</p>
        <table class="field-table">
          <thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>callback</code></td><td>string</td><td>是</td><td>JSONP 回调名，固定 <code>cb</code>，返回 <code>cb({...})</code></td></tr>
            <tr><td><code>tp</code></td><td>string</td><td>是</td><td>板块指数代码，如 <code>BK000092</code>（中药）/ <code>BK000157</code>（航天装备）</td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">返回字段（Data 对象，单位为 %）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>SEC_NAME</code></td><td>板块名称</td><td>如「中药」「航天装备」</td></tr>
            <tr><td><code>D</code></td><td>日涨跌(%)</td><td>当天涨跌幅，热门基金「实时」排序使用此值</td></tr>
            <tr><td><code>W</code></td><td>近1周(%)</td><td>热门基金「近1周」排序使用此值</td></tr>
            <tr><td><code>M</code></td><td>近1月(%)</td><td>热门基金「近1月」排序使用此值</td></tr>
            <tr><td><code>Q</code></td><td>近3月(%)</td><td>热门基金「近3月」排序使用此值</td></tr>
            <tr><td><code>Y</code></td><td>近1年(%)</td><td>热门基金「近1年」排序使用此值</td></tr>
            <tr><td><code>SY</code></td><td>今年以来(%)</td><td>热门基金「今年来」排序使用此值</td></tr>
            <tr><td><code>RANKW / RANKM / RANKQ / RANKY / RANKSY</code></td><td>各周期排名</td><td>板块在全部板块中的涨幅排名</td></tr>
            <tr><td><code>WSC</code></td><td>板块总数</td><td>参与排名的板块总数</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 板块级数据（行业/概念整体涨跌）与「基金个体收益」不同：热门基金此前曾误用基金个体收益均值，已纠正为东财板块级接口的真实板块涨跌。<code>D</code> 为盘中实时数据，但本站存储与展示的 <code>fund_tag_perf</code> 表每日 21:30（北京）刷新，展示的是最近一个交易日收盘值，并非逐秒跳动行情。</p>
      </div>

      <!-- 东方财富 push2 -->
      <h2 class="api-group-title">二、东方财富行情 API</h2>
      <div class="api-item">
        <h3 class="api-name">7. push2 — 板块实时行情接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://push2.eastmoney.com/api/qt/clist/get</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>获取申万行业板块实时数据（PE、涨跌幅、龙头股）</td></tr>
        </table>
        <p class="api-subtitle">请求参数</p>
        <table class="field-table">
          <thead><tr><th>参数</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>pn</code></td><td>int</td><td>页码</td></tr>
            <tr><td><code>pz</code></td><td>int</td><td>每页条数</td></tr>
            <tr><td><code>fs</code></td><td>string</td><td>筛选条件：<code>m:90+t:2+f:!50</code>（申万一级行业）</td></tr>
            <tr><td><code>fields</code></td><td>string</td><td>返回字段：<code>f3,f12,f14,f24,f25,f128,f136</code>（涨跌幅/代码/名称/PE/PB等）</td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">返回字段</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>f3</code></td><td>涨跌幅(%)</td></tr>
            <tr><td><code>f12</code></td><td>行业代码</td></tr>
            <tr><td><code>f14</code></td><td>行业名称</td></tr>
            <tr><td><code>f24</code></td><td>PE</td></tr>
            <tr><td><code>f25</code></td><td>PB</td></tr>
            <tr><td><code>f128</code></td><td>龙头股代码</td></tr>
            <tr><td><code>f136</code></td><td>龙头股名称</td></tr>
          </tbody>
        </table>
      </div>

      <!-- 腾讯行情 -->
      <h2 class="api-group-title">三、腾讯行情 API</h2>
      <div class="api-item">
        <h3 class="api-name">8. qt.gtimg.cn — 实时行情接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://qt.gtimg.cn/q={指数代码列表}</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>获取主要指数实时行情，含 PE/PB/52周高低</td></tr>
        </table>
        <p class="api-subtitle">返回字段（用 ~ 分隔）</p>
        <table class="field-table">
          <thead><tr><th>索引</th><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td>1</td><td>名称</td><td>指数名称</td></tr>
            <tr><td>2</td><td>代码</td><td>指数代码</td></tr>
            <tr><td>3</td><td>现价</td><td>当前点位</td></tr>
            <tr><td>4</td><td>昨收</td><td>昨日收盘</td></tr>
            <tr><td>5</td><td>开盘</td><td>今日开盘</td></tr>
            <tr><td>6</td><td>成交量</td><td></td></tr>
            <tr><td>7</td><td>成交额</td><td></td></tr>
            <tr><td>31</td><td>涨跌幅(%)</td><td></td></tr>
            <tr><td>32</td><td>涨跌额</td><td></td></tr>
            <tr><td>44</td><td>PE</td><td>市盈率</td></tr>
            <tr><td>46</td><td>PB</td><td>市净率</td></tr>
            <tr><td>47</td><td>52周最高</td><td></td></tr>
            <tr><td>48</td><td>52周最低</td><td></td></tr>
            <tr><td>50</td><td>更新时间</td><td></td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">支持的指数代码</p>
        <div class="code-list">
          <code>sh000001</code> 上证指数 &nbsp;
          <code>sz399001</code> 深证成指 &nbsp;
          <code>sz399006</code> 创业板指 &nbsp;
          <code>sh000300</code> 沪深300 &nbsp;
          <code>sh000016</code> 上证50 &nbsp;
          <code>sh000688</code> 科创50 &nbsp;
          <code>sh000905</code> 中证500 &nbsp;
          <code>sz399673</code> 创业板50
        </div>
      </div>

      <!-- 蛋卷基金 -->
      <h2 class="api-group-title">四、蛋卷基金 API</h2>
      <div class="api-item">
        <h3 class="api-name">9. danjuanfunds — 指数估值接口</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://danjuanfunds.com/djapi/index_eva/dj</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>获取全市场指数估值数据，含 PE/PB/股息率/ROE/PEG + 低估/适中/高估分档</td></tr>
        </table>
        <p class="api-subtitle">返回字段（data.items[]）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>name</code></td><td>string</td><td>指数名称</td></tr>
            <tr><td><code>index_code</code></td><td>string</td><td>指数代码</td></tr>
            <tr><td><code>ttype</code></td><td>string</td><td>指数类型：<code>big</code>（宽基）/ <code>industry</code>（行业）/ <code>theme</code>（主题）/ <code>abroad</code>（海外）</td></tr>
            <tr><td><code>pe</code></td><td>float</td><td>PE-TTM</td></tr>
            <tr><td><code>pe_percentile</code></td><td>float</td><td>PE 近10年历史分位（0~1）</td></tr>
            <tr><td><code>pb</code></td><td>float</td><td>PB</td></tr>
            <tr><td><code>pb_percentile</code></td><td>float</td><td>PB 近10年历史分位（0~1）</td></tr>
            <tr><td><code>yeild</code></td><td>float</td><td>股息率</td></tr>
            <tr><td><code>roe</code></td><td>float</td><td>ROE</td></tr>
            <tr><td><code>peg</code></td><td>float</td><td>PEG</td></tr>
            <tr><td><code>eva_type</code></td><td>string</td><td>估值分档：<code>valuation_low</code>（低估）/ <code>valuation_mid</code>（适中）/ <code>valuation_high</code>（高估）</td></tr>
            <tr><td><code>date</code></td><td>string</td><td>数据日期</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ <code>index_code</code> 带交易所前缀（如 <code>SH000300</code>），按裸6位代码匹配会全部 MISSING；全量 63 条 items 仅覆盖沪深300/中证500/中证1000 3/7 目标指数，宽基覆盖不全，估值分位场景以 csindex 为主源（见第九组）。</p>
      </div>

      <!-- macro-data -->
      <h2 class="api-group-title">五、macro-data 宏观数据（替代已失效的 value500.com）</h2>
      <div class="api-item">
        <h3 class="api-name">10. macro-data — 宏观指标聚合 Edge Function</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">方法</td><td>GET（服务端聚合多源，30 分钟缓存）</td></tr>
          <tr><td class="meta-label">用途</td><td>获取信号页 / 组合页所需的宏观基准（国债收益率、SHIBOR、M2、CPI、PMI、沪深300 估值）</td></tr>
          <tr><td class="meta-label">端点</td><td><code>https://{PROJECT_REF}.supabase.co/functions/v1/macro-data</code></td></tr>
          <tr><td class="meta-label">数据来源</td><td>公开网络，免鉴权、CORS 已开放</td></tr>
        </table>
        <p class="api-subtitle">聚合字段</p>
        <table class="field-table">
          <thead><tr><th>指标</th><th>来源</th><th>字段</th></tr></thead>
          <tbody>
            <tr><td>10Y 国债收益率</td><td>公开网络</td><td>bond.yield10y（小数）+ bond.spread（10Y-2Y 百分点）</td></tr>
            <tr><td>SHIBOR 隔夜</td><td>公开网络</td><td>shibor.on（小数）</td></tr>
            <tr><td>M2 同比</td><td>公开网络</td><td>m2.m2yoy（百分数）</td></tr>
            <tr><td>CPI 同比</td><td>公开网络</td><td>cpi.cpi（小数）</td></tr>
            <tr><td>PMI</td><td>公开网络</td><td>pmi.pmi</td></tr>
            <tr><td>沪深300 估值</td><td>公开网络</td><td>pe300.pe / pe300.pePercentile（百分数）+ pe300.pb</td></tr>
          </tbody>
        </table>
      </div>

      <!-- akshare -->
      <h2 class="api-group-title">六、akshare 开源库</h2>
      <div class="api-item">
        <h3 class="api-name">11. akshare — 上证指数历史日线</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">方法</td><td><code>akshare.stock_zh_index_daily(symbol="sh000001")</code></td></tr>
          <tr><td class="meta-label">用途</td><td>获取上证指数历史日线数据（date, open, close, high, low, volume）</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_index_history.py</code></td></tr>
        </table>
        <p class="api-note">⚠️ akshare 是 Python 开源库，通过内部 HTTP 请求获取数据，不依赖单一 API 端点。</p>
      </div>

      <!-- Supabase -->
      <h2 class="api-group-title">七、Supabase 后端服务</h2>
      <div class="api-item">
        <h3 class="api-name">12. Supabase REST API + Management API + Edge Function</h3>
        <table class="field-table">
          <thead><tr><th>接口类型</th><th>URL</th><th>用途</th></tr></thead>
          <tbody>
            <tr><td>REST API</td><td><code>https://{PROJECT_REF}.supabase.co/rest/v1/{table}</code></td><td>前端/脚本读写数据库表</td></tr>
            <tr><td>Management API</td><td><code>https://api.supabase.com/v1/projects/{PROJECT_REF}/database/query</code></td><td>Python 脚本执行 SQL（批量导入/更新/DDL）</td></tr>
            <tr><td>Edge Function</td><td><code>https://{PROJECT_REF}.supabase.co/functions/v1/macro-data</code></td><td>服务端聚合东财+蛋卷宏观数据，30 分钟 TTL 缓存（替代已失效的 value500）</td></tr>
            <tr><td>Edge Function</td><td><code>https://{PROJECT_REF}.supabase.co/functions/v1/wechat-login</code></td><td>微信登录代理：小程序(wx.login code)/网页(扫码 code) 经服务端用 AppSecret 换 openid，并签发 Supabase 会话；<code>POST { "type": "mp"|"web", "code": "..." }</code> 返回 <code>{ access_token, refresh_token, email }</code></td></tr>
          </tbody>
        </table>
      </div>

      <!-- 对接配置总览 -->
      <h2 class="api-group-title">对接配置总览（运维必读）</h2>
      <div class="api-item">
        <h3 class="api-name">小程序 / 后端 配置与密钥</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">微信小程序 AppID</td><td><code>wxac87803bace3ad2d</code></td></tr>
          <tr><td class="meta-label">Supabase 项目 ref</td><td><code>tqhtegazxykkqfcpejky</code></td></tr>
          <tr><td class="meta-label">Supabase URL</td><td><code>https://tqhtegazxykkqfcpejky.supabase.co</code></td></tr>
          <tr><td class="meta-label">主管理员</td><td><code>57****@qq.com</code></td></tr>
        </table>
        <p class="api-subtitle">密钥管理（由本地环境变量 / .env 维护，不在本页明文展示）</p>
        <table class="field-table">
          <thead><tr><th>密钥</th><th>用途</th><th>来源</th></tr></thead>
          <tbody>
            <tr><td>Supabase anon key</td><td>前端直连数据库（只读公开表）</td><td><code>.env.local</code> → VITE_SUPABASE_ANON_KEY</td></tr>
            <tr><td>Supabase PAT</td><td>Python 脚本执行 SQL / DDL</td><td><code>.env.local</code> → SUPABASE_PAT（个人访问令牌）</td></tr>
            <tr><td>EdgeOne Pages token</td><td>H5 部署</td><td><code>.env.local</code> → EDGEONE_PAGES_API_TOKEN</td></tr>
            <tr><td>GitHub PAT</td><td>源码推送</td><td><code>.env.local</code> → GITHUB_TOKEN</td></tr>
            <tr><td>DeepSeek API key</td><td>AI 选基 / 风险平价 / 标签金句</td><td>EdgeOne Pages 环境变量 <code>DEEPSEEK_API_KEY</code>（服务端代理 <code>/api/deepseek-proxy</code>，不进前端）</td></tr>
            <tr><td>微信小程序 AppSecret</td><td>小程序微信登录（jscode2session）</td><td>微信公众平台 → 开发 → 开发管理 → AppSecret（<code>supabase secrets set WECHAT_MP_APPSECRET</code>）</td></tr>
            <tr><td>微信开放平台 Web AppID / AppSecret</td><td>网页版微信扫码登录</td><td>微信开放平台 → 网站应用（<code>supabase secrets set WECHAT_WEB_APPID / WECHAT_WEB_APPSECRET</code>）</td></tr>
            <tr><td>微信登录 PEPPER</td><td>微信账号派生密码盐（不可泄露）</td><td><code>supabase secrets set WECHAT_PEPPER</code>（由主管理员生成保管）</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 以上密钥仅存于本地 / CI 环境变量，禁止写入源码或公开仓库。完整密钥值由运维（主管理员）保管，AI 助手记忆中已留存，无需重复提供。</p>
        <p class="api-note">📅 <strong>令牌刷新记录（2026-07-24）</strong>：全部令牌已统一刷新为新令牌——EdgeOne Pages Token（1 年有效）、Supabase PAT、GitHub PAT。旧令牌均已吊销并删除，请勿再使用旧值，避免混淆。</p>
      </div>

      <!-- 东方财富 F10 基金档案 -->
      <h2 class="api-group-title">八、东方财富 F10 基金档案</h2>
      <div class="api-item">
        <h3 class="api-name">13. fundf10 — 资产配置(zcpz)</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">接口地址</td><td><code>https://fundf10.eastmoney.com/zcpz_{基金代码}.html</code>（代码去 .OF 后缀，如 zcpz_000001.html）</td></tr>
          <tr><td class="meta-label">方法</td><td>GET（解析页面内嵌 JS 变量 <code>var chartData</code>）</td></tr>
          <tr><td class="meta-label">用途</td><td>抓取基金最新报告期资产配置明细（股票/债券/现金占比）</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_fund_allocation.py</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（写入 fund_scores）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th><th>单位</th></tr></thead>
          <tbody>
            <tr><td>stock_pct</td><td>股票占净值比例</td><td>%</td></tr>
            <tr><td>bond_pct</td><td>债券占净值比例</td><td>%</td></tr>
            <tr><td>cash_pct</td><td>现金占净值比例</td><td>%</td></tr>
          </tbody>
        </table>
      </div>

      <div class="api-item">
        <h3 class="api-name">15. fundf10 — 持有人结构(cyrjg)</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">接口地址</td><td><code>https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=cyrjg&amp;code={基金代码}</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（解析返回 JSONP 中的 <code>content</code> HTML 表格，取最新一行）</td></tr>
          <tr><td class="meta-label">用途</td><td>抓取基金最新公告期持有人结构（机构/个人/内部持有比例）</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_fund_allocation.py</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（写入 fund_scores）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th><th>单位</th></tr></thead>
          <tbody>
            <tr><td>inst_hold_pct</td><td>机构持有比例</td><td>%</td></tr>
            <tr><td>indiv_hold_pct</td><td>个人持有比例</td><td>%</td></tr>
            <tr><td>internal_hold_pct</td><td>内部持有比例（基金公司/高管/员工）</td><td>%</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ zcpz 页面需用<b>裸基金代码</b>（去掉 .OF）；cyrjg 的 FundArchivesDatas 接口对带 .OF 后缀的代码兼容。两类数据按「接口拉取 → fund_scores_staging → fund_scores_test 验证 → fund_scores 生产」三级流水线入库，每日增量更新。</p>
      </div>

      <!-- 指数估值数据源（定投助手） -->
      <h2 class="api-group-title">九、指数估值数据源（定投助手 / 指数评分）</h2>
      <div class="api-item">
        <h3 class="api-name">16. csindex indexCsiDsPe — 中证指数官方 PE-TTM 日史（主用）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://www.csindex.com.cn/csindex-home/perf/indexCsiDsPe?indexCode={6位代码}</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（经同源边缘函数 <code>/api/csi-pe</code> 代取：服务端算好全史/5年/3年分位只回传摘要，<code>Cache-Control: public, max-age=1800</code>）</td></tr>
          <tr><td class="meta-label">用途</td><td>定投助手估值区间判断、指数评分估值维度：官方滚动市盈率全日史 + 历史分位</td></tr>
          <tr><td class="meta-label">可达性</td><td>EdgeOne Pages 海外边缘节点可直连（前端经同源 <code>/api/csi-pe</code> 消费，免跨域）；本地非云 IP 可达；<b>GitHub Actions 云 IP 被 WAF 403</b>，CI 内须走同源函数代取</td></tr>
          <tr><td class="meta-label">覆盖</td><td>7/7 目标指数实测 200：000510 中证A500 / 000300 沪深300 / 000905 中证500 / 000906 中证800 / 000852 中证1000 / 932000 中证2000 / 000985 中证全指</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>functions/api/csi-pe.js</code>、<code>src/utils/api.js</code>（fetchCsiPe）、<code>src/components/signal/DtipPanel.vue</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（data[]，官方字段名 peg 实为 PE-TTM）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>tradeDate</code></td><td>string</td><td>交易日（YYYYMMDD）</td></tr>
            <tr><td><code>indexName</code></td><td>string</td><td>指数名称</td></tr>
            <tr><td><code>peg</code></td><td>float</td><td>滚动市盈率 PE-TTM（官方命名沿用 peg）</td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">/api/csi-pe 同源函数输出（每个指数）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>pe</code></td><td>最新交易日 PE(TTM)</td></tr>
            <tr><td><code>pct_all</code></td><td>最新 PE 全史分位（0-100）</td></tr>
            <tr><td><code>pct_5y</code></td><td>近5年分位（约1210个交易日）</td></tr>
            <tr><td><code>pct_3y</code></td><td>近3年分位（约726个交易日）</td></tr>
            <tr><td><code>n</code> / <code>first</code> / <code>last</code></td><td>历史样本数 / 起止日期</td></tr>
          </tbody>
        </table>
      </div>

      <div class="api-item">
        <h3 class="api-name">17. push2 stock/get — 指数实时行情（东财）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://push2.eastmoney.com/api/qt/stock/get?secid={市场.代码}&amp;fields=f43,f57,f58,f86</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（CORS 已开放，前端可直连）</td></tr>
          <tr><td class="meta-label">用途</td><td>指数实时点位/名称/时间戳（定投助手看板头部行情）</td></tr>
          <tr><td class="meta-label">secid 规则</td><td>沪深指数 <code>1.XXXXXX</code>；<b>中证2000 为 <code>2.932000</code></b>（深市板块段）</td></tr>
          <tr><td class="meta-label">覆盖</td><td>7/7 secid 实测 rc:0（1.000510 / 1.000300 / 1.000905 / 1.000906 / 1.000852 / 2.932000 / 1.000985）</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>src/utils/api.js</code>（fetchIndexCloses）、<code>src/components/signal/DtipPanel.vue</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（data）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>f43</code></td><td>最新点位（×100 整数）</td></tr>
            <tr><td><code>f57</code></td><td>指数代码</td></tr>
            <tr><td><code>f58</code></td><td>指数名称</td></tr>
            <tr><td><code>f86</code></td><td>行情时间戳（Unix 秒）</td></tr>
          </tbody>
        </table>
      </div>

      <div class="api-item">
        <h3 class="api-name">18. legulegu index-basic-pe — 乐咕乐股指数 PE（备选，已失效留档）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://legulegu.com/api/stock-data/index-basic-pe?token=MD5(当天日期)</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（token 为当天日期字符串的 MD5）</td></tr>
          <tr><td class="meta-label">状态</td><td><b>2026-10-14 实测已失效</b>：接口 404、页面 404，路径已变更或下线，仅留档避免重复探测</td></tr>
        </table>
        <p class="api-note">⚠️ 乐咕乐股原为月频采样 + 有访问频率限制，恢复后可作 csindex 的第三方交叉验证源。</p>
      </div>

      <div class="api-item">
        <h3 class="api-name">附：7 目标指数 × 数据源覆盖对比（2026-10-14 实测）</h3>
        <table class="field-table">
          <thead><tr><th>指数</th><th>csindex（经 /api/csi-pe）</th><th>push2 行情</th><th>danjuan（蛋卷）</th></tr></thead>
          <tbody>
            <tr><td>中证A500 000510</td><td>支持 PE-TTM 日史</td><td>支持 1.000510</td><td>无</td></tr>
            <tr><td>沪深300 000300</td><td>支持 PE-TTM 日史</td><td>支持 1.000300</td><td>支持 SH000300</td></tr>
            <tr><td>中证500 000905</td><td>支持 PE-TTM 日史</td><td>支持 1.000905</td><td>支持 SH000905</td></tr>
            <tr><td>中证800 000906</td><td>支持 PE-TTM 日史</td><td>支持 1.000906</td><td>无</td></tr>
            <tr><td>中证1000 000852</td><td>支持 PE-TTM 日史</td><td>支持 1.000852</td><td>支持 SH000852</td></tr>
            <tr><td>中证2000 932000</td><td>支持 PE-TTM 日史</td><td>支持 2.932000</td><td>无</td></tr>
            <tr><td>中证全指 000985</td><td>支持 PE-TTM 日史</td><td>支持 1.000985</td><td>无</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ danjuan 的 <code>index_code</code> 带交易所前缀（<code>SH000300</code>/<code>SZ399393</code>/<code>CSIH30533</code>），按裸6位代码匹配会全部 MISSING；其 63 条 items 仅覆盖 3/7 目标指数（沪深300/中证500/中证1000）。</p>
      </div>

      <!-- 十、全量主列表 & 其他数据接口 -->
      <h2 class="api-group-title">十、全量基金主列表 & 其他数据接口</h2>

      <div class="api-item">
        <h3 class="api-name">19. fundcode_search.js — 全量基金主列表（QDII 名单来源）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://fund.eastmoney.com/js/fundcode_search.js</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（返回 <code>var r = [[...]]</code> JS 数组，约 2.8 万只全市场基金）</td></tr>
          <tr><td class="meta-label">用途</td><td>东财批量排行接口对 QDII 取数被砍后，本站 <b>QDII 名单以此为准</b>（主列表全量 742 只 QDII）</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_and_import_funds.py</code>（fetch_qdii_master_codes）</td></tr>
        </table>
        <p class="api-subtitle">返回结构（每行一条基金，正则取 5 字段）</p>
        <table class="field-table">
          <thead><tr><th>索引</th><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td>r[i][0]</td><td>基金代码</td><td>6 位数字（如 118001）</td></tr>
            <tr><td>r[i][1]</td><td>基金名称</td><td>完整名称</td></tr>
            <tr><td>r[i][2]</td><td>拼音简写</td><td>名称简拼</td></tr>
            <tr><td>r[i][3]</td><td>基金类型</td><td>分类标签，如 <code>QDII-股票型</code> / <code>指数型-海外股票</code> / <code>QDII-债券型</code>；本站据此过滤出全部 QDII（含「海外」「全球」关键词）</td></tr>
            <tr><td>r[i][4]</td><td>拼音简写2</td><td>备用简拼</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 该列表含已清盘/未成立基金（约 3% 在 pingzhongdata 取数时返回空，已自动跳过），故实际落库 QDII 约 739 只。</p>
      </div>

      <div class="api-item">
        <h3 class="api-name">20. GetBKListByBKTypeNew — 行业/概念标签清单（ZTJJ）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://api.fund.eastmoney.com/ZTJJ/GetBKListByBKTypeNew?callback=?</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（JSONP，需 callback 参数）</td></tr>
          <tr><td class="meta-label">用途</td><td>获取全部行业(一级/二级)/概念板块清单，用于构建 <code>fund_tags</code> 标签表与热门基金「主题」分组</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/sync_fund_tags_full.py</code> / <code>scripts/fetch_tag_funds_v2.py</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（Data 对象）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td><code>Data.hy1</code> / <code>Data.hy2</code></td><td>行业一级 / 二级板块数组</td></tr>
            <tr><td><code>Data.gn</code></td><td>概念板块数组</td></tr>
            <tr><td>（每项）<code>INDEXCODE</code></td><td>板块指数代码（如 BK000092）</td></tr>
            <tr><td>（每项）<code>INDEXNAME</code></td><td>板块名称（如「中药」「航天装备」）</td></tr>
          </tbody>
        </table>
      </div>

      <div class="api-item">
        <h3 class="api-name">21. WJLC/GSRankList — 投顾产品列表</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://api.fund.eastmoney.com/WJLC/GSRankList?tzqx=0&cplx=0&pageIndex=1&pageSize=200</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET（Referer: https://fund.eastmoney.com/tg/）</td></tr>
          <tr><td class="meta-label">用途</td><td>天天基金「投顾管家」公开产品列表，写入 <code>tougu_products</code> 表</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_tougu_products.py</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td><code>ErrCode</code></td><td>0 表示接口存活</td></tr>
            <tr><td><code>TotalCount</code></td><td>产品总数</td></tr>
            <tr><td><code>Data[]</code></td><td>产品数组（名称/类型/收益等，字段随版本浮动，脚本做容错取数）</td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 2026-10-11 实测：接口存活（ErrCode=0）但 <code>TotalCount=0</code>、<code>Data=[]</code>，东财已收回公开投顾列表。脚本设「宁空不假」护栏：抓到 0 条时保留上一次入库数据、不覆盖。平台恢复后无需改代码即可自动生效。</p>
      </div>

      <div class="api-item">
        <h3 class="api-name">22. push2his kline — 基金指数历史日线（东财）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={市场.代码}&amp;fields1=f1&amp;fields2=f51,f53&amp;klt=101&amp;fqt=0&amp;beg=0&amp;end=20500101</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>抓取「基金指数」（上证基金指数 1.000011 / 国证基金 0.399379 / 深证ETF 0.399306）历史日线收盘，写入 <code>fund_indices</code> 表</td></tr>
          <tr><td class="meta-label">secid 规则</td><td>沪市 <code>1.xxxxxx</code> / 深市 <code>0.xxxxxx</code></td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_fund_indices_em.py</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（data.klines[]，每行逗号分隔）</p>
        <table class="field-table">
          <thead><tr><th>位置</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td>f51</td><td>日期（YYYY-MM-DD）</td></tr>
            <tr><td>f53</td><td>收盘价</td></tr>
          </tbody>
        </table>
        <p class="api-note">注：<code>fields2=f51,f53</code> 即只取日期+收盘；完整 kline 行还含开盘/最高/最低/成交量。深证基金指数(399305) 2017 起停更，东财不再返回，已从清单移除。</p>
      </div>

      <div class="api-item">
        <h3 class="api-name">23. 历史 K 线（回测用）— 新浪 / 腾讯财经</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">新浪 URL</td><td><code>https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sh/sz代码}&amp;scale=240&amp;ma=no&amp;datalen=800</code></td></tr>
          <tr><td class="meta-label">腾讯 URL</td><td><code>https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sh代码},day,,,800,qfq</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>定投回测（dtip）获取指数历史收盘价；腾讯为主源、新浪补更长历史，二者合并去重取并集；中证2000(932xxx) 在免费源无日线时回退东财 push2his</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>functions/api/dtip-backtest.js</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段</p>
        <table class="field-table">
          <thead><tr><th>源</th><th>结构</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td>新浪</td><td>JSON 数组 <code>[[date, open, high, low, close, volume], ...]</code></td><td>index 0=日期, 4=收盘</td></tr>
            <tr><td>腾讯</td><td><code>data[sym].day</code> = <code>[[date, open, close, high, low, vol], ...]</code></td><td>index 0=日期, 2=收盘</td></tr>
          </tbody>
        </table>
      </div>

      <div class="api-item">
        <h3 class="api-name">24. datacenter-web RPT_INDEX_CONSTITUENT — 指数成分股</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_INDEX_CONSTITUENT&columns=ALL&filter=(INDEX_CODE="000300")&pageSize=1000</code></td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>获取指数成分股清单（代码+名称），用于指数评分五维流水线的「成分股样本」</td></tr>
          <tr><td class="meta-label">可达性</td><td><b>GitHub Actions 云 IP 被东财 WAF 拦截</b>；改由边缘函数 <code>/api/em-constituents</code>（EdgeOne 海外节点）同源代取</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>functions/api/em-constituents.js</code> / <code>scripts/fetch_index_raw.py</code></td></tr>
        </table>
        <p class="api-subtitle">返回字段（result.data[] 每行）</p>
        <table class="field-table">
          <thead><tr><th>字段</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td><code>INDEX_CODE</code></td><td>指数 6 位代码</td></tr>
            <tr><td><code>INDCODE</code></td><td>带交易所后缀代码（如 000300.SH）</td></tr>
            <tr><td><code>CM_CLOSE</code></td><td>指数收盘价</td></tr>
            <tr><td><code>SECURITY_CODE</code></td><td>成分股代码（裸 6 位）</td></tr>
            <tr><td><code>SECURITY_NAME_ABBR</code></td><td>成分股简称</td></tr>
          </tbody>
        </table>
      </div>

      <div class="api-item">
        <h3 class="api-name">25. windindices — 万得基金指数（备选）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">URL</td><td><code>https://www.windindices.com/indicesWebsite/api</code>（端点：/indexinfo /indexreturn /IndexAnnualYield /indexValuation）</td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>万得基金指数（885001~885013 等）元数据与市场/历年表现，写入 <code>fund_indices</code> 表（与东财 push2his 双源）</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>scripts/fetch_fund_indices.py</code></td></tr>
        </table>
        <p class="api-note">⚠️ 万得公共 API 对「逐指数」数据为会话态钉死：未携带浏览器会话时固定返回默认指数（万得全A），无头环境难取明细，故本站 <code>fund_indices</code> 主用东财 push2his（第 22 项），Wind 为元数据兜底。</p>
      </div>

      <div class="api-item">
        <h3 class="api-name">26. FundDataPortfolio_Interface — 基金经理列表（基金经理图鉴）</h3>
        <table class="api-meta-table">
          <tr><td class="meta-label">原始 URL</td><td><code>https://fund.eastmoney.com/Data/FundDataPortfolio_Interface.aspx</code></td></tr>
          <tr><td class="meta-label">本站代理</td><td><code>/api/fund-managers</code>（EdgeOne 海外节点代取，剥离 JSONP 前缀并归一化）</td></tr>
          <tr><td class="meta-label">方法</td><td>GET</td></tr>
          <tr><td class="meta-label">用途</td><td>基金经理图鉴（<code>/tools/manager</code>）在线拉取东方财富公开基金经理数据，<b>不落库</b>；覆盖全部 / 股票型 / 混合型 / 债券型 / 收益型，支持按公司、姓名、产品数量、管理规模、最佳回报等 10 维度筛选</td></tr>
          <tr><td class="meta-label">可达性</td><td>前端 CORS 不可直连东方财富，改由边缘函数 <code>/api/fund-managers</code>（EdgeOne 海外节点）同源代取；需带 <code>Referer: https://fund.eastmoney.com/manager/</code> + UA，否则易 403</td></tr>
          <tr><td class="meta-label">使用文件</td><td><code>functions/api/fund-managers.js</code> / <code>src/pages/tools/ManagerPage.vue</code></td></tr>
        </table>
        <p class="api-subtitle">请求参数</p>
        <table class="field-table">
          <thead><tr><th>参数</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>dt</code></td><td>string</td><td>固定 <code>14</code></td></tr>
            <tr><td><code>ft</code></td><td>string</td><td>经理类型：<code>all</code>（全部）/ <code>gp</code>（股票型）/ <code>hh</code>（混合型）/ <code>zq</code>（债券型）/ <code>sy</code>（收益型）</td></tr>
            <tr><td><code>full</code></td><td>string</td><td>本站扩展参数：传 <code>1</code> 时边缘函数内部翻页拉全量（忽略 pi），返回完整数据集。推荐用法</td></tr>
            <tr><td><code>pn</code></td><td>int</td><td>每页条数。<b>注意：东方财富对单页大小有硬上限 2000，pn&gt;2000 会被忽略并回退默认页大小（约 50/页）</b>；故拉全量须依赖 <code>full=1</code> 由边缘函数循环 pi=1..pages（all 约 3 页合并为 4373 条）</td></tr>
            <tr><td><code>pi</code></td><td>int</td><td>页码（默认 1；单页模式用）</td></tr>
            <tr><td><code>mc</code></td><td>string</td><td>固定 <code>returnjson</code></td></tr>
            <tr><td><code>com</code></td><td>string</td><td>公司名（服务端模糊过滤，URLEncode）</td></tr>
            <tr><td><code>input</code></td><td>string</td><td>姓名 / 拼音（服务端模糊搜索）</td></tr>
            <tr><td><code>ini</code></td><td>string</td><td>字母索引 A-Z</td></tr>
            <tr><td><code>sc</code> / <code>st</code></td><td>string</td><td>排序列 / 方向（已知可用 <code>abbname</code> + <code>asc|desc</code>）</td></tr>
            <tr><td><code>id</code></td><td>string</td><td>经理 ID（精确）</td></tr>
          </tbody>
        </table>
        <p class="api-subtitle">返回字段（data[] 每行 12 字段，归一化为对象）</p>
        <table class="field-table">
          <thead><tr><th>索引</th><th>字段</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td>d[0]</td><td>经理ID</td><td>链接 <code>/manager/{id}.html</code></td></tr>
            <tr><td>d[1]</td><td>姓名</td><td>经理姓名</td></tr>
            <tr><td>d[2]</td><td>公司ID</td><td>链接 <code>/company/{id}.html</code></td></tr>
            <tr><td>d[3]</td><td>所属公司</td><td>公司名称</td></tr>
            <tr><td>d[4]</td><td>现任基金代码</td><td>逗号串，<b>产品数量 = split 长度</b></td></tr>
            <tr><td>d[5]</td><td>现任基金名称</td><td>逗号串</td></tr>
            <tr><td>d[6]</td><td>管理时间</td><td>天数（整数，前端转「X年Y天」）</td></tr>
            <tr><td>d[7]</td><td>最佳回报</td><td>如 <code>22.44%</code>（着色：红涨绿跌）</td></tr>
            <tr><td>d[9]</td><td>最佳回报基金</td><td>对应基金名（title）</td></tr>
            <tr><td>d[10]</td><td>管理总规模</td><td>如 <code>2.48亿元</code></td></tr>
          </tbody>
        </table>
        <p class="api-note">⚠️ 原始返回为 JSONP 包装的「JavaScript 对象字面量」<code>var returnjson= {data:[...],record:4373,...};</code>：<b>键名不带引号</b>（<code>data:</code> 而非 <code>"data":</code>），不是合法 JSON，边缘函数须先给键名加引号再 <code>JSON.parse</code>。总量全部约 4373 位经理（<code>record</code> 字段），单页上限 2000，故本站用 <code>full=1</code> 让边缘函数内部翻页合并。图鉴采用「拉全部 → 客户端即时筛选 → 点确认按公司/姓名/ID 向服务端再精确拉取」闭环，确保结果准确（非仅筛内存已显示部分）。</p>
      </div>

      <!-- 接口汇总 -->
      <h2 class="api-group-title">接口汇总</h2>
      <table class="field-table summary-table">
        <thead><tr><th>#</th><th>接口名称</th><th>用途</th><th>方法</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>rankhandler API</td><td>基金排行（含货币型）</td><td>GET/POST</td></tr>
          <tr><td>2</td><td>FundGuideapi</td><td>基金分类 + 收益数据（5大类）</td><td>GET</td></tr>
          <tr><td>3</td><td>pingzhongdata</td><td>净值历史/回撤/夏普/风险指标</td><td>GET</td></tr>
          <tr><td>4</td><td>fundf10 (jbgk)</td><td>基金经理/管理人/分类/规模/费率/成立日期</td><td>GET</td></tr>
          <tr><td>5</td><td>fundf10 (tsdata)</td><td>夏普比率+标准差+风险等级（补充数据源）</td><td>GET</td></tr>
          <tr><td>6</td><td>GetBKDetailInfoNew (ZTJJ)</td><td>主题板块(行业/概念)各周期实时涨跌 + 排名</td><td>GET(JSONP)</td></tr>
          <tr><td>7</td><td>push2 API</td><td>申万行业板块实时行情</td><td>GET</td></tr>
          <tr><td>8</td><td>qt.gtimg.cn</td><td>指数实时行情</td><td>GET</td></tr>
          <tr><td>9</td><td>danjuanfunds</td><td>指数估值分档</td><td>GET</td></tr>
          <tr><td>10</td><td>macro-data Edge Function</td><td>宏观指标（国债/Shibor/M2/CPI/PMI/沪深300估值，多源聚合）</td><td>GET</td></tr>
          <tr><td>11</td><td>akshare</td><td>上证指数历史日线</td><td>库调用</td></tr>
          <tr><td>12</td><td>Supabase</td><td>数据库 + SQL + 代理函数</td><td>REST/SQL</td></tr>
          <tr><td>13</td><td>fundf10 (zcpz)</td><td>资产配置（股票/债券/现金占比）</td><td>GET</td></tr>
          <tr><td>15</td><td>fundf10 (cyrjg)</td><td>持有人结构（机构/个人/内部持有比例）</td><td>GET</td></tr>
          <tr><td>16</td><td>csindex indexCsiDsPe（经 /api/csi-pe 边缘函数）</td><td>中证官方 PE-TTM 日史 + 全史/5年/3年分位（定投助手估值，7/7 覆盖）</td><td>GET</td></tr>
          <tr><td>17</td><td>push2 stock/get（指数 secid）</td><td>指数实时行情（7 指数点位/名称，中证2000 为 2.932000）</td><td>GET</td></tr>
          <tr><td>18</td><td>legulegu index-basic-pe</td><td>指数 PE 第三方交叉验证（备选，2026-10-14 实测已失效留档）</td><td>GET</td></tr>
          <tr><td>19</td><td>fundcode_search.js</td><td>全量基金主列表（QDII 名单唯一来源，约 742 只 QDII）</td><td>GET</td></tr>
          <tr><td>20</td><td>GetBKListByBKTypeNew (ZTJJ)</td><td>行业/概念标签清单（fund_tags）</td><td>GET(JSONP)</td></tr>
          <tr><td>21</td><td>WJLC/GSRankList</td><td>投顾产品列表（tougu_products，东财已收回公开列表）</td><td>GET</td></tr>
          <tr><td>22</td><td>push2his kline</td><td>基金指数历史日线（fund_indices）</td><td>GET</td></tr>
          <tr><td>23</td><td>新浪 / 腾讯 K线</td><td>指数历史收盘（定投回测 dtip）</td><td>GET</td></tr>
          <tr><td>24</td><td>datacenter-web RPT_INDEX_CONSTITUENT</td><td>指数成分股（经 /api/em-constituents 代理）</td><td>GET</td></tr>
          <tr><td>25</td><td>windindices</td><td>万得基金指数（fund_indices 元数据兜底）</td><td>GET</td></tr>
          <tr><td>26</td><td>FundDataPortfolio_Interface（经 /api/fund-managers 边缘函数）</td><td>基金经理图鉴列表（全部/股票型/混合型/债券型/收益型，10 维度筛选，在线不落库）</td><td>GET</td></tr>
          <tr><td>27</td><td>FundMNBasicInformation（东财移动端）</td><td>基金规模/基础信息轻量接口（单只约 2KB，ENDNAV 净资产+FEGM 份额+FEGMRQ 报告期+收益+净值+风险指标；ENDNAV 为单份额口径，本站要合并规模，当前仅登记备用）</td><td>GET</td></tr>
        </tbody>
      </table>
    </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useAuth, FEATURES, ADMIN_EMAIL } from '../../composables/useAuth'
import { confirm, toast } from '../../composables/useToast'
import { usePermissionRequests } from '../../composables/usePermissionRequests'
import { useFeatureFlags, FEATURE_GROUPS, SUB_FEATURE_PARENTS, TOGGLEABLE_FEATURES } from '../../composables/useFeatureFlags'
import { fetchPrivateFile, saveBlob } from '../../api/downloads'

const { user, isLoggedIn, isOwner, showLogin, savePermissions, deletePermissions, blockUser } = useAuth()
const permFeatures = FEATURES
const adminEmail = ADMIN_EMAIL

// 功能开放控制：全局开关（仅主管理员 57502460@qq.com 可改）
const { featureEnabled, featureRestricted, flags, restrictedFlags, setFeatureFlag, loadFeatureFlags } = useFeatureFlags()
const featureTree = computed(() => {
  // 树状渲染：一级 → 二级 → 三级，由 SUB_FEATURE_PARENTS（子→父）自动推导层级。
  // 新增功能只需在 useFeatureFlags.js 登记 key 与父子映射，此处无需改动。
  const all = TOGGLEABLE_FEATURES
  const childrenOf = (parentKey) => all.filter(f => SUB_FEATURE_PARENTS[f.key] === parentKey)
  return FEATURE_GROUPS[0].items.map(t => ({
    ...t,
    children: childrenOf(t.key).map(c => ({ ...c, children: childrenOf(c.key) })),
  }))
})
// 功能树默认全部折叠：一屏能看到所有一级分组，点箭头才展开下级，避免长列表刷屏。
const expandedFeatureNodes = ref({})
function isFeatureExpanded(key) {
  return expandedFeatureNodes.value[key] === true
}
function toggleFeatureNode(key) {
  expandedFeatureNodes.value = { ...expandedFeatureNodes.value, [key]: !isFeatureExpanded(key) }
}
function expandAllFeatureNodes() {
  const next = {}
  for (const lvl1 of featureTree.value) {
    next[lvl1.key] = true
    for (const lvl2 of lvl1.children) next[lvl2.key] = true
  }
  expandedFeatureNodes.value = next
}
function collapseAllFeatureNodes() {
  expandedFeatureNodes.value = {}
}
// 与页面准入口径（路由 ownerOnly → isOwner）保持一致。
// 此前只认 user.email，而路由放行的是「主管理员邮箱 或 DB 标记 is_admin 的授权管理员」，
// 两者不一致时会出现「页面打得开、但所有开关按钮被禁用且静默无反应」。
const isSuperAdmin = computed(() => isOwner.value || user.value?.email === adminEmail)
const savingFlag = ref('')
// 开关操作结果常驻显示：toast 一闪而过无法定位「点击不生效」，
// 这里把成功/失败与服务端返回的完整错误留在页面上，便于一次截图定位。
const flagDiag = ref(null)

/** 节点自身「开放」原始值（不沿父链推导）：未配置视为开放 */
function featureOpenRaw(key) {
  return flags.value[key] !== false
}
/** 节点自身「受限」原始值（不沿父链推导） */
function featureRestrictedRaw(key) {
  return restrictedFlags.value[key] === true
}

/** 三态切换：open(公开) / restricted(需权限) / closed(关闭) */
async function setFeatureState(key, state) {
  if (!isSuperAdmin.value) {
    const text = '当前账户无权修改功能开关，请用主管理员账号登录后再试'
    flagDiag.value = { ok: false, text: `账号 ${user.value?.email || '未登录'} · ${text}` }
    toast(text, 'error')
    return
  }
  const open = state !== 'closed'
  const restricted = state === 'restricted'
  savingFlag.value = key
  try {
    await setFeatureFlag(key, open, restricted)
    const label = state === 'open' ? '公开' : state === 'restricted' ? '需权限' : '关闭'
    const text = `「${key}」已设为${label}（服务端写入成功）`
    flagDiag.value = { ok: true, text }
    toast(text, 'success')
  } catch (e) {
    const parts = [e?.message, e?.code, e?.details, e?.hint, e?.status].filter(Boolean)
    const text = '操作失败：' + (parts.join(' | ') || '无权限或网络异常')
    flagDiag.value = { ok: false, text }
    toast(text, 'error')
  } finally {
    savingFlag.value = ''
  }
}

// 管理中心 tab：'users' 用户管理 / 'download' 数据下载 / 'intro' 项目简介 / 'scoring' 评分模型
const activeTab = ref('users')

/**
 * 当前线上部署信息（项目简介 →「当前线上部署」区块）。
 * 运行时读取线上 /version.json（由 scripts/deploy_pages.sh 在每次构建时写入：
 * h=入口 chunk 哈希即部署版本号、t=构建时间戳、bv=package.json 版本、commit=构建时仓库 HEAD）。
 * 这样「部署版本号 + 推送 commit」始终与线上产物一致，无需每次手工改文档。
 */
const liveVersion = ref({ h: '', buildTime: '', bv: '', commit: '' })
async function loadLiveVersion() {
  try {
    const resp = await fetch('/version.json?_=' + Date.now(), { cache: 'no-store' })
    if (!resp.ok) return
    const d = await resp.json()
    liveVersion.value = {
      h: d.h || '',
      buildTime: d.t
        ? new Date(Number(d.t) * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
        : '',
      bv: d.bv || '',
      commit: d.commit || '',
    }
  } catch (_) {
    /* 读取失败保持 '--'，不阻断页面 */
  }
}

// 权限申请（陌生人 → 管理员审批）
const { requests, loading: permReqLoading, loadRequests, approveRequest, rejectRequest } = usePermissionRequests()

const updateTime = ref('')
const tableData = ref({})

// 更新简报（ETL 运行记录）— 多日视图
const etlBriefReady = ref(false)
const etlLogs = ref([])
const etlLastRunTime = ref('')
const etlLogByDate = ref({})
const etlDaySummaries = ref([])
const dayExpanded = ref({})

const totalSuccessDays = computed(() => etlDaySummaries.value.filter(d => d.allOk).length)
const totalFailDays = computed(() => etlDaySummaries.value.filter(d => d.hasError).length)
const totalMissingDays = computed(() => etlDaySummaries.value.filter(d => d.missing).length)

// 用户分析（visitor_logs）
const userAnalyticsReady = ref(false)
const activeNow = ref(0)
const activeToday = ref(0)
const visitorList = ref([])

// 用户权限管理（user_permissions）
const permUsers = ref([])
const permLoading = ref(false)
const permSaving = ref(false)
const newEmail = ref('')
const newFeatures = ref([])
const permMsg = ref('')
const permMsgType = ref('')
function clearPermMsg() { permMsg.value = '' }

// 新建用户（后台创建账号：用户名/登录邮箱 + 密码，可选开通功能）
const newUserEmail = ref('')
const newUserPassword = ref('')
const newUserFeatures = ref([])
const createUserSaving = ref(false)
const createUserMsg = ref('')
const createUserMsgType = ref('')

// 密码状态（来自 get_user_password_info RPC：是否弱密码123456 / 最后改密时间），按邮箱索引
const passwordInfo = ref({})
async function loadPasswordInfo() {
  if (!isOwner.value) return
  try {
    const { supabase } = await import('../../api/supabase.js')
    if (!supabase) return
    const { data, error } = await supabase.rpc('get_user_password_info')
    if (error) { console.warn('[perm] password info error', error); return }
    const map = {}
    ;(data || []).forEach(r => { map[r.user_email] = r })
    passwordInfo.value = map
  } catch (e) {
    console.warn('[perm] password info failed', e)
  }
}

// 用户组合明细弹窗（get_user_portfolios_by_email）
const portfolioModal = ref({
  open: false,
  email: '',
  loading: false,
  error: '',
  selfBuilt: [],
  aiGenerated: [],
})
function closePortfolioModal() {
  portfolioModal.value.open = false
}
function getFundCount(p) {
  const d = p && p.portfolio_data
  return Array.isArray(d) ? d.length : 0
}
async function openUserPortfolios(v) {
  if (!v || v.name === '匿名访客') return
  portfolioModal.value.open = true
  portfolioModal.value.email = v.name
  portfolioModal.value.loading = true
  portfolioModal.value.error = ''
  portfolioModal.value.selfBuilt = []
  portfolioModal.value.aiGenerated = []
  try {
    const { supabase } = await import('../../api/supabase.js')
    if (!supabase) {
      portfolioModal.value.error = '当前环境未连接数据库，无法查看组合明细'
      return
    }
    // 脱敏后访客邮箱不再入库，非邮箱格式的聚合项（如「已登录访客」）直接提示，不查组合
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.name || '')) {
      portfolioModal.value.error = '该访客信息已脱敏，无法查看组合明细'
      return
    }
    const { data, error } = await supabase.rpc('get_user_portfolios_by_email', { p_email: v.name })
    if (error) {
      // 非管理员无权限等情况：返回友好提示
      portfolioModal.value.error = '仅管理员可查看用户组合明细'
      return
    }
    const rows = Array.isArray(data) ? data : []
    portfolioModal.value.selfBuilt = rows.filter(r => !r.is_ai)
    portfolioModal.value.aiGenerated = rows.filter(r => r.is_ai)
  } catch (e) {
    portfolioModal.value.error = '仅管理员可查看用户组合明细'
  } finally {
    portfolioModal.value.loading = false
  }
}

// 用户详情弹窗（权限管理 → 点击用户名）：注册时间 / 注册地区(按 IP 分析) / 性别 / 年龄 / 组合信息
// 注：性别、年龄未在注册流程收集，如实标注「未收集」；AI 组合仅存于客户端 localStorage，服务端不可见。
const userDetailModal = ref({
  open: false,
  email: '',
  loading: false,
  error: '',
  registeredAt: '',
  region: '—',
  gender: '未收集',
  age: '未收集',
  portfolios: [],
})
function closeUserDetail() {
  userDetailModal.value.open = false
}
async function openUserDetail(row) {
  if (!row || !row.user_email) return
  userDetailModal.value.open = true
  userDetailModal.value.email = displayUsername(row.user_email)
  userDetailModal.value.loading = true
  userDetailModal.value.error = ''
  userDetailModal.value.registeredAt = row.created_at || ''
  userDetailModal.value.region = '—'
  userDetailModal.value.portfolios = []
  try {
    const { supabase } = await import('../../api/supabase.js')
    if (!supabase) {
      userDetailModal.value.error = '当前环境未连接数据库，无法查看用户详情'
      return
    }
    // 注册地区：取该用户 visitor_logs 中出现最频繁的地区（IP 解析所得，无独立注册地区字段）
    const { data: logs, error: eLog } = await supabase
      .from('visitor_logs')
      .select('region')
      .eq('email', row.user_email)
      .not('region', 'is', null)
      .limit(200)
    if (!eLog && logs && logs.length) {
      const freq = {}
      for (const l of logs) freq[l.region] = (freq[l.region] || 0) + 1
      const top = Object.entries(freq).sort((a, b) => b[1] - a[1])[0]
      userDetailModal.value.region = top ? (normalizeRegion(top[0]) || '—') : '—'
    }
    // 组合信息（仅自建组合可见；AI 组合存于客户端不可见）
    // 脱敏后访客邮箱不再入库，非邮箱格式（如「已登录访客」）跳过组合查询
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.user_email || '')) {
      userDetailModal.value.portfolios = []
    } else {
      const { data, error } = await supabase.rpc('get_user_portfolios_by_email', { p_email: row.user_email })
      if (error) {
        userDetailModal.value.error = '仅管理员可查看用户组合明细'
        return
      }
      const rows = Array.isArray(data) ? data : []
      userDetailModal.value.portfolios = rows.filter(r => !r.is_ai)
    }
  } catch (e) {
    userDetailModal.value.error = '仅管理员可查看用户组合明细'
  } finally {
    userDetailModal.value.loading = false
  }
}

// 表定义
const tables = [
  { key: 'fund_combined', name: '基金综合数据表', desc: '基金分类(t0/t1)、详情(公司/规模/费率)、收益(ytd~r5y)、风险(dd1y/sr1y)、评分(k_all/score_grade/k3m~k10) — 核心合并表，20,860条', rows: 20860 },
  { key: 'fund_scores', name: '基金评分表（完整版）', desc: '每日更新：基金代码/名称/基金经理/管理人/分类(一级+二级)/净值规模/份额规模/管理费率/托管费率/销售服务费率/成立日期 → 阶段收益(ytd~r10y/成立以来) → 阶段回撤(dd1y~dd5y) → 阶段夏普(sr1y~sr5y) → 基金评分(k3m~k_all/score_grade) → 资产配置(股票/债券/现金占比) → 规模变动(申购/赎回/净份额/总份额/净资产/变动率) → 持有人结构(机构/个人/内部持有比例)，58列完整数据', rows: 20860 },
  { key: 'fund_indices', name: '基金指数表（万得 Wind）', desc: '万得(Wind)基金指数：代码/名称/分类/类型 + 基本信息(发布日期/成分数量/加权方式/收益方式) + 市场表现(近1周~成立以来收益率) + 历年表现(年度收益) + 估值分析(总市值/流通市值/市盈率/净利率/股息率/Beta/波动率/换手率)，14条', rows: 14 },
  { key: 'fund_scores_test', name: '基金评分测试表', desc: 'fund_scores 的测试副本，结构与生产表一致。新抓取数据先写入此表验证无误后再导入生产环境', rows: 0 },
  { key: 'fund_quarterly_scores', name: '季度评分表', desc: '基于季报数据的各时间窗口评分（3m/6m/1y/2y/3y/5y/7y/10y）+ 原始季度数据JSON', rows: 18584 },
  { key: 'macro_history', name: '宏观历史数据表', desc: '中国10年国债(cn10y)、美国10年国债(us10y)、Shibor、CPI、M2历史数据，覆盖1996-至今', rows: 24109 },
  { key: 'tougu_products', name: '投顾产品表', desc: '天天基金/华宝/盈米/新浪仓石四来源基金投顾产品，含收益率、最大回撤、标签分类', rows: 103 },
  { key: 'fund_scores_meta', name: '评分元数据表', desc: '评分更新时间、基金总数、有评分数、净值日期等元信息', rows: 2 },
  { key: 'config', name: '配置表', desc: '全站配置项（键值对，含meta/timestamp）', rows: 3 },
  { key: 'index_pe_history', name: '指数PE历史表', desc: '沪深300等指数的PE/PB历史估值数据', rows: 0 },
  { key: 'site_stats', name: '站点统计表', desc: '网站访问量统计', rows: 1 },
  { key: 'user_portfolios', name: '用户组合表', desc: '用户自建智能组合（含portfolio_data JSON）', rows: 3, sensitive: true },
  { key: 'user_profiles', name: '用户档案表', desc: '用户注册信息', rows: 0, sensitive: true },
  { key: 'fund_tags', name: '热门标签表', desc: '热门基金标签（行业/概念），含标签名/类型/近1年板块收益/排序，来源东财 ZTJJ 接口', rows: 158 },
  { key: 'fund_tag_funds', name: '标签-基金映射表', desc: '每个热门标签关联的基金列表（代码/名称/类型/近1年收益/排序），来源东财 ZTJJ GetBKRelTopicFundNew 接口', rows: 1847 },
  { key: 'fund_tag_perf', name: '主题板块涨跌表', desc: '154个热门行业/概念板块的板块级涨跌幅：日涨跌(D)/近1周(W)/近1月(M)/近3月(Q)/近1年(Y)/今年来(SY) + 各周期排名 + 板块总数，来源东财 ZTJJ GetBKDetailInfoNew 接口（板块级真实涨跌，非基金个体均值），热门基金排序/阶段选择的数据基础', rows: 154 },
  { key: 'ai_pk_models', name: 'AI大PK 模型表', desc: 'AI 大PK 参赛模型信息（模型名/厂商/描述/状态）', rows: 0 },
  { key: 'ai_pk_picks', name: 'AI大PK 选基表', desc: '各 AI 模型每期选出的基金及权重（基于 fund_scores 真实数据）', rows: 0 },
  { key: 'factor_scores', name: '风格因子评分表（生产）', desc: '股票/债券/商品风格因子性价比评分（估值分/动量分/综合信号）', rows: 0 },
  { key: 'factor_scores_test', name: '风格因子评分测试表', desc: 'factor_scores 的测试副本，抓取数据先写入此表验证', rows: 0 },
  { key: 'style_factors', name: '风格因子明细表', desc: '风格因子原始明细数据（指数代码/名称/PE/PB/历史分位/收益）', rows: 0 },
  { key: 'jqr_indicators', name: '特色指标表（生产）', desc: '市场情绪特色指标（恐惧贪婪/估值温度计/新发基金/股债差/破净率/证券化率）', rows: 0 },
  { key: 'jqr_indicators_test', name: '特色指标测试表', desc: 'jqr_indicators 的测试副本，抓取数据先写入此表验证', rows: 0 },
  { key: 'etf_returns', name: 'ETF 收益率表', desc: 'ETF 各周期收益率数据（代码/名称/近1周~成立以来/规模）', rows: 0 },
  { key: 'fund_category_indices', name: '基金分类指数表', desc: '各基金分类对应的指数行情（分类名/指数代码/点位/各周期收益）', rows: 0 },
  { key: 'fund_scores_staging', name: '评分暂存表（staging）', desc: 'fund_scores 的 staging 暂存表，每日抓取先写入并经严格校验后原子切换到生产，通常为临时状态', rows: 0 },
  { key: 'stock_scores', name: '股票评分表（生产）', desc: '沪深京 A 股 + 港股全市场股票评分主表（靠谱成长指数 v1，五维模型），由 fetch_stock_scores 抓取、promote_stock_scores 切到生产，股票 PK 选股数据基础', rows: 0 },
  { key: 'stock_scores_staging', name: '股票评分暂存表', desc: 'stock_scores 的 staging 暂存表，抓取先写入此表校验后再切到生产', rows: 0 },
  { key: 'stock_scores_test', name: '股票评分测试表', desc: 'stock_scores 的测试副本，结构与生产表一致', rows: 0 },
  { key: 'stock_pk_models', name: '股票PK模型表', desc: '股票 PK 参赛模型信息（模型名/厂商/描述/状态）', rows: 0 },
  { key: 'stock_pk_picks', name: '股票PK选股表', desc: '各模型每期选出的股票及权重（基于 stock_scores 真实数据）', rows: 0 },
]

// ——— 私有下载 ———
// 导出文件存放在 Supabase Storage 私有桶 downloads，RLS 只放行「已登录 + 管理员权限」的账户；
// 前端不再使用静态直链（那等于匿名可下载），改为带会话 JWT 经同源代理分片取回，见 src/api/downloads.js
const canDownload = computed(() => isOwner.value)
const downloadingKey = ref(null)
const downloadPercent = ref(0)
const downloadError = ref('')

async function downloadTable(t) {
  if (downloadingKey.value) return
  downloadError.value = ''
  downloadPercent.value = 0
  downloadingKey.value = t.key
  const filename = t.key + '.xlsx'
  try {
    const blob = await fetchPrivateFile(filename, (ratio) => {
      downloadPercent.value = Math.round(ratio * 100)
    })
    saveBlob(blob, filename)
    downloadPercent.value = 100
  } catch (e) {
    downloadError.value = filename + '：' + ((e && e.message) || '下载失败')
    console.error('[data-center] download failed', filename, e)
  } finally {
    downloadingKey.value = null
  }
}

const visibleTables = computed(() => {
  const idx = tableData.value || {}
  const idxKeys = Object.keys(idx)
  let base
  if (idxKeys.length > 0) {
    // 以 index.json（导出脚本产物）为准，自动包含所有已导出表（含后续新建表）
    base = idxKeys.slice().sort().map(key => {
      const meta = idx[key] || {}
      const local = tables.find(t => t.key === key) || {}
      return {
        key,
        name: meta.name || local.name || key,
        // 合规：表描述以「随代码打包的内置文案」优先，避免云端 index.json 里的旧文案
        // （如含短周期评分列名）在合规整改后被重新展示出来。
        desc: local.desc || meta.desc || '',
        rows: meta.rows != null ? meta.rows : (local.rows ?? null),
        sensitive: meta.sensitive != null ? meta.sensitive : (local.sensitive || false),
        size: meta.size_mb != null ? meta.size_mb : null,
      }
    })
  } else {
    // 索引文件未加载时回退到内置表清单
    base = tables.map(t => ({ ...t, size: null }))
  }
  // 下载权限不再挂在每行上：统一由 canDownload（= 管理员）控制，字节流由私有桶按会话授权返回
  return base
})

function formatNum(n) {
  if (n === 0) return '0'
  if (n == null) return '—'
  return n.toLocaleString('zh-CN')
}

function formatSizeMB(mb) {
  if (mb == null) return '—'
  if (mb === 0) return '0 MB'
  if (mb >= 1) return mb.toFixed(2) + ' MB'
  return (mb * 1024).toFixed(0) + ' KB'
}

// 简报状态标签文案
function statusLabel(s) {
  const m = {
    success: '成功', ok: '完成', done: '已完成',
    error: '失败', fail: '失败', failed: '失败',
    running: '运行中', pending: '等待',
    cancelled: '已取消', canceled: '已取消',
    skipped: '跳过',
  }
  return m[String(s || '').toLowerCase()] || (s || '—')
}

// 状态归一化（后端可能写 failed/ok/canceled 等别名，统一为展示用的规范值）
function normStatus(s) {
  const m = {
    success: 'success', ok: 'success', done: 'success',
    error: 'error', fail: 'error', failed: 'error',
    running: 'running', pending: 'pending',
    cancelled: 'cancelled', canceled: 'cancelled',
    skipped: 'skipped',
  }
  return m[String(s || '').toLowerCase()] || 'pending'
}

// 状态徽章样式类
function badgeClass(s) {
  const st = normStatus(s)
  if (st === 'success') return 'status-ok'
  if (st === 'error') return 'status-error'
  if (st === 'cancelled') return 'status-cancelled'
  if (st === 'running') return 'status-running'
  if (st === 'skipped') return 'status-skipped'
  return 'status-pending'
}
// 时间格式化
function fmtTime(v) {
  if (!v) return '—'
  try { return new Date(v).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) }
  catch { return String(v) }
}
// 耗时格式化（秒→可读）
function formatDuration(sec) {
  if (!sec) return '—'
  const n = Number(sec)
  if (isNaN(n)) return String(sec)
  if (n < 60) return Math.round(n) + 's'
  if (n < 3600) return Math.floor(n / 60) + 'm' + Math.round(n % 60) + 's'
  return Math.floor(n / 3600) + 'h' + Math.round((n % 3600) / 60) + 'm'
}

// ETL 步骤说明 + 进度/超时判定
const ETL_STEP_INFO = {
  fetch_return_all: { title: '基金收益数据', desc: '抓取全市场公募基金各周期收益率、回撤与夏普比率' },
  fetch_tsdata_risk: { title: '风险指标时序', desc: '抓取最大回撤、波动率等风险指标时序数据' },
  fetch_fund_basic_info: { title: '基金基础信息', desc: '抓取基金规模、费率、经理、成立日期等基础资料' },
  fetch_currency_funds: { title: '货币型基金', desc: '抓取货币型基金收益与规模数据' },
  fetch_risk_indicators: { title: '特色风险指标', desc: '抓取恐惧贪婪指数、估值温度计等市场情绪指标' },
  fetch_and_import_funds: { title: '基金列表导入', desc: '抓取基金列表与分类并导入评分库' },
  export_fund_details: { title: '导出数据文件', desc: '将最新数据导出为 Excel 并发布到数据下载中心' },
  fetch_stock_scores: { title: '股票评分抓取', desc: '抓取沪深京 A 股 + 港股全市场行情与财务数据，按五维模型（成长/质量/健康/估值/动量）评分，写入 stock_scores 暂存表' },
  promote_stock_scores: { title: '股票评分切换', desc: '校验并原子切换到 stock_scores 生产表，刷新 stock_pk_models / stock_pk_picks' },
  run_stock_pk_monthly: { title: '股票PK每周重选', desc: '每周自动重选股票 PK 组合（真实 LLM 选股或规则兜底）' },
  stock_pk: { title: '股票PK选股', desc: '生成当期股票 PK 推荐组合' },
  // —— 两条基金自动更新流水线（方案B）写入的简报步骤 ——
  '评分流水线 · 抓取基金数据': { title: '基金评分 · 抓取与评分', desc: '抓取全市场基金收益/风险指标，重算 V7 靠谱分写入 staging 临时表' },
  '评分流水线 · 评分切换(promote)': { title: '基金评分 · 原子切换生产', desc: '校验 staging 并原子切换到 fund_scores 生产表（守卫拦截则生产不变）' },
  '评分流水线 · 收尾(校验/导出)': { title: '基金评分 · 收尾校验导出', desc: '经理回填、数据校验、导出 Excel/全部表、特色指标与标签同步' },
  '评分流水线 · 前端部署': { title: '基金评分 · 前端部署', desc: '构建站点并部署 EdgeOne Pages（含 functions）' },
  '配置季度 · 资产配置分片': { title: '配置季度 · 资产配置分片', desc: '分片并行抓取资产配置/规模/持有人并直写生产 12 列（--to-prod）' },
  '配置季度 · 季度评分分片': { title: '配置季度 · 季度评分分片', desc: '分片并行刷新 fund_quarterly_scores 季度净值数据' },
  '配置季度 · 季度评分切换': { title: '配置季度 · 季度评分切换', desc: '读库统一重算横截面季度评分（--score-only）' },
  '配置季度 · 合并表重建': { title: '配置季度 · 合并表重建', desc: '基于最新季度评分重建 fund_combined 合并表' },
  '指数评分 · 每日更新': { title: '指数评分 · 每日更新', desc: '抓取中证指数行情与估值（PE/PB 历史分位），算五维评分并原子切换 index_scores 生产表；云 IP 受 WAF 限制时护栏保持上一版本（状态显示「跳过 / 限流兜底」）。' },
}
function stepInfo(name) {
  if (ETL_STEP_INFO[name]) return ETL_STEP_INFO[name]
  // 矩阵分片步骤名形如 "配置季度 · 资产配置分片 #3"，去掉 " #N" 后缀再查
  const base = String(name || '').split(' #')[0]
  if (ETL_STEP_INFO[base]) return ETL_STEP_INFO[base]
  return { title: name || '未知步骤', desc: 'ETL 数据处理步骤' }
}
const ETL_OVERTIME_MIN = 30
// 根据真实报错信息推断解决建议
function inferSuggestion(err, stepName) {
  const e = String(err || '').toLowerCase()
  if (!e) return '查看 ETL 运行日志定位错误，必要时手动重跑该步骤。'
  if (e.includes('rate') || e.includes('429') || e.includes('限流') || e.includes('too many')) {
    return '数据源（东财）触发限流，建议稍后重跑或降低并发请求频率。'
  }
  if (e.includes('timeout') || e.includes('timed out') || e.includes('超时') || e.includes('etimedout')) {
    return '请求超时，建议检查服务器到数据源 / Supabase 的网络连通性后重跑。'
  }
  if (e.includes('econnrefused') || e.includes('enotfound') || e.includes('connection') || e.includes('连接') || e.includes('refused')) {
    return '数据库连接失败，请检查 Supabase 连接串与网络，确认服务可达后重跑。'
  }
  if (e.includes('401') || e.includes('403') || e.includes('unauthorized') || e.includes('鉴权') || e.includes('token') || e.includes('forbidden') || e.includes('过期')) {
    return '接口鉴权失败，请检查 API Token / 密钥是否过期或被重置。'
  }
  if (e.includes('500') || e.includes('502') || e.includes('503') || e.includes('504') || e.includes('服务器') || e.includes('bad gateway') || e.includes('service unavailable')) {
    return '上游服务器异常，建议稍后重试该步骤。'
  }
  if (e.includes('empty') || e.includes('no data') || e.includes('null') || e.includes('空') || e.includes('无数据')) {
    return '数据源返回为空，可能当日数据尚未发布或接口字段变更，确认后重跑。'
  }
  return `查看 ETL 运行日志定位具体错误，必要时手动重跑该步骤（${stepName || '对应'}）。`
}
function stepView(log) {
  const info = stepInfo(log.step_name)
  const status = normStatus(log.status)
  let pct = 0, state = 'pending', reason = '', suggestion = ''
  const start = log.start_time ? new Date(log.start_time).getTime() : null
  const elapsedMin = start != null ? (Date.now() - start) / 60000 : null
  if (status === 'success') {
    pct = 100; state = 'ok'
  } else if (status === 'error') {
    pct = 100; state = 'error'
    reason = log.error_message || '执行失败，详见 ETL 运行日志'
    suggestion = inferSuggestion(log.error_message, log.step_name)
  } else if (status === 'cancelled') {
    pct = 100; state = 'error'
    reason = log.error_message || '任务被取消：可能因 GitHub Actions 超时（job 的 timeout-minutes 触发）或被手动取消。'
    suggestion = '若是超时：检查该步骤抓取量/并发是否过大、是否需要提高 timeout-minutes；若是被取消：确认是否有人手动取消了本次 run。可到 GitHub Actions 查看对应 run 日志。'
  } else if (status === 'skipped') {
    pct = 0; state = 'pending'
    reason = log.error_message || '该步骤被跳过（上游失败触发 fail-fast，或条件不满足）。'
    suggestion = '通常因同流水线前序步骤失败而跳过，请优先处理上游失败步骤。'
  } else if (status === 'running') {
    state = 'running'
    if (elapsedMin != null && elapsedMin > ETL_OVERTIME_MIN) {
      state = 'overtime'
      reason = `任务疑似超时：自 ${fmtTime(log.start_time)} 起已约 ${Math.round(elapsedMin)} 分钟仍未完成（单步通常几分钟内结束）。`
      suggestion = '常见原因：数据源限流(东财 push2)、网络超时、Supabase 连接中断或服务进程异常。建议重跑 ETL 或检查服务。'
    } else {
      pct = 100
    }
  } else {
    state = 'pending'; pct = 0
  }
  return { title: info.title, desc: info.desc, pct, state, reason, suggestion, status }
}

async function loadIndex() {
  try {
    // index.json 与各表 xlsx 一同存放在私有桶 downloads，同样需要管理员权限的会话才能读取
    const blob = await fetchPrivateFile('index.json')
    const data = JSON.parse(await blob.text())
    tableData.value = data.tables || {}
    updateTime.value = data.updated_at ? new Date(data.updated_at).toLocaleString('zh-CN') : ''
  } catch (e) {
    console.log('加载索引文件失败，使用默认值', e)
  }
}

// 加载每日 ETL 运行简报（多日视图：固定最近 ETL_BRIEF_DAYS 天，按 run_date 分组；窗口内无记录的天标记为「未运行」）
const ETL_BRIEF_DAYS = 7
async function loadEtlBrief() {
  try {
    const { supabase } = await import('../../api/supabase.js')
    if (!supabase) { etlBriefReady.value = true; return }

    // 生成最近 N 天窗口（截止今天，含今天），格式 YYYY-MM-DD
    const today = new Date()
    const windowDates = []
    for (let i = ETL_BRIEF_DAYS - 1; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      windowDates.push(dateKeyOf(d))
    }
    const windowStart = windowDates[0]

    // 取窗口内（含）的 ETL 记录，按 run_date 分组
    const { data: rows, error } = await supabase
      .from('etl_run_log')
      .select('*')
      .not('run_date', 'is', null)
      .gte('run_date', windowStart)
      .order('run_date', { ascending: false })
      .order('id', { ascending: true })

    if (error || !rows) {
      etlLogs.value = []
      etlBriefReady.value = true
      return
    }
    etlLogs.value = rows || []

    // 按 run_date 分组
    const grouped = {}
    for (const row of rows) {
      const d = row.run_date || 'unknown'
      if (!grouped[d]) grouped[d] = []
      grouped[d].push(row)
    }

    // 生成日期汇总 + 分组映射（含窗口内无记录的天，标记为「缺/未运行」）
    const summaries = []
    // etlLogByDate 按「最新→最旧」顺序渲染
    const byDateNewestFirst = {}
    for (let i = windowDates.length - 1; i >= 0; i--) {
      const d = windowDates[i]
      const logs = grouped[d] || []
      byDateNewestFirst[d] = logs
      if (logs.length === 0) {
        summaries.push({ date: d, total: 0, okCount: 0, errCount: 0, runCount: 0, allOk: false, hasError: false, hasRunning: false, missing: true })
      } else {
        const okCount = logs.filter((l) => l.status === 'success').length
        const errCount = logs.filter((l) => l.status === 'error').length
        const runCount = logs.filter((l) => l.status === 'running').length
        summaries.push({ date: d, total: logs.length, okCount, errCount, runCount,
          allOk: errCount === 0 && runCount === 0 && okCount > 0,
          hasError: errCount > 0, hasRunning: runCount > 0, missing: false })
      }
    }
    etlLogByDate.value = byDateNewestFirst
    etlDaySummaries.value = summaries

    // 默认展开最新一天（今天）
    const expandedInit = {}
    if (windowDates.length > 0) expandedInit[windowDates[windowDates.length - 1]] = true
    dayExpanded.value = expandedInit

    // 最近执行时间取窗口内最后一条的 created_at 或 start_time
    if (rows.length > 0) {
      const last = rows[rows.length - 1]
      etlLastRunTime.value = fmtTime(last.created_at || last.start_time)
    }
    etlBriefReady.value = true
  } catch (e) {
    console.warn('[DataCenter] 加载 ETL 简报失败', e)
    etlBriefReady.value = true
  }
}

// 多日视图辅助函数
function toggleDateExpand(dateKey) {
  dayExpanded.value[dateKey] = !dayExpanded.value[dateKey]
}

function formatDateLabel(dateKey) {
  // "2026-07-15" → "7月15日"
  try {
    const [y, m, d] = dateKey.split('-')
    return `${parseInt(m)}月${parseInt(d)}日`
  } catch { return dateKey }
}

function dateKeyOf(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function getDaySummary(dayGroup) {
  if (!dayGroup || dayGroup.length === 0) return '未运行'
  const ok = dayGroup.filter(l => normStatus(l.status) === 'success').length
  const err = dayGroup.filter(l => normStatus(l.status) === 'error' || normStatus(l.status) === 'cancelled').length
  const running = dayGroup.filter(l => normStatus(l.status) === 'running').length
  const skipped = dayGroup.filter(l => normStatus(l.status) === 'skipped').length
  if (err > 0) return `失败 ${err}/${dayGroup.length}`
  if (running > 0) return `运行中 ${ok}/${dayGroup.length}`
  if (skipped > 0) return `跳过 ${skipped}/${dayGroup.length}`
  return `完成 ${ok}/${dayGroup.length}`
}

function getDayStatusClass(dayGroup) {
  if (!dayGroup || dayGroup.length === 0) return 'day-missing'
  const hasErr = dayGroup.some(l => normStatus(l.status) === 'error' || normStatus(l.status) === 'cancelled')
  const hasRunning = dayGroup.some(l => normStatus(l.status) === 'running')
  if (hasErr) return 'day-error'
  if (hasRunning) return 'day-running'
  return 'day-ok'
}

// 未更新成功原因说明（针对「未运行」——当日无任何 etl_run_log 记录）
// 注意：仅在当天确实没有任何记录时显示；若流水线已写入记录，则失败原因会直接显示在「说明」列。
function getMissingReason(dateKey) {
  try {
    const today = dateKeyOf(new Date())
    if (dateKey === today) {
      const now = new Date()
      const beforeStart = !(now.getHours() > 21 || (now.getHours() === 21 && now.getMinutes() >= 30))
      if (beforeStart) {
        return '尚未到当日最早定时执行时间（基金评分 21:30 起，指数评分 00:40 收尾），属正常等待。每日流水线：基金 21:30 / 配置 22:30 / 股票 23:20 / 指数 00:40（北京时间）。'
      }
      return '已过执行窗口但无任何运行记录：流水线可能未触发，或启动即失败尚未写入 etl_run_log。可到 GitHub Actions 查看对应 workflow。注：估值页为实时拉取、不落库，无需 ETL 记录。'
    }
    return '当日 ETL 未执行或启动即失败，未产生任何运行记录。常见原因：cron 被延迟/跳过、仓库 Actions 被禁用、运行环境初始化失败。估值页实时拉取、不落库，其缺位不在此列。'
  } catch {
    return '当日无任何运行记录，ETL 可能未触发或启动即失败。'
  }
}

// 未更新成功原因的简短版（用于折叠态日期行的内联提示）
function getMissingReasonShort(dateKey) {
  try {
    const today = dateKeyOf(new Date())
    if (dateKey === today) {
      const now = new Date()
      const passedSchedule = now.getHours() > 21 || (now.getHours() === 21 && now.getMinutes() >= 30)
      return passedSchedule ? '尚未产生运行记录（可能未触发或启动即失败）' : '未到 21:30 执行时间'
    }
    return '当日无运行记录（可能未触发或启动即失败）'
  } catch { return '未产生运行记录' }
}

// 地区字符串规范化：去相邻重复词（ipwho.is 常返回 "Hong Kong Hong Kong, Hong Kong"），
// 并按国家规范表述港澳台（中国香港 / 中国台湾 / 中国澳门）
function normalizeRegion(s) {
  if (!s) return ''
  let t = String(s).trim()
  if (!t) return ''
  // 港澳台规范表述（先做映射，再去重）
  t = t.replace(/Hong\s*Kong/gi, '中国香港')
       .replace(/Macao|Macau/gi, '中国澳门')
       .replace(/Taiwan/gi, '中国台湾')
  // 拆分为 词/逗号 序列，去掉相邻重复
  const tokens = t.split(/(\s*,\s*|\s+)/).map(x => x.trim()).filter(x => x && x !== ',')
  const out = []
  for (const tk of tokens) { if (out[out.length - 1] !== tk) out.push(tk) }
  return out.join(' ').trim()
}

// 根据 IP 地址补全地区（双保险：先 ipwho.is 国际库，失败则用国内库兜底）
// 采用小并发（4 路）避免免费接口突发限流导致整批解析失败
async function enrichRegions(list) {
  const ips = [...new Set(list.filter(v => v.ip && v.ip !== '—' && (v.region === '—' || !v.region)).map(v => v.ip))]
  if (ips.length === 0) return
  const resolveOne = async (ip) => {
    // 第一道防线：ipwho.is（国际，覆盖全球）
    let text = await resolveIP_1(ip)
    // 第二道防线：国内库（太平洋电脑网）兜底
    if (!text) text = await resolveIP_2(ip)
    if (!text) return
    const region = normalizeRegion(text)
    if (!region) return
    list.forEach(v => { if (v.ip === ip && (v.region === '—' || !v.region)) v.region = region })
  }
  // 并发池：每次最多 4 个请求
  const POOL = 4
  for (let i = 0; i < ips.length; i += POOL) {
    await Promise.all(ips.slice(i, i + POOL).map(resolveOne))
  }
}

// 第一道：ipwho.is（国际源）
async function resolveIP_1(ip) {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4000)
    const r = await fetch('https://ipwho.is/' + encodeURIComponent(ip), { signal: ctrl.signal })
    clearTimeout(timer)
    if (!r.ok) return null
    const d = await r.json()
    if (!d || d.success === false) return null
    const loc = [d.region, d.city].filter(Boolean).join(' ')
    const text = (d.country === 'China' || d.country_code === 'CN')
      ? (loc || d.country)
      : (loc ? loc + ', ' + d.country : d.country)
    return text || null
  } catch (_) { return null }
}

// 第二道：国内库（ip.useragentinfo.com，中文输出，对国内 IP 命中率高）
async function resolveIP_2(ip) {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5000)
    // 太平洋电脑网 IP 查询接口（JSONP/JSON 均支持，返回中文省市）
    const r = await fetch('https://whois.pconline.com.cn/ipJson.jsp?ip=' + encodeURIComponent(ip) + '&json=true', { signal: ctrl.signal })
    clearTimeout(timer)
    if (!r.ok) return null
    const d = await r.json()
    if (!d || d.pro === undefined) return null
    // 返回格式: { pro: "省份", city: "城市", addr: "..." }
    const loc = [d.pro, d.city].filter(Boolean).join(' ')
    return loc || null
  } catch (_) { return null }
}

// 加载用户分析（从 visitor_logs 读取当日访问，统计活跃用户与清单）
async function loadUserAnalytics() {
  try {
    const { supabase } = await import('../../api/supabase.js')
    if (!supabase) { userAnalyticsReady.value = true; return }
    const now = new Date()
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
    const fifteenAgo = new Date(now.getTime() - 15 * 60 * 1000).toISOString()
    const { data, error } = await supabase
      .from('visitor_logs')
      .select('email, ip_address, region, page_path, visit_time')
      .gte('visit_time', startOfDay)
      .order('visit_time', { ascending: false })
      .limit(1000)
    if (error || !data) { userAnalyticsReady.value = true; return }
    const keyOf = (r) => (r.email && r.email !== 'anonymous') ? ('e:' + r.email) : ('ip:' + (r.ip_address || 'unknown'))
    const recent = data.filter(r => new Date(r.visit_time) >= new Date(fifteenAgo))
    activeNow.value = new Set(recent.map(keyOf)).size
    activeToday.value = new Set(data.map(keyOf)).size
    const map = new Map()
    for (const r of data) {
      const k = keyOf(r)
      if (!map.has(k)) map.set(k, { email: r.email, ip: r.ip_address || null, region: r.region || '', paths: new Set(), min: r.visit_time, max: r.visit_time })
      const u = map.get(k)
      // 同一用户的 IP / 地区可能分散在多条日志（不同写入路径，部分行为空），取最完整的一条补全
      if (!u.ip && r.ip_address) u.ip = r.ip_address
      if (!u.region && r.region) u.region = r.region
      if (r.page_path) u.paths.add(r.page_path)
      if (r.visit_time < u.min) u.min = r.visit_time
      if (r.visit_time > u.max) u.max = r.visit_time
    }
    const list = [...map.values()].map(u => ({
      name: (u.email && u.email !== 'anonymous') ? (u.email === 'authenticated' ? '已登录访客' : u.email) : '匿名访客',
      email: u.email,
      ip: u.ip || '—',
      region: normalizeRegion(u.region) || '',
      firstVisit: u.min,
      durationMin: Math.max(0, Math.round((new Date(u.max) - new Date(u.min)) / 60000)),
      paths: [...u.paths]
    }))
    await enrichRegions(list)
    visitorList.value = list
    userAnalyticsReady.value = true
  } catch (e) {
    console.warn('[DataCenter] 加载用户分析失败', e)
    userAnalyticsReady.value = true
  }
}

// ========== 用户权限管理 ==========
// 用户名展示：手机号注册用户的 user_email 为合成邮箱（如 8613800138000@dachu.user，
// 历史账号为 @allfund.user），去掉后缀只显示手机号；微信登录用户为 wx_xxx@dachu.wechat
// （历史为 @allfund.wechat），显示为「微信用户」；真实邮箱（如管理员）原样显示。
function displayUsername(email) {
  if (!email) return '—'
  if (email === 'authenticated') return '已登录访客'
  if (email.endsWith('@dachu.wechat') || email.endsWith('@allfund.wechat')) return '微信用户'
  if (email.endsWith('@dachu.user')) return email.slice(0, -'@dachu.user'.length)
  if (email.endsWith('@allfund.user')) return email.slice(0, -'@allfund.user'.length)
  return email
}

async function loadPermissionsList() {
  // 防御：主管理员邮箱始终放行（不依赖 permissions 异步加载）
  const ownerOk = isOwner.value
  const email = user?.email || ''
  console.log('[perm] loadPermissionsList: isOwner=' + ownerOk + ' email=' + email)
  if (!ownerOk) return
  permLoading.value = true
  try {
    const { supabase } = await import('../../api/supabase.js')
    if (!supabase) { console.warn('[perm] supabase client not ready'); permUsers.value = []; return }
    // 全部注册用户（app_users，由 auth.users 触发器自动写入）
    const { data: users, error: e1 } = await supabase
      .from('app_users')
      .select('id, user_email, created_at')
      .order('created_at', { ascending: false })
    console.log('[perm] app_users query: count=' + (users?.length || 0) + ' error=' + (e1?.message || 'none'))
    if (e1) { console.error('[perm] app_users error', e1); permUsers.value = []; return }
    // 已授予的权限（可能为空）
    const { data: perms, error: e2 } = await supabase
      .from('user_permissions')
      .select('user_email, is_admin, enabled_features, granted_by')
    if (e2) { console.error('[perm] perms error', e2); permUsers.value = []; return }
    const permMap = {}
    ;(perms || []).forEach(p => { permMap[p.user_email] = p })
    permUsers.value = (users || []).map(u => {
      const p = permMap[u.user_email] || {}
      const isAdminRow = u.user_email === adminEmail || !!p.is_admin
      // 管理员以「开通功能」中的 admin 选项呈现（与 is_admin 字段双向同步）
      const feats = new Set(Array.isArray(p.enabled_features) ? p.enabled_features.filter(f => f !== 'all') : [])
      if (isAdminRow) feats.add('admin')
      return {
        user_email: u.user_email,
        user_id: u.id,
        created_at: u.created_at,
        _features: [...feats],
        granted_by: p.granted_by || null,
        _saving: false,
      }
    })
  } catch (e) {
    console.error('[perm] load error', e)
    permUsers.value = []
  } finally {
    permLoading.value = false
  }
}

// 删除账号本体：调用 admin-delete-user Edge Function 删除 auth.users 记录。
// app_users.id 外键 ON DELETE CASCADE，账号删除后用户列表行自动消失。
// 仅主管理员（57502460@qq.com）可调用，Edge Function 侧二次校验。
async function deleteUserAccount(email) {
  const { supabase, rewriteSupabaseUrl } = await import('../../api/supabase.js')
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('未登录或会话已过期')
  const url = rewriteSupabaseUrl(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-delete-user`)
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ email }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

// 踢出用户：调用 Edge Function 永久删除该账号（仅管理员）
async function kickUser(v) {
  if (!v.email || v.email === 'anonymous') return
  const ok = await confirm('踢出用户', `确定要踢出用户「${displayUsername(v.email)}」吗？此操作将永久删除该账号及其全部数据，不可恢复。`)
  if (!ok) return
  try {
    await deleteUserAccount(v.email)
    toast('已踢出用户 ' + displayUsername(v.email), 'success')
    visitorList.value = visitorList.value.filter(x => x.email !== v.email)
    // 同步刷新权限列表（该用户可能已在 user_permissions 中有记录）
    await loadPermissionsList()
  } catch (e) {
    toast('踢出失败：' + (e?.message || e), 'error')
  }
}

// 拉黑用户：写入 blocked_users，该用户下次访问将被强制登出（仅管理员）
async function blockVisitor(email) {
  if (!email || email === 'anonymous') return
  try {
    await blockUser(email)
    toast('已拉黑 ' + displayUsername(email), 'success')
  } catch (e) {
    toast('拉黑失败：' + (e?.message || e), 'error')
  }
}

async function addPermission() {
  const email = (newEmail.value || '').trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    permMsg.value = '请输入有效的邮箱地址'
    permMsgType.value = 'perm-msg--error'
    return
  }
  permSaving.value = true
  permMsg.value = ''
  try {
    await savePermissions(email, { is_admin: newFeatures.value.includes('admin'), enabled_features: [...newFeatures.value] })
    newEmail.value = ''
    newFeatures.value = []
    await loadPermissionsList()
    permMsg.value = `已为 ${email} 保存权限`
    permMsgType.value = 'perm-msg--ok'
  } catch (e) {
    permMsg.value = '保存失败：' + (e?.message || '未知错误')
    permMsgType.value = 'perm-msg--error'
  } finally {
    permSaving.value = false
  }
}

async function saveRow(row) {
  row._saving = true
  permMsg.value = ''
  try {
    await savePermissions(row.user_email, { is_admin: row._features.includes('admin'), enabled_features: [...row._features] })
    await loadPermissionsList()
    permMsg.value = `已更新 ${row.user_email} 的权限`
    permMsgType.value = 'perm-msg--ok'
  } catch (e) {
    permMsg.value = '保存失败：' + (e?.message || '未知错误')
    permMsgType.value = 'perm-msg--error'
  } finally {
    row._saving = false
  }
}

// 删除用户：① 删除账号本体（auth.users → app_users 级联删除）② 清理 user_permissions 残留记录。
// ⚠️ 历史 bug：旧实现只 deletePermissions()，而列表数据来自 app_users，
//    未在 user_permissions 中建档的用户（注册后从未授权）删了权限表 0 行也不报错，
//    刷新后用户依然在列表里 —— 表现为「点击删除按钮无效」。现改为先删账号。
async function removeRow(row) {
  const email = row.user_email
  if (!email) return
  if (email === adminEmail) { permMsg.value = '主管理员账号不可删除'; permMsgType.value = 'perm-msg--error'; return }
  const ok = await confirm('确定删除用户？', `将永久删除用户「${displayUsername(email)}」的账号及其全部数据（含已开通的功能权限），不可恢复。`)
  if (!ok) return
  row._saving = true
  permMsg.value = ''
  try {
    let accountErr = null
    try {
      await deleteUserAccount(email)
    } catch (e) {
      accountErr = e
    }
    if (accountErr) {
      // 账号不存在（例如仅手工添加过权限、从未注册成功的邮箱）→ 至少把权限记录清掉
      const msg = String(accountErr?.message || '')
      if (!/user not found|404|not found/i.test(msg)) throw accountErr
    }
    // 清权限残留（无记录时 PostgREST 不报错，属预期）
    try {
      await deletePermissions(email)
    } catch (e) {
      console.warn('[perm] 清理权限记录失败（可能本就没记录）', e)
    }
    await loadPermissionsList()
    permMsg.value = accountErr
      ? `账号不存在，已清理 ${displayUsername(email)} 的权限记录`
      : `已删除用户 ${displayUsername(email)}`
    permMsgType.value = 'perm-msg--ok'
  } catch (e) {
    permMsg.value = '删除失败：' + (e?.message || '未知错误')
    permMsgType.value = 'perm-msg--error'
  } finally {
    // 列表重建后 row 引用可能已失效，容错赋值
    row._saving = false
  }
}

// 新建用户：调用 admin-create-user Edge Function 创建账号，并默认授予所选功能
async function createUser() {
  const email = (newUserEmail.value || '').trim().toLowerCase()
  const password = newUserPassword.value || ''
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    createUserMsg.value = '请输入有效的登录邮箱（用户名）'
    createUserMsgType.value = 'perm-msg--error'
    return
  }
  if (!password || password.length < 6) {
    createUserMsg.value = '密码至少 6 位'
    createUserMsgType.value = 'perm-msg--error'
    return
  }
  createUserSaving.value = true
  createUserMsg.value = ''
  try {
    const { supabase, rewriteSupabaseUrl } = await import('../../api/supabase.js')
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) throw new Error('未登录或会话已过期')
    const url = rewriteSupabaseUrl(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-create-user`)
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ email, password }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    // 新建成功后按所选功能写入 user_permissions（让对方登录即可用）
    await savePermissions(email, {
      is_admin: newUserFeatures.value.includes('admin'),
      enabled_features: [...newUserFeatures.value],
    })
    newUserEmail.value = ''
    newUserPassword.value = ''
    newUserFeatures.value = []
    await loadPermissionsList()
    createUserMsg.value = `已新建用户 ${email} 并开通权限`
    createUserMsgType.value = 'perm-msg--ok'
  } catch (e) {
    createUserMsg.value = '新建失败：' + (e?.message || e)
    createUserMsgType.value = 'perm-msg--error'
  } finally {
    createUserSaving.value = false
  }
}

// 重置用户密码为默认 123456（仅管理员；主管理员自身不可重置，避免误锁账号）
async function resetPassword(row) {
  const email = row.user_email
  if (!email || email === adminEmail) return
  const ok = await confirm(
    '重置密码',
    `确定要将用户「${displayUsername(email)}」的密码重置为默认密码 123456 吗？该用户下次登录需使用 123456，请务必通过安全渠道告知对方。`
  )
  if (!ok) return
  row._saving = true
  permMsg.value = ''
  try {
    const { supabase, rewriteSupabaseUrl } = await import('../../api/supabase.js')
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) throw new Error('未登录或会话已过期')
    const url = rewriteSupabaseUrl(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-reset-password`)
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ email }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    toast('已将 ' + displayUsername(email) + ' 的密码重置为 123456', 'success')
  } catch (e) {
    toast('重置失败：' + (e?.message || e), 'error')
  } finally {
    row._saving = false
  }
}

onMounted(() => {
  loadIndex()
  loadEtlBrief()
  loadUserAnalytics()
  loadPermissionsList()
  loadRequests()
  loadPasswordInfo()
  loadFeatureFlags()
  loadLiveVersion()
})

// 保底：auth 初始化时序可能导致 onMounted 时 isOwner 尚未为 true
// watch 确保一旦 isOwner 变为 true（permissions 异步加载完成）立即加载用户列表
watch(isOwner, (val) => {
  if (val && permUsers.value.length === 0) {
    console.log('[perm] watch(isOwner) triggered reload, email=' + (user?.email || ''))
    loadPermissionsList()
  }
  if (val) {
    loadPasswordInfo()
    // onMounted 时 auth 会话可能尚未恢复，首次拉取 index.json 会被判「未登录」；
    // 权限就绪后补拉一次，确保表清单 / 行数 / 更新时间完整。
    loadIndex()
  }
})
</script>

<style scoped>
.page-placeholder { padding-bottom: var(--space-2xl); }

.page-title {
  font-size: 32px; font-weight: 700; color: var(--text-primary);
  margin: 0 0 var(--space-xs);
}
.page-desc {
  font-size: 16px; color: var(--text-secondary); margin: 0 0 var(--space-xl);
  line-height: 1.6;
}

/* 无访问权限提示 */
.no-access {
  background: #fff; border: 1px solid var(--border); border-left: 4px solid #d4351c;
  padding: var(--space-lg); margin-bottom: var(--space-xl);
}
.no-access__title { font-size: 18px; font-weight: 700; color: #d4351c; margin: 0 0 var(--space-xs); }
.no-access__desc { font-size: 14px; color: var(--text-secondary); margin: 0; line-height: 1.6; }

/* 登录提示横幅 */
.login-banner {
  display: flex; align-items: center; justify-content: space-between;
  gap: var(--space-md); flex-wrap: wrap;
  background: #f3f8fc; border: 1px solid #1d70b8; border-left: 4px solid #1d70b8;
  padding: var(--space-md) var(--space-lg); margin-bottom: var(--space-xl);
}
.login-banner-text { display: flex; flex-direction: column; gap: 2px; }
.login-banner-text strong { font-size: 15px; color: #1d70b8; }
.login-banner-text span { font-size: 13px; color: var(--text-secondary); }
.btn-login {
  flex: 0 0 auto; padding: 8px 20px; background: #1d70b8; color: #fff;
  border: none; font-size: 14px; font-weight: 700; cursor: pointer; white-space: nowrap;
}
.btn-login:hover { background: #003078; }

/* Card */
.card {
  background: #ffffff; border: 1px solid var(--border);
  padding: var(--space-lg); margin-bottom: var(--space-xl);
}
.card-title { font-size: 24px; font-weight: 700; color: var(--text-primary); margin-bottom: var(--space-md); }
.section-desc { font-size: 16px; color: var(--text-secondary); margin-bottom: var(--space-lg); }

/* ===== 功能开放控制 ===== */
.feature-tree-toolbar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin-top: var(--space-md); margin-bottom: 4px;
}
.feature-tree-hint { flex: 1; font-size: 14px; color: var(--text-secondary); }
.ft-bulk-btn {
  appearance: none; border: 2px solid #1d70b8; background: #ffffff; color: #1d70b8;
  font-size: 13px; font-weight: 700; padding: 5px 12px; cursor: pointer; border-radius: 0;
}
.ft-bulk-btn:hover { background: #1d70b8; color: #ffffff; }
.feature-tree { display: flex; flex-direction: column; margin-top: var(--space-md); }
/* 折叠箭头：gov.uk 方形风格，固定宽度保证文字对齐 */
.ft-toggle {
  appearance: none; flex: 0 0 28px; width: 28px; height: 28px;
  border: 2px solid #0b0c0c; background: #ffffff; color: #0b0c0c;
  font-size: 14px; line-height: 1; font-weight: 700; cursor: pointer; border-radius: 0;
  margin-right: 10px; padding: 0;
}
.ft-toggle:hover { background: #1d70b8; color: #ffffff; border-color: #1d70b8; }
.ft-child-count {
  display: inline-block; margin-left: 8px; font-size: 12px; font-weight: 400;
  color: #505a5f; background: #dee0e2; padding: 1px 6px; vertical-align: 2px;
}
/* 一级：灰底 + 蓝色左边线（原分组标题样式），作为树的顶层节点 */
.ft-lvl1 { margin-top: var(--space-md); }
.ft-lvl1:first-child { margin-top: 0; }
.ft-lvl1 > .feature-flag-row {
  background: #f3f2f1; border-left: 4px solid #1d70b8;
  padding: var(--space-md) 10px; border-bottom: none;
}
/* 子级容器：缩进 + 竖向引导线，明确「挂在哪个父节点下 */
.ft-children { margin-left: 24px; padding-left: 18px; border-left: 2px solid #b1b4b6; }
.ft-children .ft-node { margin-top: 2px; }
/* 层级字号递减，强化父子关系 */
.ft-children .feature-flag-label { font-size: 16px; }
.ft-children .ft-children .feature-flag-label { font-size: 15px; }
.ft-level {
  display: inline-block; margin-left: 8px; padding: 0 6px;
  font-size: 12px; font-weight: 700; letter-spacing: 0.5px;
  color: #505a5f; background: #dee0e2; vertical-align: 2px;
}
.ft-lvl1 > .feature-flag-row .ft-level { background: #ffffff; color: #1d70b8; }
.feature-flag-row {
  display: flex; align-items: center; justify-content: space-between;
  gap: var(--space-md); padding: var(--space-md) 0;
  border-bottom: 1px solid var(--border);
}
.feature-flag-row:last-child { border-bottom: none; }
.feature-flag-info { flex: 1; }
.feature-flag-label { font-size: 18px; font-weight: 700; color: var(--text-primary); }
.feature-flag-desc { font-size: 14px; color: var(--text-secondary); margin-top: 4px; line-height: 1.5; }

.switch { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; flex-shrink: 0; }
.switch--disabled { cursor: not-allowed; opacity: 0.7; }
.switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.switch__track {
  position: relative; width: 52px; height: 28px;
  background: #b1b4b6; border: 2px solid #0b0c0c; transition: background 0.15s;
}
.switch__thumb {
  position: absolute; top: 2px; left: 2px; width: 20px; height: 20px;
  background: #0b0c0c; transition: transform 0.15s, background 0.15s;
}
.switch input:checked + .switch__track { background: #1d70b8; }
.switch input:checked + .switch__track .switch__thumb { transform: translateX(24px); background: #ffffff; }
.switch__state { font-size: 14px; font-weight: 700; min-width: 32px; color: var(--text-primary); }
.feature-flag-readonly { margin-top: var(--space-md); color: #d4351c; font-weight: 700; }
.flag-diag { margin-top: var(--space-md); padding: var(--space-sm) var(--space-md); border-left: 4px solid #d4351c; background: #fff; font-size: 14px; line-height: 1.6; }
.flag-diag strong { display: block; margin-bottom: 4px; }
.flag-diag span { display: block; word-break: break-all; color: var(--text-secondary); }
.flag-diag--ok { border-left-color: #00703c; }
.flag-diag--err { border-left-color: #d4351c; }

/* 三态开关：公开 / 需权限 / 关闭（gov.uk 风格分段控件） */
.ft-state { display: inline-flex; border: 2px solid #0b0c0c; border-radius: 0; overflow: hidden; flex-shrink: 0; }
.ft-state--disabled { opacity: 0.7; }
.ft-state__opt {
  appearance: none; border: none; background: #ffffff; color: #0b0c0c;
  font-size: 13px; font-weight: 700; padding: 5px 12px; cursor: pointer;
  border-right: 2px solid #0b0c0c; line-height: 1.2;
}
.ft-state__opt:last-child { border-right: none; }
.ft-state__opt:hover:not(:disabled) { background: #f3f2f1; }
.ft-state__opt.active { background: #1d70b8; color: #ffffff; }
.ft-state--disabled .ft-state__opt { cursor: not-allowed; }
.ft-state__opt:disabled { cursor: not-allowed; }

/* 项目简介 */
.intro-grid { border: 1px solid var(--border); }
.intro-row { display: flex; border-bottom: 1px solid var(--border); }
.intro-row:last-child { border-bottom: none; }
.intro-key {
  flex: 0 0 140px; padding: var(--space-md);
  font-weight: 700; color: var(--text-primary);
  background: #f3f2f1; border-right: 1px solid var(--border);
  font-size: 14px;
}
.intro-val {
  flex: 1; padding: var(--space-md);
  font-size: 14px; color: var(--text-secondary); line-height: 1.7;
}
.intro-val code {
  background: #f3f2f1; padding: 1px 5px; border-radius: 2px;
  font-family: monospace; font-size: 12px; color: var(--text-primary);
}
@media (max-width: 640px) {
  .intro-row { flex-direction: column; }
  .intro-key { flex-basis: auto; border-right: none; border-bottom: 1px solid var(--border); }
}

/* 表格 */
.data-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.data-table th {
  text-align: left; padding: var(--space-sm); font-weight: 700;
  border-bottom: 2px solid var(--text-primary); color: var(--text-primary);
}
.data-table td { padding: var(--space-sm); border-bottom: 1px solid var(--border); vertical-align: top; }
.col-name { width: 200px; font-family: monospace; }
.col-desc { font-size: 13px; color: var(--text-secondary); line-height: 1.5; }
.col-rows { width: 80px; text-align: right; font-family: monospace; }
.col-size { width: 80px; text-align: right; font-family: monospace; color: var(--text-secondary); }
.col-action { width: 110px; text-align: center; }

.btn-download {
  display: inline-block; padding: 4px 12px; background: #1d70b8; color: #fff;
  text-decoration: none; font-size: 13px; font-weight: 700; white-space: nowrap;
}
.btn-download:hover { background: #003078; }
.text-muted { font-size: 12px; color: var(--text-secondary); }

/* 密码状态标签 */
.pwd-tag {
  display: inline-block; font-size: 13px; font-weight: 700;
  padding: 2px 8px; border-left: 4px solid transparent;
}
.pwd-weak { color: #d4351c; background: #fbe9e7; border-left-color: #d4351c; }
.pwd-ok { color: #00703c; background: #f0faf3; border-left-color: #00703c; }
.pwd-time { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }

.table-footer { margin-top: var(--space-md); }
.update-time { font-size: 14px; color: var(--text-secondary); margin: 0; }

/* 私有下载说明与错误提示 */
.download-hint {
  font-size: 13px;
  color: var(--text-secondary);
  margin: var(--space-xs, 4px) 0 0;
}
.download-error {
  font-size: 13px;
  color: #d4351c;
  margin: var(--space-xs, 4px) 0 0;
}

/* ETL 简报 */
.brief-footer {
  margin-top: var(--space-sm);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--border);
  font-size: 13px; color: var(--text-secondary);
}
.status-badge {
  display: inline-block;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 700;
  border-radius: 2px;
  text-align: center;
  white-space: nowrap;
}
.status-ok { background: #00703c; color: #fff; }
.status-error { background: #d4351c; color: #fff; }
.status-running { background: #1d70b8; color: #fff; animation: pulse 1.5s infinite; }
.status-pending { background: #f3f2f1; color: #6b7280; }
.status-cancelled { background: #b53c00; color: #fff; }
.status-skipped { background: #b1b4b6; color: #0b0c0c; }
.source-badge {
  display: inline-block;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 700;
  border-radius: 2px;
  text-align: center;
  white-space: nowrap;
}
.source-mp { background: #1d70b8; color: #fff; }
.source-web { background: #f3f2f1; color: #505a5f; }
@keyframes pulse {
  0%, 100% { opacity: 1; } 50% { opacity: 0.5; }
}
.col-etl-step { width: 220px; vertical-align: top; }
.col-etl-desc { width: 280px; vertical-align: top; }
.col-etl-status { width: 80px; text-align: center; }
.col-etl-rows { width: 100px; text-align: right; font-family: monospace; }
.col-etl-time { width: 160px; }
.col-etl-duration { width: 90px; text-align: right; font-family: monospace; }
.col-etl-date { width: 120px; }

/* 多日视图：日期行 */
.etl-day-table .date-row { cursor: pointer; background: #f8f9fa; }
.etl-day-table .date-row:hover { background: #eef2f6; }
.date-label { font-weight: 700; font-size: 14px; color: #0b0c0c; }
.date-summary {
  display: inline-block; padding: 1px 10px; font-size: 12px; font-weight: 700;
  border-radius: 2px; margin-left: 12px;
}
.day-ok .date-summary { background: #00703c; color: #fff; }
.day-error .date-summary { background: #d4351c; color: #fff; }
.day-running .date-summary { background: #1d70b8; color: #fff; animation: pulse 1.5s infinite; }
.day-missing .date-summary { background: #b1b4b6; color: #0b0c0c; }
.day-missing .date-label { color: #505a5f; }
.date-toggle { float: right; font-size: 12px; color: #505a5f; }
.date-missing-hint { font-size: 12px; color: #b53c00; margin-left: 8px; }
.etl-empty-row td { color: var(--text-secondary); font-size: 13px; padding: 10px 12px; }
.etl-empty-row .missing-title { font-weight: 700; color: #b53c00; font-size: 14px; }
.etl-empty-row .missing-reason {
  font-size: 12px; color: #b53c00; line-height: 1.5; margin-top: 6px;
  background: #fef7f0; border-left: 3px solid #b53c00; padding: 4px 8px;
}

/* ETL 简报汇总 */
.brief-summary { font-size: 14px; color: var(--text-secondary); margin: 0 0 var(--space-md); }
.brief-summary .ok { color: #00703c; font-weight: 700; }
.brief-summary .fail { color: #d4351c; font-weight: 700; }
.brief-summary .warn { color: #b53c00; font-weight: 700; }
.brief-summary .muted { color: #505a5f; font-weight: 700; }
.brief-summary .sep { margin: 0 8px; color: var(--border); }

/* ETL 步骤说明 + 进度条 */
.step-name { margin-bottom: 2px; }
.step-name code { font-size: 12px; color: var(--text-secondary); }
.step-title { font-weight: 700; color: var(--text-primary); font-size: 14px; margin-top: 2px; }
.step-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin-top: 2px; }
.progress { width: 160px; height: 6px; background: #f3f2f1; border: 1px solid var(--border); margin-top: 8px; overflow: hidden; }
.progress-bar { height: 100%; background: #1d70b8; transition: width .3s; }
.pg-ok .progress-bar { background: #00703c; }
.pg-error .progress-bar { background: #d4351c; }
.pg-overtime .progress-bar { background: #d4351c; animation: pulse 1.2s infinite; }
.pg-running .progress-bar {
  background-color: #1d70b8;
  background-image: linear-gradient(45deg, rgba(255,255,255,.4) 25%, transparent 25%, transparent 50%, rgba(255,255,255,.4) 50%, rgba(255,255,255,.4) 75%, transparent 75%, transparent);
  background-size: 18px 18px;
  animation: pg-slide 1s linear infinite;
}
.pg-pending .progress-bar { background: #b1b4b6; }
@keyframes pg-slide { from { background-position: 0 0; } to { background-position: 18px 0; } }
.step-reason {
  font-size: 12px; color: #d4351c; line-height: 1.5; margin-top: 6px;
  background: #fdf2f0; border-left: 3px solid #d4351c; padding: 4px 8px;
}
.step-suggestion {
  font-size: 12px; color: #1d70b8; line-height: 1.5; margin-top: 4px;
  background: #eaf2fb; border-left: 3px solid #1d70b8; padding: 4px 8px;
}
.reason-label { font-weight: 700; }

/* 用户分析 */
.analytics-summary { display: flex; gap: var(--space-lg); margin: 0 0 var(--space-lg); flex-wrap: wrap; }
.analytics-summary .stat {
  flex: 1; min-width: 140px; background: #f3f2f1; border: 1px solid var(--border);
  padding: var(--space-md); text-align: center;
}
.analytics-summary .stat-num { font-size: 28px; font-weight: 700; color: #1d70b8; line-height: 1.1; }
.analytics-summary .stat-label { font-size: 13px; color: var(--text-secondary); margin-top: 4px; }
.col-ua-name { width: 200px; }
.col-ua-ip { width: 140px; font-family: monospace; }
.col-ua-region { width: 180px; }
.col-ua-firstvisit { width: 160px; font-family: monospace; }
.col-ua-duration { width: 100px; text-align: right; font-family: monospace; }
.col-ua-paths { min-width: 240px; }
.col-ua-action { width: 150px; white-space: nowrap; }
.ua-action-btn { margin: 2px 4px 2px 0; padding: 4px 10px; font-size: 13px; }
.ua-action-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.path-tag {
  display: inline-block; background: #f3f2f1; border: 1px solid var(--border);
  border-radius: 2px; padding: 1px 6px; margin: 2px 4px 2px 0; font-size: 12px;
  font-family: monospace; color: var(--text-secondary);
}

/* 用户组合明细弹窗 */
.ua-name-link {
  color: #1d70b8; cursor: pointer;
  text-decoration: underline; text-decoration-color: transparent;
  transition: text-decoration-color .15s;
}
.ua-name-link:hover { text-decoration-color: #1d70b8; }
.ua-name-link:focus { outline: 2px solid #1d70b8; outline-offset: 2px; }

.ua-mask {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.4);
  display: flex; align-items: center; justify-content: center;
  padding: var(--space-md); z-index: 1000;
}
.ua-modal {
  background: #fff; border-left: 4px solid #1d70b8;
  width: 100%; max-width: 520px; max-height: 85vh; overflow-y: auto;
}
.ua-modal__header {
  display: flex; align-items: center; justify-content: space-between;
  gap: var(--space-sm); padding: var(--space-md) var(--space-lg);
  border-bottom: 1px solid var(--border);
}
.ua-modal__title {
  font-size: 15px; font-weight: 700; color: var(--text-primary);
  font-family: monospace; word-break: break-all; line-height: 1.4;
}
.ua-modal__close {
  flex: 0 0 auto; background: none; border: none; color: var(--text-secondary);
  font-size: 22px; line-height: 1; cursor: pointer; padding: 0 4px;
}
.ua-modal__close:hover { color: #1d70b8; }
.ua-modal__loading, .ua-modal__error {
  padding: var(--space-lg); font-size: 14px; line-height: 1.6;
}
.ua-modal__error {
  color: #d4351c; background: #fdf2f0; border-left: 3px solid #d4351c;
}
.ua-modal__body { padding: var(--space-md) var(--space-lg); }
.ua-section { margin-bottom: var(--space-lg); }
.ua-section:last-child { margin-bottom: 0; }
.ua-section__title {
  font-size: 15px; font-weight: 700; color: var(--text-primary);
  margin-bottom: var(--space-sm);
  padding-bottom: var(--space-xs); border-bottom: 2px solid #1d70b8;
}
.ua-list { list-style: none; margin: 0; padding: 0; }
.ua-item {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: var(--space-sm); padding: var(--space-sm) 0;
  border-bottom: 1px solid var(--border);
}
.ua-item__name { font-weight: 700; color: var(--text-primary); word-break: break-all; }
.ua-item__meta { font-size: 12px; color: var(--text-secondary); white-space: nowrap; flex: 0 0 auto; }
.ua-empty { font-size: 14px; color: var(--text-secondary); margin: 0; }
.ua-modal__footer {
  padding: var(--space-md) var(--space-lg);
  border-top: 1px solid var(--border); text-align: right;
}

/* API 接口文档 */
.api-group-title {
  font-size: 22px; font-weight: 700; color: var(--text-primary);
  margin: var(--space-2xl) 0 var(--space-md);
  padding-bottom: var(--space-sm); border-bottom: 2px solid #1d70b8;
}
.api-item {
  margin-bottom: var(--space-xl); padding-bottom: var(--space-xl);
  border-bottom: 1px solid var(--border);
}
.api-name {
  font-size: 18px; font-weight: 700; color: #1d70b8; margin: 0 0 var(--space-sm);
}
.api-meta-table {
  width: 100%; border-collapse: collapse; margin-bottom: var(--space-sm);
  font-size: 14px;
}
.api-meta-table td { padding: 2px var(--space-sm); border: none; }
.meta-label {
  font-weight: 700; color: var(--text-primary); width: 80px;
  vertical-align: top;
}
.api-meta-table code {
  background: #f3f2f1; padding: 1px 6px; font-size: 13px; word-break: break-all;
}

.api-subtitle {
  font-size: 15px; font-weight: 700; color: var(--text-primary);
  margin: var(--space-md) 0 var(--space-sm);
}

.field-table {
  width: 100%; border-collapse: collapse; margin-bottom: var(--space-md);
  font-size: 13px;
}
.field-table th {
  text-align: left; padding: 6px var(--space-sm); background: #f3f2f1;
  font-weight: 700; color: var(--text-primary); border: 1px solid var(--border);
}
.field-table td {
  padding: 4px var(--space-sm); border: 1px solid var(--border);
  vertical-align: top; line-height: 1.5;
}
.field-table code {
  background: #f3f2f1; padding: 1px 4px; font-size: 12px;
}

.api-note {
  font-size: 13px; color: #d4351c; margin: var(--space-sm) 0 0; padding: var(--space-sm);
  background: #fef7f7; border-left: 4px solid #d4351c;
}

.code-list {
  font-size: 13px; color: var(--text-secondary); line-height: 1.8;
}
.code-list code {
  background: #f3f2f1; padding: 1px 6px; font-size: 12px; margin-right: var(--space-xs);
}

.summary-table th { background: #1d70b8; color: #fff; }
.summary-table td { font-size: 14px; }

/* 评分方法论 */
.method-step-title {
  font-size: 22px; font-weight: 700; color: #1d70b8;
  margin: var(--space-2xl) 0 var(--space-md);
  padding-bottom: var(--space-sm); border-bottom: 2px solid #1d70b8;
}
.method-subtitle {
  font-size: 17px; font-weight: 700; color: var(--text-primary);
  margin: var(--space-lg) 0 var(--space-sm);
}

/* 公式框 */
.formula-box {
  background: #f8f8f8; border: 1px solid var(--border);
  padding: var(--space-md); margin: var(--space-md) 0;
  border-left: 4px solid #1d70b8;
}
.formula-title {
  font-size: 14px; font-weight: 700; color: var(--text-secondary);
  margin-bottom: var(--space-xs); text-transform: uppercase; letter-spacing: 0.5px;
}
.formula-body {
  font-size: 18px; font-weight: 700; color: #1d70b8;
  font-family: 'Courier New', monospace; line-height: 1.8;
}
.formula-note {
  font-size: 13px; color: var(--text-secondary); margin-top: var(--space-sm);
  line-height: 1.6;
}

/* 维度卡片 */
.dimension-grid {
  display: grid; grid-template-columns: repeat(3, 1fr);
  gap: var(--space-md); margin: var(--space-md) 0;
}
@media (max-width: 768px) {
  .dimension-grid { grid-template-columns: 1fr; }
}
.dimension-card {
  background: #f8f8f8; border: 1px solid var(--border);
  padding: var(--space-md);
}
.dim-header {
  font-size: 15px; font-weight: 700; color: #1d70b8;
  margin-bottom: var(--space-sm); padding-bottom: var(--space-sm);
  border-bottom: 1px solid var(--border);
}
.dim-detail {
  font-size: 13px; color: var(--text-secondary); line-height: 1.7;
}
.dim-detail code {
  background: #e8e8e8; padding: 1px 4px; font-size: 12px;
}

/* 档位标签 */
.grade-badge {
  display: inline-block; padding: 2px 10px; font-size: 12px;
  font-weight: 700; font-family: monospace;
}
.grade-green { background: #00703c; color: #fff; }
.grade-blue { background: #1d70b8; color: #fff; }
.grade-orange { background: #d4351c; color: #fff; }
.grade-gray { background: #6b7280; color: #fff; }

/* 数据流 */
.flow-diagram {
  background: #f8f8f8; border: 1px solid var(--border);
  padding: var(--space-lg); margin: var(--space-md) 0;
}
.flow-row {
  display: flex; align-items: center; justify-content: center;
  gap: var(--space-sm); flex-wrap: wrap;
}
.flow-row-aux {
  margin-top: var(--space-sm); padding-top: var(--space-sm);
  border-top: 2px dashed var(--border);
}
.flow-node {
  background: #ffffff; border: 2px solid #1d70b8; padding: var(--space-sm) var(--space-md);
  text-align: center; font-size: 14px; font-weight: 700; color: var(--text-primary);
  min-width: 100px;
}
.flow-node small { display: block; font-weight: 400; color: var(--text-secondary); margin-top: 2px; }
.flow-node-aux { border-color: #5694ca; }
.flow-arrow { font-size: 24px; color: #1d70b8; font-weight: 700; }
.flow-arrow-up { font-size: 28px; }

/* ========== 用户权限管理 ========== */
.perm-add {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-md);
  padding: var(--space-md); border: 1px solid var(--border); background: #f8f8f8;
  margin-bottom: var(--space-md);
}
.perm-email-input {
  flex: 1; min-width: 240px; padding: var(--space-sm);
  border: 1px solid var(--border); font-size: 16px; box-sizing: border-box;
}
.perm-email-input:focus { outline: 2px solid #1d70b8; outline-offset: -1px; }
.perm-features { display: flex; flex-wrap: wrap; gap: var(--space-md); }
.perm-feature {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 15px; font-weight: 700; color: var(--text-primary); cursor: pointer;
}
.perm-feature input { width: 16px; height: 16px; accent-color: #1d70b8; }
.perm-msg {
  font-size: 14px; font-weight: 700; padding: var(--space-sm) var(--space-md);
  margin-bottom: var(--space-md); border-left: 4px solid transparent;
}
.perm-msg--ok { color: #00703c; background: #f0faf3; border-left-color: #00703c; }
.perm-msg--error { color: #d4351c; background: #fdf3f2; border-left-color: #d4351c; }

.perm-table .col-perm-email { min-width: 200px; }
.perm-table .col-perm-features { min-width: 280px; }
.perm-table .col-perm-granted { width: 140px; }
.perm-table .col-perm-action { width: 140px; white-space: nowrap; }
.perm-table .perm-feature { margin-right: var(--space-sm); }
.perm-all { font-size: 14px; font-weight: 700; color: #1d70b8; }
.btn-remove {
  background: #ffffff; color: #d4351c; border: 1px solid #d4351c;
  padding: 4px 10px; font-size: 14px; font-weight: 700; cursor: pointer; margin-left: 6px;
}
.btn-remove:hover:not(:disabled) { background: #d4351c; color: #ffffff; }
.btn-remove:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-reset {
  background: #ffffff; color: #f47738; border: 1px solid #f47738;
  padding: 4px 10px; font-size: 14px; font-weight: 700; cursor: pointer; margin-left: 6px;
}
.btn-reset:hover:not(:disabled) { background: #f47738; color: #ffffff; }
.btn-reset:disabled { opacity: 0.5; cursor: not-allowed; }

/* ===== 管理中心 header + tabs ===== */
.mgmt-header { margin: 0 0 var(--space-lg); }
.mgmt-title {
  font-size: 28px; font-weight: 700; color: #1d70b8;
  margin: 0 0 var(--space-md);
}
.mgmt-tabs {
  display: flex; flex-wrap: wrap; gap: 0;
  border-bottom: 2px solid var(--border);
}
.mgmt-tab {
  appearance: none; background: none; border: none;
  padding: 10px 20px; font-size: 16px; font-weight: 700;
  color: var(--text-secondary); cursor: pointer;
  border-bottom: 3px solid transparent; margin-bottom: -2px;
}
.mgmt-tab:hover { color: #1d70b8; }
.mgmt-tab--active {
  color: #1d70b8; font-weight: 700;
  border-bottom-color: #1d70b8;
}

/* 全部 / 全否 快捷按钮 */
.perm-quick {
  display: flex; gap: var(--space-sm); margin-bottom: var(--space-sm);
  flex-wrap: wrap;
}
.btn-all, .btn-none {
  padding: 4px 14px; font-size: 13px; font-weight: 700; cursor: pointer;
  border: 1px solid #1d70b8; background: #fff; color: #1d70b8;
  white-space: nowrap;
}
.btn-all:hover:not(:disabled), .btn-none:hover:not(:disabled) { background: #eaf2fb; }
.btn-all:disabled, .btn-none:disabled { opacity: 0.5; cursor: not-allowed; }

/* 权限申请表 */
.perm-req-table .col-req-email { min-width: 200px; }
.perm-req-table .col-req-source { width: 90px; text-align: center; }
.perm-req-table .col-req-name { width: 100px; }
.perm-req-table .col-req-phone { width: 120px; }
.perm-req-table .col-req-extra { min-width: 160px; }
.perm-req-table .col-req-features { min-width: 280px; }
.perm-req-table .col-req-status { width: 90px; text-align: center; }
.perm-req-table .col-req-action { width: 140px; white-space: nowrap; }
.perm-req-table .perm-feature { margin-right: var(--space-sm); }

/* 权限申请状态徽章 */
.status-pending { background: #f3f2f1; color: #6b7280; }
.status-approved { background: #00703c; color: #fff; }
.status-rejected { background: #d4351c; color: #fff; }

/* 稳定版本 · Stable Releases */
.intro-divider { border: 0; border-top: 1px solid var(--border); margin: var(--space-lg) 0 var(--space-md); }
.version-block-title {
  font-size: 20px; font-weight: 700; color: var(--text-primary);
  padding-bottom: var(--space-sm); margin-bottom: var(--space-md);
  border-bottom: 2px solid var(--text-primary);
}
.version-table { width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: var(--space-md); }
.version-table th {
  text-align: left; padding: var(--space-sm); font-weight: 700;
  background: #f3f2f1; border-bottom: 2px solid var(--text-primary);
  color: var(--text-primary);
}
.version-table td { padding: var(--space-sm); border-bottom: 1px solid var(--border); vertical-align: top; }
.version-table code { background: #f3f2f1; padding: 1px 5px; font-family: monospace; font-size: 12px; color: var(--text-primary); }
.version-current { background: #00703c; color: #fff; padding: 2px 8px; font-size: 12px; font-weight: 700; }
.version-history { background: #f3f2f1; color: #505a5f; padding: 2px 8px; font-size: 12px; font-weight: 700; border: 1px solid var(--border); }
.vd-title { font-size: 16px; font-weight: 700; color: var(--text-primary); margin-top: var(--space-md); margin-bottom: var(--space-sm); padding-bottom: 4px; border-bottom: 1px solid var(--border); }
.vd-row { display: flex; border-bottom: 1px solid var(--border); padding: var(--space-sm) 0; }
.vd-key { flex: 0 0 140px; font-weight: 700; color: var(--text-primary); font-size: 14px; }
.vd-val { flex: 1; font-size: 14px; color: var(--text-secondary); line-height: 1.7; }
.vd-val code { background: #f3f2f1; padding: 1px 5px; border-radius: 2px; font-family: monospace; font-size: 12px; color: var(--text-primary); }
.vd-list { margin: 4px 0; padding-left: 20px; }
.vd-list li { margin-bottom: 4px; line-height: 1.6; }
@media (max-width: 640px) {
  .vd-row { flex-direction: column; }
  .vd-key { flex-basis: auto; margin-bottom: 4px; }
}
</style>
