/**
 * HTML → Markdown 反向转换器（与 markdown.js 的 renderMarkdown 配套）。
 *
 * 用途：文章编辑器改为「所见即所得」后，contenteditable 里的 HTML 必须能无损回到 Markdown，
 * 否则用户写了长文再切模式/保存会丢格式。覆盖 renderMarkdown 支持的全部语法：
 * 标题 / 段落软换行 / 粗斜体 / 行内代码 / 代码块 / 引用 / 列表 / 分隔线 /
 * 链接图片 / GFM 表格 / :::align 容器 / :::style 容器 / [[fs:..]] 行内字号。
 *
 * 浏览器用原生 DOMParser；Node 自测走内置 TinyDOMParser（零依赖），便于 build 前跑往返测试。
 */

import { escapeHtml, sanitizeUrl } from './markdown.js'

const VOID_TAGS = new Set([
  'AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK',
  'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR',
])
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK', 'TITLE'])
const ALLOWED_STYLE_KEYS = ['font-size', 'line-height', 'margin-top', 'margin-bottom', 'font-weight', 'text-align']
const ALLOWED_TAGS = new Set([
  'P', 'DIV', 'SPAN', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4',
  'STRONG', 'B', 'EM', 'I', 'U', 'CODE', 'PRE', 'BLOCKQUOTE',
  'UL', 'OL', 'LI', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD',
])

/* ---------------- 轻量 DOM（Node 自测用） ---------------- */

function decodeEntities(s) {
  return String(s == null ? '' : s).replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|#39);/gi,
    (m, e) => {
      const k = e.toLowerCase()
      if (k === 'amp') return '&'
      if (k === 'lt') return '<'
      if (k === 'gt') return '>'
      if (k === 'quot') return '"'
      if (k === 'apos' || k === '#39') return "'"
      if (k === 'nbsp') return ' '
      if (k.startsWith('#x')) {
        try { return String.fromCodePoint(parseInt(k.slice(2), 16)) } catch (_) { return m }
      }
      try { return String.fromCodePoint(parseInt(k.slice(1), 10)) } catch (_) { return m }
    },
  )
}

class TinyNode {
  constructor(nodeType, nodeName = '', value = '') {
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.nodeValue = value
    this.childNodes = []
    this.attributes = {}
  }
}

function tinyParse(html) {
  const root = new TinyNode(9, '#document')
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<(\/?)([a-zA-Z0-9:-]+)((?:"[^"]*"|'[^']*'|[^>])*)>|([^<]+)/g
  let m
  while ((m = re.exec(String(html || ''))) !== null) {
    const raw = m[0]
    if (raw.startsWith('<!--') || raw.startsWith('<!')) continue
    if (m[4] != null) {
      const text = decodeEntities(m[4])
      if (!text) continue
      stack[stack.length - 1].childNodes.push(new TinyNode(3, '#text', text))
      continue
    }
    const closing = m[1] === '/'
    const name = m[2].toUpperCase()
    if (closing) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].nodeName === name) {
          stack.length = i
          break
        }
      }
      continue
    }
    const node = new TinyNode(1, name)
    const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
    let a
    while ((a = attrRe.exec(m[3] || '')) !== null) {
      const key = a[1].toLowerCase()
      const val = decodeEntities(a[2] != null ? a[2] : a[3] != null ? a[3] : a[4] != null ? a[4] : '')
      node.attributes[key] = val
    }
    stack[stack.length - 1].childNodes.push(node)
    if (!VOID_TAGS.has(name) && !/\/\s*$/.test(m[3] || '')) stack.push(node)
  }
  return root
}

function parseDocument(html) {
  if (typeof DOMParser !== 'undefined') {
    try { return new DOMParser().parseFromString(String(html || ''), 'text/html') } catch (_) { /* fall through */ }
  }
  return tinyParse(html)
}

