/**
 * 传媒研究看板 · 字段真源
 *
 * 设计纪律（用户 2026-12-01 明确）：
 *  1. 只留能改动模型假设的字段；连续 4 周填了都没改过任何一格假设的字段，季度瘦身时删掉。
 *  2. Sheet 1-6 只填数字和文件标题，禁止出现「利好 / 承压 / 行业向好 / 竞争激烈 / AI 赋能」等形容词。
 *  3. 所有主观判断集中在 Sheet 7（公司跟踪 + 决策日志）。
 *  4. 口径一旦定下，一年内不改；改了在控制页记日期和原因，历史数据不追溯调整，另起一列。
 *  5. 每季度打开过去 13 周逐列自问：这一列改动过我任何一格模型假设吗？没改过的删掉。
 *
 * 申万传媒二级分类只锁五个：游戏Ⅱ、广告营销、影视院线、数字媒体、出版。
 * 电视广播、社交Ⅱ 放观察池，不进主面板。
 */

export const SW_MEDIA_SUBINDUSTRIES = ['游戏Ⅱ', '广告营销', '影视院线', '数字媒体', '出版']

export const DASHBOARD_SHEETS = [
  { key: 'control', label: '控制页', en: 'Control', desc: '周次、区间、截止日、三大指数、五子行业由脚本每日抓取；口径变更记录由管理员维护。统计区间周一至周日。' },
  { key: 'macro', label: '宏观与政策', en: 'Macro', desc: '版号数量已自动抓取；其余来源需登录/付费，页面标注「无免费公开源」，不编造数字。' },
  { key: 'games', label: '游戏', en: 'Games', desc: 'TapTap 预约榜 TOP10 已自动抓取；七麦 / 出海榜 / App Growing 需登录或付费，标注来源限制。' },
  { key: 'film', label: '影视院线', en: 'Film', desc: '猫眼专业版接口实测 403、灯塔需登录，暂无免费公开源；场均人次优先于票房。' },
  { key: 'ad', label: '广告营销', en: 'Ad', desc: 'CTR / App Growing 需授权，暂无免费公开源；通用投放指标只留 5 个。' },
  { key: 'publishing', label: '出版', en: 'Publishing', desc: '开卷、卓创需付费，暂无免费公开源；教育出版与大众出版分行。' },
  { key: 'digital', label: '数字媒体与微短剧', en: 'Digital', desc: 'DataEye / Sensor Tower / QuestMobile 需付费或授权，暂无免费公开源；热力值非流水。' },
  { key: 'company', label: '公司跟踪 + 决策日志', en: 'Company & Log', desc: '前 6 张 sheet 只填数字，所有判断集中在这里。决策日志是整本面板的灵魂。' },
]

