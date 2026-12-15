import MarkdownIt from 'markdown-it'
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
md.use(cjk).use(mark).use(sub).use(sup).use(footnote).use(tasks)
const math = typeof katexPlugin === 'function' ? katexPlugin : (katexPlugin as any).default
md.use(math, {
  throwOnError: false,
  enableFencedBlocks: true,
  trust: false,
  maxSize: 20,
  maxExpand: 500,
})
const escape = md.utils.escapeHtml
const rules = md.renderer.rules
const originalFence = rules.fence!
rules.fence = (tokens, i, opts, env, renderer) => {
  const lang = tokens[i].info.trim().split(/\s+/)[0]
  const output = originalFence(tokens, i, opts, env, renderer)
  if (lang === 'math') return output
  return `<div class="codeframe"><div class="codebar"><span>${escape(lang || 'text')}</span><button class="copy" type="button">复制</button></div>${output}</div>`
}

// Keep valid CommonMark links intact. Tolerate literal spaces in local Typora paths.
const validateLink = md.validateLink
md.validateLink = (url) => /^file:\/\/\/[^/]/i.test(url) || validateLink(url)
md.helpers = { ...md.helpers }
const parseDest = md.helpers.parseLinkDestination
md.helpers.parseLinkDestination = (input, start, max) => {
  const result = parseDest(input, start, max)
  // CommonMark treats a backslash before "_" and other punctuation as
  // an escape. Recover the original drive path before normalizing separators.
  if (result.ok) {
    const raw = input[start] === '<'
      ? input.slice(start + 1, result.pos - 1)
      : input.slice(start, result.pos)
    if (/^(?:[a-z]:|\.{1,2})\\/i.test(raw)) result.str = raw.replace(/\\/g, '/')
  }
  if (input[start] === '<' || !result.ok || input[result.pos] !== ' ' || input[start - 1] !== '(')
    return result
  const match = input
    .slice(start, Math.min(start + 2048, max))
    .match(
      /^([^<>"\n()]+?\.(?:md|markdown|mdown|mkd|html?|avif|webp|gif|jpe?g|svg|bmp|png|tiff?)(?:[#?][^)\n]*)?)\)/i,
    )
  if (!match) return result
  result.str = match[1]
  result.pos = start + match[1].length
  return result
}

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
function render(raw: string): RenderResult {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const front = /^---[ \t]*\n([\s\S]+?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
  const env = {}
  const tokens = md.parse(front ? text.slice(front[0].length) : text, env)
  const headings: Heading[] = []
  const slugs = new Map<string, number>()
  const tocs: number[] = []
  const chunks: string[] = []
  let chunk = front
    ? `<details class="front"><summary>文档信息</summary><pre>${escape(front[1])}</pre></details>`
    : ''
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i],
      inline = tokens[i + 1]
    if (token.type === 'heading_open' && inline?.children) {
      const title =
        inline.children
          .filter((c) => ['text', 'code_inline', 'math_inline', 'image'].includes(c.type))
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
    if (token.type === 'paragraph_open' && inline?.content.trim().toLowerCase() === '[toc]') tocs.push(i)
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
        if (!after && ['softbreak', 'hardbreak'].includes(children[1]?.type || '')) children.splice(1, 1)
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
  return { headings, chunks }
}
self.onmessage = (event: MessageEvent<{ text: string }>) => {
  try {
    self.postMessage(render(event.data.text))
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