function nodeNameOf(node) {
  return String((node && node.nodeName) || '').toUpperCase()
}
function isText(node) {
  return !!node && node.nodeType === 3
}
function isElement(node) {
  return !!node && node.nodeType === 1
}
function childNodes(node) {
  return node && node.childNodes ? Array.from(node.childNodes) : []
}
function getAttr(node, name) {
  if (!isElement(node)) return ''
  if (typeof node.getAttribute === 'function') return node.getAttribute(name) || ''
  return (node.attributes && node.attributes[name]) || ''
}
function textOf(node) {
  if (!node) return ''
  if (isText(node)) return String(node.nodeValue || node.nodeData || '')
  if (isElement(node) && SKIP_TAGS.has(nodeNameOf(node))) return ''
  return childNodes(node).map(textOf).join('')
}
function walk(node, fn) {
  if (!node) return
  fn(node)
  for (const c of childNodes(node)) walk(c, fn)
}
function findAll(node, name) {
  const out = []
  walk(node, (n) => { if (nodeNameOf(n) === name) out.push(n) })
  return out
}
function findFirst(node, name) {
  let found = null
  walk(node, (n) => { if (!found && nodeNameOf(n) === name) found = n })
  return found
}
function hasBlockChild(node) {
  let found = false
  walk(node, (n) => {
    if (found || n === node || !isElement(n)) return
    if (/^(P|DIV|H[1-4]|BLOCKQUOTE|PRE|UL|OL|TABLE|HR)$/.test(nodeNameOf(n))) found = true
  })
  return found
}
function docBody(doc) {
  if (doc && doc.body) return doc.body
  let body = null
  walk(doc, (n) => { if (!body && nodeNameOf(n) === 'BODY') body = n })
  return body || doc
}

/* ---------------- style / class 工具 ---------------- */

function styleProps(node) {
  const out = {}
  String(getAttr(node, 'style') || '').split(';').forEach((d) => {
    const i = d.indexOf(':')
    if (i === -1) return
    const k = d.slice(0, i).trim().toLowerCase()
    const v = d.slice(i + 1).trim().toLowerCase()
    if (ALLOWED_STYLE_KEYS.indexOf(k) !== -1 && v) out[k] = v
  })
  return out
}
function serializeStyle(props) {
  return ALLOWED_STYLE_KEYS
    .filter((k) => props[k])
    .map((k) => k + ':' + props[k])
    .join(';')
}
function alignClass(node) {
  const cls = String(getAttr(node, 'class') || '')
  const m = cls.match(/align-(left|center|right|justify)/)
  return m ? m[1] : ''
}
function alignOf(node) {
  const cls = alignClass(node)
  if (cls) return cls
  const props = styleProps(node)
  return props['text-align'] || String(getAttr(node, 'align') || '').toLowerCase() || ''
}
function wrapAlign(md, align) {
  if (!md || !md.trim() || !align) return md
  return ':::' + align + '\n' + md.trim() + '\n:::\n\n'
}
function wrapStyle(md, props) {
  const style = serializeStyle(props)
  if (!md || !md.trim() || !style) return md
  return ':::style ' + style + '\n' + md.trim() + '\n:::\n\n'
}

/* ---------------- 行内转换 ---------------- */

