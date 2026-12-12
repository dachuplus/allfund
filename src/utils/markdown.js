/**
 * 轻量、零依赖、防 XSS 的 Markdown 渲染器 + 合规词检测。
 *
 * 设计原则：
 *  1. 先整体 escapeHtml，再解析受控子集 → 用户无法注入原始 HTML / 脚本。
 *  2. 链接 / 图片 URL 经 sanitizeUrl 白名单校验，非法 URL 降级为 '#'。
 *  3. 仅支持安全子集（标题/粗体/斜体/行内代码/代码块/引用/列表/分隔线/链接/图片），
 *     不渲染原始 HTML，规避存储型 XSS。
 *
 * 合规：checkCompliance 复用与后端一致的禁语集合（前端预检，后端触发器为最终护栏）。
 */

// 与后端 guard_article_compliance 保持一致的禁语（含中英文）
export const FORBIDDEN_WORDS = [
  '保本', '稳赚', '必涨', '保证收益', '承诺收益', '推荐买入', '跟单',
  '代客理财', '零风险', '稳赚不赔', '高收益无风险', '内部消息', '包赚',
  'guaranteed', '保证盈利', '保底',
]

/** 合规预检：返回命中的禁语数组（空数组表示通过） */
export function checkCompliance(text) {
  const t = String(text || '')
  const hits = []
  for (const w of FORBIDDEN_WORDS) {
    if (t.indexOf(w) !== -1) hits.push(w)
  }
  return hits
}

/** HTML 转义 */
export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * URL 白名单：仅允许 http(s) / mailto / 相对路径 / 锚点 / 裸域名（补 https）。
 * 其余（如 javascript:、data:）一律降级为 '#'。
 */
