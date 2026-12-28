import MarkdownIt from 'markdown-it'
import { parseDemoBlock, parseLocalFrame } from './demoBlock'
import { installLocalLinks, typoraRoot } from './localLinks'
import { diagramBlock } from './diagramSyntax'
import { delimitedMath, inlineMath } from './inlineMath'
import katex from 'katex'
import { full as emoji } from 'markdown-it-emoji'
import tasks from 'markdown-it-task-lists'
import mark from 'markdown-it-mark'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import footnote from 'markdown-it-footnote'
import cjk from 'markdown-it-cjk-friendly'
import katexPlugin from '@vscode/markdown-it-katex'
import hljs from 'highlight.js/lib/common'
import type { Heading, RenderResult } from './model'

const md = new MarkdownIt({
  html: true,
  linkify: true,
  breaks: true,
  highlight(code, lang) {
    if (lang && code.length < 64000 && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
      } catch {}
    }
    return ''
  },
})
md.use(cjk).use(mark).use(sub).use(sup).use(footnote).use(tasks).use(emoji, { shortcuts: {} })
const math = typeof katexPlugin === 'function' ? katexPlugin : (katexPlugin as any).default
const mathLimits = {
  trust: false,
  maxSize: 20,
  maxExpand: 500,
}
md.use(math, { ...mathLimits, throwOnError: false, enableFencedBlocks: true })
const escape = md.utils.escapeHtml
const rules = md.renderer.rules
md.inline.ruler.before('escape', 'delimited_math', (state, silent) => {
  const match = delimitedMath(state.src, state.pos, state.posMax)
  if (!match) return false
  if (!silent) {
    const token = state.push('delimited_math', 'math', 0)
    token.content = match.content
    token.block = match.display
  }
  state.pos = match.next
  return true
})
rules.delimited_math = (tokens, i) => {
  const { content, block } = tokens[i]
  try {
    return katex.renderToString(content, { ...mathLimits, displayMode: block, throwOnError: true })
  } catch {
    return escape(block ? '[' + content + ']' : '(' + content + ')')
  }
}

const literalCode = rules.code_inline!
rules.code_inline = (tokens, i, opts, env, renderer) => {
  const { markup, content } = tokens[i]
  // Double backticks are an explicit escape hatch for literal examples.
  const tex = markup === '`' && inlineMath(content)
  if (tex) {
    try {
      const html = katex.renderToString(tex, {
        ...mathLimits,
        throwOnError: true,
        strict: 'ignore',
      })
      return (
        '<span class="inline-formula" role="math" aria-label="' +
        escape(content) +
        '">' +
        html +
        '</span>'
      )
    } catch {
      // Don't replace working code with an error from the typesetter.
    }
  }
  return literalCode(tokens, i, opts, env, renderer)
}
const originalFence = rules.fence!
rules.fence = (tokens, i, opts, env, renderer) => {
  const lang = tokens[i].info.trim().split(/\s+/)[0]
  // Complete standalone diagrams were extracted before Markdown rendering.
  // Avoid dumping a half-written or nested Mermaid definition into the page.
  if (lang.toLowerCase() === 'mermaid')
    return '<div class="diagram-notice" role="status">无法显示图表，请检查 Mermaid 代码块是否完整且单独成段。</div>'
  const output = originalFence(tokens, i, opts, env, renderer)
  if (lang === 'math') return output
  return `<div class="codeframe"><div class="codebar"><span>${escape(lang || 'text')}</span><button class="copy" type="button">复制</button></div>${output}</div>`
}

installLocalLinks(md)