function inlineToMd(nodes) {
  return childNodes({ childNodes: nodes }).map((node) => {
    if (isText(node)) return String(node.nodeValue || '')
    if (!isElement(node)) return ''
    const name = nodeNameOf(node)
    if (SKIP_TAGS.has(name)) return ''
    if (name === 'BR') return '\n'
    if (name === 'IMG') {
      const alt = getAttr(node, 'alt') || ''
      const src = sanitizeUrl(getAttr(node, 'src'))
      return '![' + alt + '](' + src + ')'
    }
    if (name === 'STRONG' || name === 'B') {
      const inner = inlineToMd(childNodes(node))
      return inner.trim() ? '**' + inner + '**' : inner
    }
    if (name === 'EM' || name === 'I') {
      const inner = inlineToMd(childNodes(node))
      return inner.trim() ? '*' + inner + '*' : inner
    }
    if (name === 'CODE') {
      const code = textOf(node).replace(/`/g, '')
      return '`' + code + '`'
    }
    if (name === 'A') {
      const inner = inlineToMd(childNodes(node))
      const href = sanitizeUrl(getAttr(node, 'href'))
      return '[' + inner + '](' + href + ')'
    }
    if (name === 'SPAN') {
      const props = styleProps(node)
      const fs = String(props['font-size'] || '')
      const mm = fs.match(/^(\d{1,3})(px|em|rem)$/)
      const inner = inlineToMd(childNodes(node))
      if (mm && inner.trim()) return '[[fs:' + mm[1] + mm[2] + ']]' + inner + '[[/fs]]'
      return inner
    }
    return inlineToMd(childNodes(node))
  }).join('')
}

/* ---------------- 块级转换 ---------------- */

function normalizeMd(md) {
  return String(md || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim()
}

function blockNodes(nodes) {
  const parts = []
  for (const node of childNodes({ childNodes: nodes })) {
    const md = blockToMd(node)
    if (md && md.trim()) parts.push(md.replace(/\s+$/, ''))
  }
  return normalizeMd(parts.join('\n\n'))
}

function blockToMd(node) {
  if (!node) return ''
  if (isText(node)) {
    const t = String(node.nodeValue || '')
    return /\S/.test(t) ? t.trim() + '\n\n' : ''
  }
  if (!isElement(node)) return ''
  const name = nodeNameOf(node)
  if (SKIP_TAGS.has(name)) return ''
  if (name === 'BR') return '\n'
  if (name === 'HR') return '---\n\n'
  if (name === 'THEAD' || name === 'TBODY' || name === 'TFOOT') return blockNodes(childNodes(node))
  if (name === 'COLGROUP' || name === 'COL') return ''

  if (/^H[1-4]$/.test(name)) {
    const inner = inlineToMd(childNodes(node)).trim()
    if (!inner) return ''
    const md = '#'.repeat(Number(name[1])) + ' ' + inner + '\n\n'
    const align = alignOf(node)
    const props = styleProps(node)
    if (align && !props['text-align']) return wrapAlign(md, align)
    if (Object.keys(props).length) return wrapStyle(md, props)
    return md
  }

  if (name === 'P' || name === 'DIV' || name === 'SECTION' || name === 'ARTICLE') {
    const cls = String(getAttr(node, 'class') || '')
    if (name === 'DIV' && cls.indexOf('table-scroll') !== -1) return blockNodes(childNodes(node))
    const inner = name === 'P'
      ? inlineToMd(childNodes(node)).trim()
      : blockNodes(childNodes(node))
    if (!inner) return ''
    const align = alignOf(node)
    const props = styleProps(node)
    if (align && !props['text-align']) return wrapAlign(inner + '\n\n', align)
    if (Object.keys(props).length) return wrapStyle(inner + '\n\n', props)
    return inner + '\n\n'
  }

  if (name === 'BLOCKQUOTE') {
    const inner = blockNodes(childNodes(node))
    if (!inner) return ''
    return inner.split('\n').map((l) => (l.trim() ? '> ' + l : '>')).join('\n') + '\n\n'
  }

  if (name === 'PRE') {
    const codeEl = findFirst(node, 'CODE') || node
    const code = textOf(codeEl).replace(/\n+$/, '')
    return '```\n' + code + '\n```\n\n'
  }

  if (name === 'UL' || name === 'OL') {
    const ordered = name === 'OL'
    const items = childNodes(node).filter((n) => nodeNameOf(n) === 'LI')
    if (!items.length) return ''
    const lines = items.map((li) => {
      const inner = blockNodes(childNodes(li)).replace(/\n\n+/g, '\n').trim()
      return (ordered ? '1. ' : '- ') + inner
    })
    return lines.join('\n') + '\n\n'
  }

  if (name === 'TABLE') return tableToMd(node)

  if (hasBlockChild(node)) return blockNodes(childNodes(node))
  const inline = inlineToMd(childNodes(node)).trim()
  return inline ? inline + '\n\n' : ''
}

function cellNodes(tr) {
  return childNodes(tr).filter((n) => nodeNameOf(n) === 'TH' || nodeNameOf(n) === 'TD')
}

function cellText(cell) {
  return inlineToMd(childNodes(cell))
    .replace(/\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
}

function tableToMd(table) {
  const trs = findAll(table, 'TR')
  if (!trs.length) return ''
  const rows = trs
    .map((tr) => cellNodes(tr))
    .filter((cells) => cells.length)
  if (!rows.length) return ''

  let headerIdx = rows.findIndex((cells) => cells.some((c) => nodeNameOf(c) === 'TH'))
  if (headerIdx === -1) headerIdx = 0
  const header = rows[headerIdx]
  const aligns = header.map((c) => {
    const props = styleProps(c)
    return props['text-align'] || String(getAttr(c, 'align') || '').toLowerCase() || ''
  })
  const divider = aligns.map((a) => {
    if (a === 'center') return ':---:'
    if (a === 'right') return '---:'
    if (a === 'left') return ':---'
    return '---'
  })
  const lines = []
  lines.push('| ' + header.map(cellText).join(' | ') + ' |')
  lines.push('| ' + divider.join(' | ') + ' |')
  rows.forEach((cells, i) => {
    if (i === headerIdx) return
    const row = cells.slice(0, header.length)
    while (row.length < header.length) row.push(null)
    lines.push('| ' + row.map((c) => (c ? cellText(c) : '')).join(' | ') + ' |')
  })
  return lines.join('\n') + '\n\n'
}

/** HTML 字符串 → Markdown 字符串 */
export function htmlToMarkdown(html) {
  if (!html) return ''
  const doc = parseDocument(html)
  return normalizeMd(blockNodes(childNodes(docBody(doc))))
}

/* ---------------- 粘贴 HTML 白名单清洗 ---------------- */

function serializeNode(node) {
  if (isText(node)) return escapeHtml(String(node.nodeValue || ''))
  if (!isElement(node)) return ''
  const name = nodeNameOf(node)
  if (SKIP_TAGS.has(name)) return ''
  const children = childNodes(node).map(serializeNode).join('')
  if (!ALLOWED_TAGS.has(name)) return children
  const attrs = []
  if (name === 'A') attrs.push('href="' + escapeHtml(sanitizeUrl(getAttr(node, 'href'))) + '"')
  if (name === 'IMG') {
    attrs.push('src="' + escapeHtml(sanitizeUrl(getAttr(node, 'src'))) + '"')
    attrs.push('alt="' + escapeHtml(getAttr(node, 'alt') || '') + '"')
  }
  const cls = String(getAttr(node, 'class') || '')
    .split(/\s+/)
    .filter((c) => c === 'table-scroll' || /^align-(left|center|right|justify)$/.test(c))
    .join(' ')
  if (cls) attrs.push('class="' + escapeHtml(cls) + '"')
  const style = serializeStyle(styleProps(node))
  if (style) attrs.push('style="' + escapeHtml(style) + '"')
  const open = '<' + name.toLowerCase() + (attrs.length ? ' ' + attrs.join(' ') : '') + '>'
  if (VOID_TAGS.has(name)) return '<' + name.toLowerCase() + (attrs.length ? ' ' + attrs.join(' ') : '') + '>'
  return open + children + '</' + name.toLowerCase() + '>'
}

/** 只保留编辑器支持的 HTML 子集，去掉脚本 / 事件 / 任意样式，防止粘贴带入脏内容 */
export function sanitizePastedHtml(html) {
  if (!html) return ''
  const doc = parseDocument(html)
  return childNodes(docBody(doc)).map(serializeNode).join('')
}