export function sanitizeUrl(url) {
  const u = String(url || '').trim()
  if (!u) return '#'
  if (/^(https?:\/\/|mailto:|#|\/|\.\/|\.\.\/)/i.test(u)) return u
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(u)) return 'https://' + u // 裸域名补 https
  return '#'
}

/**
 * 仅允许白名单内的 CSS 属性，且值严格匹配安全模式，杜绝 XSS（expression() / url() / javascript: 等）。
 * 支持：font-size / line-height / margin-top / margin-bottom（数值+px/em/rem）、
 * font-weight（100–900 / bold / normal）、text-align。
 */
const STYLE_RULES = {
  'font-size': /^(\d{1,3})(px|em|rem)$/,
  'line-height': /^(normal|\d{1,2}(\.\d+)?)$/,
  'margin-top': /^(\d{1,3})(px|em|rem)$/,
  'margin-bottom': /^(\d{1,3})(px|em|rem)$/,
  'font-weight': /^(\d{3}|bold|normal)$/,
  'text-align': /^(left|center|right|justify)$/,
}
export function sanitizeStyle(styleStr) {
  const decls = String(styleStr || '').split(';')
  const out = []
  for (const d of decls) {
    const idx = d.indexOf(':')
    if (idx === -1) continue
    const prop = d.slice(0, idx).trim().toLowerCase()
    const val = d.slice(idx + 1).trim().toLowerCase()
    const rule = STYLE_RULES[prop]
    if (rule && rule.test(val)) out.push(prop + ':' + val)
  }
  return out.join(';')
}

/** 行内渲染（输入已为转义后文本） */
function renderInline(text) {
  // 1) 保护行内代码，避免其中内容被二次格式化
  const codes = []
  let s = text.replace(/`([^`]+)`/g, (m, c) => {
    codes.push(c)
    return '\u0000CODE' + (codes.length - 1) + '\u0000'
  })
  // 2) 图片（必须先于链接，避免被链接规则吞掉 '!'）
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt, u) => {
    return '<img src="' + escapeHtml(sanitizeUrl(u)) + '" alt="' + alt + '" />'
  })
  // 3) 链接
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, u) => {
    return '<a href="' + escapeHtml(sanitizeUrl(u)) + '" target="_blank" rel="noopener noreferrer">' + t + '</a>'
  })
  // 4) 粗体 / 斜体
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  s = s.replace(/(^|[^a-zA-Z0-9_])_([^_]+)_/g, '$1<em>$2</em>')
  // 4.5) 行内字号 [[fs:18px]]文字[[/fs]]（仅白名单字号，防注入）
  s = s.replace(/\[\[fs:(\d{1,3})(px|em|rem)\]\]([\s\S]*?)\[\[\/fs\]\]/g, (m, num, unit, text) => {
    const safe = sanitizeStyle('font-size:' + num + unit)
    if (!safe) return m
    return '<span style="' + safe + '">' + text + '</span>'
  })
  // 5) 还原行内代码
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (m, i) => '<code>' + codes[Number(i)] + '</code>')
  return s
}

/**
 * GFM 表格解析：把已 escapeHtml 的行数组中的表格块渲染为 <table>。
 * 支持的语法（表头行 + 分隔行 + 若干数据行）：
 *   | 列1 | 列2 |
 *   | :--- | ---: |
 *   | 值1 | 值2 |
 * 分隔行每格必须是 :?-{3,}:?（冒号可选，3 个以上横杠），列数须与表头一致。
 * 单元格用 \| 转义竖线（split 时只在未转义的 | 处切分）。
 * 返回 { html, end }（end 为表格占用的最后一行下标），或 null（本行不是表格）。
 */
function splitTableRow(line) {
  // 去掉行首/行尾的可选 |（转义的 \| 不算结尾分隔符）
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  // 占位符法处理 \|（比负向后顾正则兼容性更好），再按 | 切分后还原
  const PH = '\u0001BAR\u0001'
  s = s.replace(/\\\|/g, PH)
  return s.split('|').map((c) => c.trim().split(PH).join('|'))
}
function isTableDivider(line) {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c))
}
function tryRenderTable(lines, start) {
  const headerLine = lines[start]
  if (typeof headerLine !== 'string' || !headerLine.includes('|')) return null
  const dividerLine = lines[start + 1]
  if (typeof dividerLine !== 'string' || !isTableDivider(dividerLine)) return null
  const headers = splitTableRow(headerLine)
  const aligns = splitTableRow(dividerLine).map((c) => {
    const left = c.startsWith(':')
    const right = c.endsWith(':')
    return left && right ? 'center' : right ? 'right' : left ? 'left' : ''
  })
  if (aligns.length !== headers.length) return null

  const alignAttr = (i) => (aligns[i] ? ' style="text-align:' + aligns[i] + '"' : '')
  // 包一层 .table-scroll：移动端窄屏可横向滚动，避免表格挤变形
  let html = '<div class="table-scroll"><table><thead><tr>'
  headers.forEach((h, i) => { html += '<th' + alignAttr(i) + '>' + renderInline(h) + '</th>' })
  html += '</tr></thead><tbody>'
  let end = start + 1
  for (let i = start + 2; i < lines.length; i++) {
    const row = lines[i]
    // 数据行须含 |，且不能是空行/另一个分隔行/块级标记，避免吞掉后续正文
    if (typeof row !== 'string' || !row.includes('|') || isTableDivider(row)) break
    if (/^\s*$/.test(row) || /^(#{1,4})\s|^\s*[-*+]\s|^\s*\d+\.\s|^>|^```|^:::|^<hr/.test(row)) break
    const cells = splitTableRow(row)
    // 列数对齐表头：多出的列并入末列（避免内容丢失），不足补空
    const normalized = cells.slice(0, headers.length)
    if (cells.length > headers.length) {
      normalized[headers.length - 1] = cells.slice(headers.length - 1).join('|')
    }
    while (normalized.length < headers.length) normalized.push('')
    html += '<tr>'
    for (let j = 0; j < headers.length; j++) {
      html += '<td' + alignAttr(j) + '>' + renderInline(normalized[j]) + '</td>'
    }
    html += '</tr>'
    end = i
  }
  html += '</tbody></table></div>'
  return { html, end }
}