/** type: text | number | rows；rows 用 columns 描述子表 */
export const SHEET_FIELDS = {
  control: [
    { key: 'week', label: '周次', type: 'text', source: '脚本自动', freq: '周', note: '格式 2026-W49，由抓取脚本写入' },
    { key: 'period', label: '统计区间', type: 'text', source: '脚本自动', freq: '周', note: '周一至周日，由抓取脚本写入' },
    { key: 'cutoff', label: '数据截止日', type: 'text', source: '脚本自动', freq: '周', note: '各源截止日不同；本字段写当日' },
    {
      key: 'board', label: '本周板块涨跌幅', type: 'rows', source: '脚本自动 · 东财行情', freq: '周',
      columns: ['指数', '涨跌幅(%)', '截止日'],
      initial: [
        { 指数: '传媒（申万）', '涨跌幅(%)': '', 截止日: '' },
        { 指数: '沪深300', '涨跌幅(%)': '', 截止日: '' },
        { 指数: '创业板指', '涨跌幅(%)': '', 截止日: '' },
      ],
    },
    {
      key: 'subindustries', label: '五子行业涨跌幅', type: 'rows', source: '脚本自动 · 东财行业', freq: '周',
      note: '申万传媒二级分类只锁这五个',
      columns: ['行业', '涨跌幅(%)', '截止日'],
      initial: SW_MEDIA_SUBINDUSTRIES.map(n => ({ 行业: n, '涨跌幅(%)': '', 截止日: '' })),
    },
    { key: 'watchlist', label: '观察池（不进主面板）', type: 'text', source: '自建', freq: '周', note: '电视广播、社交Ⅱ 单独放这里，避免主表被稀释', initial: '电视广播、社交Ⅱ' },
    {
      key: 'change_log', label: '口径变更记录', type: 'rows', source: '自建', freq: '事件',
      note: '口径一旦定了，一年内不改；改了写日期和原因，历史数据不追溯调整，另起一列',
      columns: ['日期', '变更字段', '新口径', '原因'],
    },
  ],

  macro: [
    {
      key: 'macro_rows', label: '宏观与政策指标', type: 'rows',
      columns: ['指标', '频率', '来源', '阈值/触发', '本周值', '截止日'],
      initial: [
        { 指标: '版号发放数量（国产/进口）', 频率: '周', 来源: '国家新闻出版署', '阈值/触发': '单周 >80 或 <20 报警', 本周值: '', 截止日: '' },
        { 指标: '电影备案立项数', 频率: '月', 来源: '国家电影局', '阈值/触发': '—', 本周值: '', 截止日: '' },
        { 指标: '微短剧备案数', 频率: '周', 来源: '广电总局网络视听司', '阈值/触发': '环比 ±30% 报警', 本周值: '', 截止日: '' },
        { 指标: '广告市场刊例花费同比', 频率: '季', 来源: 'CTR 媒介智讯', '阈值/触发': '转负报警', 本周值: '', 截止日: '' },
        { 指标: '社零-文化办公用品类', 频率: '月', 来源: '国家统计局', '阈值/触发': '—', 本周值: '', 截止日: '' },
        { 指标: '政策文件发布', 频率: '事件', 来源: '电影局/广电/新闻出版署', '阈值/触发': '命中关键词即标黄（只写文件标题）', 本周值: '', 截止日: '' },
      ],
    },
  ],

  games: [
    {
      key: 'ios_top20', label: '七麦 iOS 畅销榜 TOP20 周变动', type: 'rows', source: '七麦', freq: '周', unavailable: true,
      note: '七麦 API 需前端 JS 签名，无免费公开源；只记新进 / 掉出 / 排名跃升 ≥10 位',
      columns: ['产品', '公司', '本周排名', '周变动', '类型'],
    },
    {
      key: 'taptap_reserve', label: '安卓 TapTap 预约量 TOP10 周增量', type: 'rows', source: '脚本自动 · TapTap', freq: '周',
      columns: ['产品', '公司', '预约量', '周增量', '截止日'],
      note: '原始 HTML 的 JSON-LD 取榜单，详情页取预约量 / 供应商；周增量按上一周同产品预约量计算。',
    },
    {
      key: 'overseas', label: '出海榜中国厂商 TOP20 流水区间', type: 'rows', source: 'Sensor Tower / App Annie', freq: '周', unavailable: true,
      columns: ['厂商', '产品', '流水区间（仅区间）', '截止日'],
    },
    {
      key: 'game_companies', label: '公司块（每家覆盖公司一行）', type: 'rows', unavailable: true,
      note: 'TapTap 官方口径：浏览量=详情页曝光；下载请求量已做风控过滤和设备去重；预约量同理。不自行另算。',
      columns: ['公司', '主力产品 iOS 畅销排名', 'TapTap 浏览量', '下载请求量', '预约量', '新游测试节点', '买量素材数', '版号到手→上线间隔'],
    },
  ],

  film: [
    { key: 'box_week', label: '周大盘票房', type: 'number', source: '灯塔专业版', freq: '周', unavailable: true, note: '灯塔需登录；猫眼专业版接口实测 403，暂无免费公开源' },
    { key: 'box_wow', label: '周大盘票房环比(%)', type: 'number', source: '灯塔专业版', freq: '周', unavailable: true },
    {
      key: 'top10_films', label: 'TOP10 影片', type: 'rows', source: '灯塔专业版', freq: '周', unavailable: true,
      columns: ['影片', '票房', '票房占比(%)', '平均票价', '场均人次'],
      note: '场均人次是最该盯的字段：场均 1 人和场均 30 人是两个世界，但票房可能差不多——只看票房会把排片误判成需求。',
    },
    {
      key: 'audience', label: '观众结构', type: 'rows', source: '灯塔专业版', freq: '周', unavailable: true,
      columns: ['维度', '分类', '占比(%)'],
      initial: [
        { 维度: '性别', 分类: '男', '占比(%)': '' }, { 维度: '性别', 分类: '女', '占比(%)': '' },
        { 维度: '年龄', 分类: '', '占比(%)': '' },
        { 维度: '结伴', 分类: '', '占比(%)': '' },
        { 维度: '城市线', 分类: '', '占比(%)': '' },
        { 维度: '区域', 分类: '', '占比(%)': '' },
      ],
    },
    { key: 'new_releases', label: '定档新片数', type: 'number', source: '猫眼专业版', freq: '周', unavailable: true },
    { key: 'withdrawals', label: '撤档数', type: 'number', source: '猫眼专业版', freq: '周', unavailable: true },
    {
      key: 'film_companies', label: '重点公司参投片单兑现率', type: 'rows', source: '自建（计划 vs 实际上映）', freq: '月', unavailable: true,
      columns: ['公司', '计划上映数', '实际上映数', '兑现率(%)'],
    },
    {
      key: 'screen_output', label: '单银幕产出（院线公司）', type: 'rows', source: '猫眼 + 公司公告', freq: '月', unavailable: true,
      columns: ['院线公司', '单银幕产出', '截止日'],
    },
  ],

  ad: [
    {
      key: 'ad_rows', label: '广告营销硬数据', type: 'rows', unavailable: true,
      columns: ['指标', '频率', '来源', '本周值', '备注'],
      initial: [
        { 指标: 'CTR 刊例花费同比', 频率: '季', 来源: 'CTR 媒介智讯', 本周值: '', 备注: '唯一权威总量口径' },
        { 指标: '分众楼宇点位/刊例变动', 频率: '月', 来源: '公司调研 + 线下抽样', 本周值: '', 备注: '自己拍城市点位' },
        { 指标: '巨量/腾讯广告 eCPM 区间', 频率: '月', 来源: '行业交流 + 代理商访谈', 本周值: '', 备注: '无官方公开，标「调研值」' },
        { 指标: '素材生命周期（天数）', 频率: '周', 来源: 'App Growing / 热云', 本周值: '', 备注: '短于 10 天报警' },
        { 指标: '大客户预算风向', 频率: '月', 来源: '招标网 + 代理商', 本周值: '', 备注: 'IT/智能硬件 vs 快消' },
      ],
    },
    {
      key: 'ad_common', label: '通用投放指标（只留 5 个）', type: 'rows', unavailable: true,
      note: 'A 股广告公司不披露 Meta/Google 后台那 12 列，硬凑只会做出假精确',
      columns: ['指标', '本周值', '备注'],
      initial: [
        { 指标: '曝光', 本周值: '', 备注: '' }, { 指标: '点击', 本周值: '', 备注: '' },
        { 指标: 'CTR', 本周值: '', 备注: '' }, { 指标: 'CPM/eCPM', 本周值: '', 备注: '' },
        { 指标: '转化成本（CPA/ROAS）', 本周值: '', 备注: '' },
      ],
    },
  ],

  publishing: [
    {
      key: 'pub_rows', label: '出版低频指标', type: 'rows', unavailable: true,
      columns: ['指标', '频率', '来源', '本周值', '截止日'],
      initial: [
        { 指标: '开卷全国图书零售市场月度同比', 频率: '月', 来源: '开卷信息', 本周值: '', 截止日: '' },
        { 指标: '教材教辅招标中标公告', 频率: '事件', 来源: '各省政府采购网', 本周值: '', 截止日: '' },
        { 指标: '重点公司股息率 / 分红预案', 频率: '事件', 来源: 'Wind', 本周值: '', 截止日: '' },
        { 指标: '纸张（胶版纸）价格', 频率: '周', 来源: '卓创资讯', 本周值: '', 截止日: '' },
        { 指标: '实体门店抽样（3-5 家省会新华书店堆头）', 频率: '周', 来源: '自建', 本周值: '', 截止日: '' },
      ],
    },
    {
      key: 'edu_publishers', label: '教育出版（看招标份额和学生数）', type: 'text',
      initial: '长江传媒、中南传媒、山东出版、凤凰传媒、浙版传媒、新华文轩、南方传媒',
    },
    {
      key: 'mass_publishers', label: '大众出版（看单品爆款和退货率）', type: 'text',
      initial: '新经典、中信出版、果麦文化、读客文化',
    },
  ],

  digital: [
    {
      key: 'digital_rows', label: '数字媒体与微短剧', type: 'rows', unavailable: true,
      columns: ['指标', '频率', '来源', '本周值', '周环比(%)', '截止日'],
      initial: [
        { 指标: 'DataEye 微短剧热力榜 TOP30 周变动', 频率: '周', 来源: 'DataEye', 本周值: '', '周环比(%)': '', 截止日: '' },
        { 指标: '热力值总额', 频率: '周', 来源: 'DataEye', 本周值: '', '周环比(%)': '', 截止日: '' },
        { 指标: '上榜平台分布（番茄/河马/麦芽/九州/点众）', 频率: '周', 来源: 'DataEye', 本周值: '', '周环比(%)': '', 截止日: '' },
        { 指标: '题材分布（现代/打脸虐渣/总裁/马甲）', 频率: '周', 来源: 'DataEye', 本周值: '', '周环比(%)': '', 截止日: '' },
        { 指标: '海外榜（ReelShort/DramaBox）下载+流水区间', 频率: '周', 来源: 'Sensor Tower', 本周值: '', '周环比(%)': '', 截止日: '' },
        { 指标: '长视频平台 MAU/DAU', 频率: '月', 来源: 'QuestMobile', 本周值: '', '周环比(%)': '', 截止日: '' },
        { 指标: 'AI 应用 Token 调用量', 频率: '周', 来源: 'OpenRouter', 本周值: '', '周环比(%)': '', 截止日: '' },
      ],
      note: '热力值必须标注「自有算法模型，反映投放消耗热度，非流水」，写进报告前一定加口径脚注。',
    },
  ],

  company: [
    {
      key: 'company_rows', label: '公司跟踪（每家一行）', type: 'rows', unavailable: true,
      columns: ['公司', '本周股价异动(±10%写原因)', '一致预期 EPS 修正(周环比)', '机构调研次数(近4周)', '大股东/高管增减持', '关键事件'],
    },
    {
      key: 'decision_log', label: '决策日志（每周五行以内，整本面板的灵魂）', type: 'rows',
      columns: ['观察', '我原假设', '数据怎么变的', '模型改了哪一格', '下周验证什么'],
      note: '没有决策日志的面板就是一份漂亮的无用 Excel。三个月后回翻，看哪些判断被数据打脸、哪些提前了市场两步。',
    },
  ],
}

/** 禁止出现在 Sheet 1-6 的主观形容词（前端软提示，不阻断录入） */
export const BANNED_WORDS_IN_DATA_SHEETS = ['利好', '承压', '行业向好', '竞争激烈', 'AI 赋能', 'AI赋能']

export const WEEK_RULE = '周次格式 2026-W49；统计区间周一至周日；数据截止日各源不同就分开标。'
