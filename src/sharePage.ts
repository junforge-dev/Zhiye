import { diagramSource } from './diagramSyntax'
import Renderer from './render.worker?worker&inline'
import { isHTML, localLink, native, type RenderResult } from './model'
import { localImageSource } from './localLinks'

export type Source = { id: string; path: string; root: string }
export type Snapshot = {
  rich?: { html: string; preview: string }
  demos: number
  formulas: number
  charts: number
  ticket: string
  html: string
  preview: string
  title: string
  count: number
  missing: number
  removed: boolean
  redacted: boolean
}

// The live article may contain annotations and controls. Parse a disk snapshot in a
// separate worker so sharing can neither read those nodes nor cancel an active render.
function render(text: string) {
  return new Promise<RenderResult>((resolve, reject) => {
    const worker = new Renderer()
    const fail = () => {
      worker.terminate()
      reject(new Error('这篇笔记无法转换为网页。'))
    }
    worker.onerror = fail
    worker.onmessage = ({ data }) => {
      if (data.error) return fail()
      worker.terminate()
      resolve(data)
    }
    worker.postMessage({ text, demos: true })
  })
}

const safe = new Set(
  'p div span section article h1 h2 h3 h4 h5 h6 em b strong mark small s del ins u i sub sup kbd samp pre code ul ol li dl dt dd blockquote q hr br table caption colgroup col th td thead tfoot tr tbody figure figcaption details summary time abbr ruby rt rp wbr'.split(
    ' ',
  ),
)
const drop = new Set(
  'head title meta link base script style noscript iframe frame object embed form textarea select option button template audio video source canvas svg math dialog nav'.split(
    ' ',
  ),
)
const privatePath =
  /(?:\b(?:file|paperres|paperdemo):(?:\/|%2f)+|(?:\b[a-z]:[\\/]|\\\\|~\/|\/(?:Users|Volumes|home|private|var|tmp|Applications|Library|System|opt|etc)\/|(?:^|[\s("'（])\.{1,2}[\\/]))[^\n，。；<>]*/gim
export function scrub(value: string) {
  return value.replace(privatePath, '〔路径已隐藏〕')
}

// Parse inline CSS off-document. Do not load external styles, fonts or resources.
// Be conservative if a selector hides content in any media configuration.
function hiddenElements(input: DocumentFragment) {
  const hidden = new Set<Element>()
  function collect(rules: CSSRuleList) {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        const style = rule.style
        if (
          style.display === 'none' ||
          ['hidden', 'collapse'].includes(style.visibility) ||
          style.opacity === '0' ||
          style.contentVisibility === 'hidden'
        ) {
          try {
            for (const el of input.querySelectorAll(rule.selectorText)) hidden.add(el)
          } catch {
            /* Unsupported pseudo-elements have no static representation. */
          }
        }
      } else if ('cssRules' in rule) collect((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const el of input.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(el.textContent || '')
    collect(sheet.cssRules)
  }
  return hidden
}

export async function snapshot({ id, path, root }: Source): Promise<Snapshot> {
  const source = await native<string>('read', { id, path })
  if (source.length > 8_388_608) throw new Error('笔记过大，请先精简内容。')
  const raw = isHTML(path)
  const parsed = raw ? { chunks: [source], imageRoot: '' } : await render(source)
  let removed = false,
    redacted = false
  const input = document.createElement('template')
  // Only parser-generated slots can carry executable source. User-authored
  // classes and data attributes never pass through the static tag allowlist.
  const slot = 'data-block-' + crypto.randomUUID()
  input.innerHTML = parsed.chunks
    .map((c, i) => (typeof c === 'string' ? c : `<span ${slot}="${i}"></span>`))
    .join('')
  const demos = new Map<Text, { title: string; body: string }>()
  let formulas = 0,
    charts = 0
  function literal(kind: 'math' | 'math-block' | 'mermaid' | 'html' | 'demo', body: string) {
    const name = kind === 'math' ? 'span' : kind === 'math-block' ? 'div' : 'pre'
    const el = input.content.ownerDocument.createElement(name)
    el.className = 'zy-' + kind
    // Treat embedded source as text even if it contains </pre> or HTML tags.
    el.textContent = body
    return el
  }
  function cleanSource(value: string) {
    const cleaned = value.replace(
      /(?:\b(?:file|paperres|paperdemo):(?:\/|%2f)+|\b[a-z]:[\\/]|~\/|\/(?:Users|Volumes|home|private|var|tmp|Applications|Library|System|opt|etc)\/|(?:\.\.\/)+)[^"'\x60<>\r\n)\]，。；]*/gi,
      '[local-path]',
    )
    if (cleaned !== value) redacted = true
    return cleaned
  }
  // Never attach anything from the input to the document. Construct a new tree with
  // plain text, fixed tags and no URL-bearing attributes except generated image URLs.
  const hidden = hiddenElements(input.content)
  const out = input.content.ownerDocument.createElement('div')
  const paths = new Map<string, number>()
  const references = new Map<HTMLImageElement, number>()
  let h1 = false,
    missing = 0
  function text(s: string) {
    const value = scrub(s)
    if (value !== s) redacted = true
    return value
  }
  function visit(node: Node, parent: HTMLElement, depth: number) {
    if (depth > 70) throw new Error('笔记嵌套过深，请简化排版后再分享。')
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(text(node.textContent || ''))
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    let tag = el.localName
    if (
      hidden.has(el) ||
      el.matches(
        '.front,.codebar,[data-private],.private,.metadata,[itemprop="author"],.author,.footnote-backref,.diagram-notice, [hidden],[inert],[aria-hidden="true"],.hidden,.sr-only,.visually-hidden,pre:has(code.language-zhiye-demo)',
      ) ||
      /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s|;|$))/i.test(
        el.getAttribute('style') || '',
      )
    )
      return
    if (drop.has(tag) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      if (['script', 'iframe', 'canvas', 'video', 'svg', 'object', 'embed'].includes(tag))
        removed = true
      return
    }
    if (el.hasAttribute(slot)) {
      const c = parsed.chunks[Number(el.getAttribute(slot))]
      if (!c || typeof c === 'string') return
      if (c.kind === 'diagram') {
        try {
          parent.append(literal('mermaid', cleanSource(diagramSource(c.format, c.source))))
          charts++
        } catch {
          removed = true
        }
      } else if (!c.attachment) {
        const anchor = input.content.ownerDocument.createTextNode('')
        parent.append(anchor)
        const title = text(c.title).trim().slice(0, 100) || '交互演示'
        demos.set(anchor, { title, body: cleanSource(c.source) })
      } else removed = true
      return
    }
    if (el.matches('.katex-error,.katex-block,.katex-display,.katex')) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      if (tex) {
        parent.append(literal(el.matches('.katex') ? 'math' : 'math-block', cleanSource(tex)))
        formulas++
      } else parent.append('〔公式无法显示〕')
      return
    }
    if (
      (raw || !el.matches('.codeframe > pre:has(> code)')) &&
      (el.matches('pre:has(code.language-html),pre:has(code.language-htm)') ||
        (tag === 'pre' && /<(?:!doctype|html|script)\b/i.test(el.textContent || '')))
    ) {
      removed = true
      return
    }
    if (tag === 'input') {
      if (el.getAttribute('type') === 'checkbox')
        parent.append(el.hasAttribute('checked') ? '☑ ' : '☐ ')
      return
    }
    if (
      tag === 'a' &&
      /\.(?:markdown|md|mkd|mdown|htm|html)(?:$|[?#])/i.test(el.getAttribute('href') || '') &&
      !el.querySelector('img')
    ) {
      removed = true
      return
    }
    if (tag === 'img') {
      const src = el
        .getAttribute('src')
        ?.trim()
        .replace(/^file:\/\/\//i, '/')
      if (!src || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) {
        missing++
        return
      }
      try {
        const target = localLink(id, path, localImageSource(src, parsed.imageRoot), root).path
        if (!paths.has(target)) paths.set(target, paths.size)
        const image = input.content.ownerDocument.createElement('img')
        references.set(image, paths.get(target)!)
        parent.append(image)
      } catch {
        missing++
      }
      return
    }
    if (tag === 'h1') {
      if (h1) tag = 'h2'
      h1 = true
    }
    const dest = safe.has(tag) ? input.content.ownerDocument.createElement(tag) : parent
    if (dest !== parent) {
      if (tag === 'td' || tag === 'th')
        for (const a of ['rowspan', 'colspan']) {
          const v = el.getAttribute(a)
          if (v && /^[1-9]\d?$/.test(v)) dest.setAttribute(a, v)
        }
      if (tag === 'code' || tag === 'span') {
        const c = [...el.classList].find((name) =>
          /^(?:hljs-[a-z-]{1,32}|language-[a-z0-9+-]{1,32})$/i.test(name),
        )
        if (c) dest.className = c
      }
      parent.append(dest)
    }
    for (const child of el.childNodes) visit(child, dest, depth + 1)
  }
  for (const child of input.content.childNodes) visit(child, out, 0)
  // Reject paths split across inline tags instead of sending even part of one.
  const plain = out.textContent || ''
  if (
    /(?:file|paperres|paperdemo):\/\/|\/(?:Users|Volumes|home|private|var|tmp|Applications|Library|System)\//i.test(
      plain,
    )
  )
    throw new Error('正文中仍含本地路径，请检查后再分享。')
  const title = out.querySelector('h1,h2')?.textContent?.trim().slice(0, 100) || '未命名笔记'
  const { ticket, items } = await native<{
    ticket: string
    items: ({ name: string; preview: string } | null)[]
  }>('share', { id, path, op: 'images', images: [...paths.keys()] })
  try {
    for (const [img, i] of references) {
      const item = items[i]
      if (item) img.setAttribute('src', 'assets/' + item.name)
      else {
        missing++
        img.remove()
      }
    }
    function variant(sources = new Map<HTMLElement, string>()) {
      for (const [img, i] of references)
        if (items[i]) img.setAttribute('src', 'assets/' + items[i].name)
      for (const [slot, body] of sources) slot.textContent = body
      const html = out.innerHTML
      // Keep executable content out of the preview, even as escaped text.
      for (const slot of sources.keys()) slot.textContent = ''
      for (const [img, i] of references) if (items[i]) img.setAttribute('src', items[i].preview)
      return { html, preview: out.innerHTML }
    }
    const basic = plain.trim() || out.querySelector('img') ? variant() : { html: '', preview: '' }
    let rich: Snapshot['rich']
    if (raw && source.trim()) {
      const html = literal('html', cleanSource(source)).outerHTML
      rich = { html, preview: literal('html', '').outerHTML }
    } else if (demos.size) {
      const sources = new Map<HTMLElement, string>()
      for (const [anchor, { title, body }] of demos) {
        const slot = literal('demo', '')
        slot.dataset.title = title
        anchor.replaceWith(slot)
        sources.set(slot, body)
      }
      rich = variant(sources)
    }
    if (!basic.html && !rich) throw new Error('没有可分享的静态正文或图片。')
    return {
      ticket,
      ...basic,
      rich,
      demos: demos.size,
      charts,
      formulas,
      title,
      count: items.filter(Boolean).length,
      missing,
      removed,
      redacted,
    }
  } catch (e) {
    void native('share', { id, path, op: 'release', ticket }).catch(() => {})
    throw e
  }
}