/**
 * 渲染块级容器内的内容（对齐 / 自定义样式容器共用，保留段落/列表/标题等块级结构）。
 * 输入为已 escapeHtml 的行数组（由 renderMarkdown 转入），不再二次转义。
 */
function renderBlockContent(lines) {
  // 注意：lines 已经由 renderMarkdown 统一 escapeHtml 过，此处不可再转义
  let html = ''
  let para = []
  let inList = null

  function flushPara() {
    if (para.length) {
      // 单行换行（编辑器里按回车）渲染为 <br> 软换行，与公众号 mdToWechatHtml 行为一致；
      // 空行仍作为段落分隔（下方循环已处理）。
      html += '<p>' + renderInline(para.join('<br>')) + '</p>'
      para = []
    }
  }
  function closeList() {
    if (inList) { html += '</' + inList + '>'; inList = null }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // GFM 表格（须在列表/分隔线之前判断，分隔行本身形似分隔线）
    const tbl = tryRenderTable(lines, i)
    if (tbl) {
      flushPara(); closeList()
      html += tbl.html
      i = tbl.end
      continue
    }
    // 标题
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      flushPara(); closeList()
      html += '<h' + h[1].length + '>' + renderInline(h[2]) + '</h' + h[1].length + '>'
      continue
    }
    // 分隔线
    if (/^(\s*[-*_])\s*(\1\s*){2,}$/.test(line)) {
      flushPara(); closeList()
      html += '<hr />'
      continue
    }
    // 引用（escapeHtml 会把 > 变成 &gt;，两种都要认）
    if (/^(?:>|&gt;)\s?/.test(line)) {
      flushPara(); closeList()
      html += '<blockquote>' + renderInline(line.replace(/^(?:>|&gt;)\s?/, '')) + '</blockquote>'
      continue
    }
    // 无序列表
    const ul = line.match(/^\s*[-*+]\s+(.*)$/)
    if (ul) {
      flushPara()
      if (inList !== 'ul') { closeList(); html += '<ul>'; inList = 'ul' }
      html += '<li>' + renderInline(ul[1]) + '</li>'
      continue
    }
    // 有序列表
    const ol = line.match(/^\s*\d+\.\s+(.*)$/)
    if (ol) {
      flushPara()
      if (inList !== 'ol') { closeList(); html += '<ol>'; inList = 'ol' }
      html += '<li>' + renderInline(ol[1]) + '</li>'
      continue
    }
    // 空行 → 段落分隔
    if (/^\s*$/.test(line)) {
      flushPara(); closeList()
      continue
    }
    // 普通行
    para.push(line)
  }

  flushPara()
  closeList()
  return html
}

/**
 * 渲染 Markdown 安全子集为 HTML 字符串。
 * 输入会先经 escapeHtml，因此用户无法注入 HTML / 脚本。
 */