const accents: Record<string, string> = {
  note: '笔记',
  tip: '提示',
  important: '重要',
  warning: '注意',
  caution: '警告',
}
const accentIcon: Record<string, string> = {
  note: 'M12 16v-4m0-4h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  tip: 'M9 18h6m-5 4h4M9 14c0-2-4-2-4-7a7 7 0 0 1 14 0c0 5-4 5-4 7',
  important: 'M12 7v6m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  warning:
    'M12 9v4m0 3h.01M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z',
}
function toc(headings: Heading[]) {
  return (
    '<nav class="toc">' +
    headings
      .map(
        (h) =>
          `<a class="toc-${h.level}" href="#${escape(encodeURIComponent(h.id))}">${escape(h.title)}</a>`,
      )
      .join('') +
    '</nav>'
  )
}
function render(raw: string, demos: boolean): RenderResult {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const front = /^---[ \t]*\n([\s\S]+?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
  const env = {}
  const body = front ? text.slice(front[0].length) : text
  const tokens = md.parse(body, env)
  let lines: string[] | undefined
  const headings: Heading[] = []
  const slugs = new Map<string, number>()
  const tocs: number[] = []
  const chunks: RenderResult['chunks'] = []
  let chunk = front
    ? `<details class="front"><summary>文档信息</summary><pre>${escape(front[1])}</pre></details>`
    : ''
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i],
      inline = tokens[i + 1]
    if (token.type === 'heading_open' && inline?.children) {
      const title =
        inline.children
          .filter((c) =>
            ['text', 'code_inline', 'math_inline', 'delimited_math', 'image', 'emoji'].includes(
              c.type,
            ),
          )
          .map((c) => c.content)
          .join('')
          .trim() || inline.content
      const slug =
        title
          .toLowerCase()
          .replace(/\s+/g, '-')
          .replace(/[^\p{L}\p{M}\p{N}_-]/gu, '') || 'section'
      const duplicate = slugs.get(slug) || 0
      slugs.set(slug, duplicate + 1)
      const id = duplicate ? slug + '-' + duplicate : slug
      token.attrSet('id', id)
      headings.push({ level: Number(token.tag[1]), title, id })
    }
    if (token.type === 'paragraph_open' && inline?.content.trim().toLowerCase() === '[toc]')
      tocs.push(i)
    if (token.type === 'blockquote_open' && inline?.type === 'paragraph_open') {
      const children = tokens[i + 2]?.children
      const tag = children?.[0]?.content.match(/^\[!(NOTE|IMPORTANT|TIP|CAUTION|WARNING)\]\s*/i)
      if (children && tag) {
        const type = tag[1].toLowerCase()
        token.attrSet('class', 'callout ' + type)
        const after = children[0].content.slice(tag[0].length)
        const icon = accentIcon[type] || accentIcon.warning
        children[0].type = 'html_inline'
        children[0].content = `<span class="callout-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${icon}"></path></svg>${accents[type]}</span>${escape(after)}`
        if (!after && ['softbreak', 'hardbreak'].includes(children[1]?.type || ''))
          children.splice(1, 1)
      }
    }
  }
  for (const i of tocs) {
    tokens[i].hidden = tokens[i + 2].hidden = true
    tokens[i + 1].type = 'html_block'
    tokens[i + 1].content = toc(headings)
  }
  // Split only at complete, top-level blocks. Large books become visible one batch at a time.
  let start = 0,
    count = 0,
    htmlDepth = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!htmlDepth && t.level === 0 && (t.type === 'fence' || (demos && t.type === 'html_block'))) {
      let block
      if (t.type === 'html_block') block = parseLocalFrame(t, md.utils.unescapeAll)
      else if (demos && t.info.trimStart().startsWith('zhiye-demo'))
        block = parseDemoBlock(t, (lines ??= body.split('\n')))
      else if (/^\s*(mermaid|flow(?:chart)?|sequence)\b/i.test(t.info))
        block = diagramBlock(t, (lines ??= body.split('\n')))
      if (block) {
        if (i > start) chunk += md.renderer.render(tokens.slice(start, i), md.options, env)
        if (chunk) chunks.push(chunk)
        chunks.push(block)
        count = 0
        chunk = ''
        start = i + 1
        continue
      }
    }
    if (t.type === 'html_block') {
      for (const match of t.content.matchAll(
        /<(\/?)(?:details|div|section|table|figure)(?:\s[^<>]*)?>/gi,
      ))
        htmlDepth = Math.max(0, htmlDepth + (match[1] ? -1 : 1))
    }
    count += t.content.length
    if (
      i === tokens.length - 1 ||
      (t.level === 0 && t.nesting !== 1 && !htmlDepth && (count > 10000 || i - start > 160))
    ) {
      chunk += md.renderer.render(tokens.slice(start, i + 1), md.options, env)
      chunks.push(chunk)
      chunk = ''
      start = i + 1
      count = 0
    }
  }
  if (chunk) chunks.push(chunk)
  return { headings, chunks, imageRoot: typoraRoot(front?.[1]) }
}
self.onmessage = (event: MessageEvent<{ text: string; demos: boolean }>) => {
  try {
    self.postMessage(render(event.data.text, event.data.demos))
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