export function renderMarkdown(md) {
  if (!md) return ''
  const escaped = escapeHtml(md)
  const lines = escaped.split(/\r?\n/)
  let html = ''
  let inList = null // 'ul' | 'ol'
  let inCode = false
  let codeBuf = []
  let para = []
  let inAlign = null // 'left' | 'center' | 'right' | 'justify'
  let alignBuf = []
  let inStyle = null // 自定义样式容器的 sanitize 后 style 串
  let styleBuf = []

  function flushPara() {
    if (para.length) {
      // 单行换行（编辑器里按回车）渲染为 <br> 软换行，与公众号 mdToWechatHtml 行为一致；
      // 空行仍作为段落分隔（下方循环已处理）。
      html += '<p>' + renderInline(para.join('<br>')) + '</p>'
      para = []
    }
  }
  function closeList() {
    if (inList) {
      html += '</' + inList + '>'
      inList = null
    }
  }

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]

    // 代码围栏 ```
    if (/^```/.test(line)) {
      if (inCode) {
        html += '<pre><code>' + codeBuf.join('\n') + '</code></pre>'
        codeBuf = []
        inCode = false
      } else {
        flushPara()
        closeList()
        inCode = true
      }
      continue
    }
    if (inCode) {
      codeBuf.push(line)
      continue
    }

    // 自定义样式容器 :::style font-size:17px;line-height:1.6;margin-bottom:24px ... :::
    // 仅接受 sanitizeStyle 白名单内的属性，杜绝 CSS 注入。
    const styleOpen = line.match(/^:::\s*style\s+(.+?)\s*$/)
    if (styleOpen) {
      flushPara()
      closeList()
      const safe = sanitizeStyle(styleOpen[1])
      if (safe) {
        inStyle = safe
        styleBuf = []
        continue
      }
      // 非法 style 直接当普通段落处理（落空）
    }
    if (inStyle) {
      if (/^:::\s*$/.test(line)) {
        html += '<div style="' + inStyle + '">' + renderBlockContent(styleBuf) + '</div>'
        inStyle = null
        styleBuf = []
      } else {
        styleBuf.push(line)
      }
      continue
    }

    // 对齐容器 :::left / :::center / :::right / :::justify ... :::（白名单，仅四类，防 XSS）
    const alignOpen = line.match(/^:::\s*(left|center|right|justify)\s*$/)
    if (alignOpen) {
      flushPara()
      closeList()
      inAlign = alignOpen[1]
      alignBuf = []
      continue
    }
    if (inAlign) {
      if (/^:::\s*$/.test(line)) {
        // 对齐容器内：保留段落/列表等结构，不拍平
        html += '<div class="align-' + inAlign + '">' + renderBlockContent(alignBuf) + '</div>'
        inAlign = null
        alignBuf = []
      } else {
        alignBuf.push(line)
      }
      continue
    }

    // GFM 表格（须在分隔线之前：表头下方分隔行形似分隔线，先由 tryRenderTable 整体消费）
    const tbl = tryRenderTable(lines, n)
    if (tbl) {
      flushPara()
      closeList()
      html += tbl.html
      n = tbl.end
      continue
    }

    // 标题 # ~ ####
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      flushPara()
      closeList()
      const lvl = h[1].length
      html += '<h' + lvl + '>' + renderInline(h[2]) + '</h' + lvl + '>'
      continue
    }

    // 分隔线
    if (/^(\s*[-*_])\s*(\1\s*){2,}$/.test(line)) {
      flushPara()
      closeList()
      html += '<hr />'
      continue
    }

    // 引用（escapeHtml 会把 > 变成 &gt;，两种都要认）
    if (/^(?:>|&gt;)\s?/.test(line)) {
      flushPara()
      closeList()
      html += '<blockquote>' + renderInline(line.replace(/^(?:>|&gt;)\s?/, '')) + '</blockquote>'
      continue
    }

    // 无序列表
    const ul = line.match(/^\s*[-*+]\s+(.*)$/)
    if (ul) {
      flushPara()
      if (inList !== 'ul') {
        closeList()
        html += '<ul>'
        inList = 'ul'
      }
      html += '<li>' + renderInline(ul[1]) + '</li>'
      continue
    }

    // 有序列表
    const ol = line.match(/^\s*\d+\.\s+(.*)$/)
    if (ol) {
      flushPara()
      if (inList !== 'ol') {
        closeList()
        html += '<ol>'
        inList = 'ol'
      }
      html += '<li>' + renderInline(ol[1]) + '</li>'
      continue
    }

    // 空行
    if (/^\s*$/.test(line)) {
      flushPara()
      closeList()
      continue
    }

    // 普通段落行
    para.push(line)
  }

  flushPara()
  closeList()
  if (inAlign) {
    html += '<div class="align-' + inAlign + '">' + renderBlockContent(alignBuf) + '</div>'
  }
  if (inStyle) {
    // 末尾未闭合的样式容器：按已收集的 style 渲染（兜底，避免内容丢失）
    html += '<div style="' + inStyle + '">' + renderBlockContent(styleBuf) + '</div>'
  }
  if (inCode) {
    html += '<pre><code>' + codeBuf.join('\n') + '</code></pre>'
  }
  return html
}
