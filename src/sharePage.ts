import { shareVector } from './shareVector.mjs'
import { diagramSource } from './diagramSyntax'
import Renderer from './render.worker?worker&inline'
import { decode, isHTML, localLink, native, normalized, type RenderResult } from './model'
import { localImageSource } from './localLinks'

export type Source = { id: string; path: string; root: string }
export type Snapshot = {
  rich?: () => Promise<string>
  demos: number
  ticket: string
  html: string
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
  const demos = new Map<Text, { title: string; body: string; attachment?: string }>()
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
  // plain text, fixed tags, generated image URLs and numbered in-page links.
  const hidden = hiddenElements(input.content)
  const out = input.content.ownerDocument.createElement('div')
  const paths = new Map<string, number>()
  const references = new Map<HTMLImageElement, number>()
  // Preserve Markdown footnotes and links to visible headings only. Translate
  // fragments after filtering: neither raw IDs, private targets nor path-like
  // strings supplied by a note are ever serialized into the snapshot.
  const targets = new Map<string, HTMLElement>()
  const fragments = new Map<HTMLAnchorElement, string>()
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
        } catch {
          removed = true
        }
      } else {
        const anchor = input.content.ownerDocument.createTextNode('')
        parent.append(anchor)
        // Do not use a local filename as a public caption.
        const title =
          c.attachment && /\.html?$/i.test(c.title) ? '' : text(c.title).trim().slice(0, 100)
        demos.set(anchor, { title, body: cleanSource(c.source), attachment: c.attachment })
      }
      return
    }
    if (el.matches('.katex-error,.katex-block,.katex-display,.katex')) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      if (tex) {
        parent.append(literal(el.matches('.katex') ? 'math' : 'math-block', cleanSource(tex)))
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
    const fragment = tag === 'a' && !raw ? el.getAttribute('href')?.trim() || '' : ''
    const local = fragment.startsWith('#') && fragment.length > 1 && fragment.length <= 2048
    const dest = safe.has(tag) || local ? input.content.ownerDocument.createElement(tag) : parent
    if (dest !== parent) {
      if (local) fragments.set(dest as HTMLAnchorElement, normalized(decode(fragment.slice(1))))
      if (!raw && el.id && (/^h[1-6]$/.test(tag) || tag === 'li')) {
        const key = normalized(el.id)
        if (!targets.has(key)) targets.set(key, dest)
      }
      if (tag === 'ol') {
        const start = el.getAttribute('start')?.trim()
        if (start && /^-?\d{1,9}$/.test(start)) dest.setAttribute('start', start)
      }
      if (tag === 'details' && el.hasAttribute('open')) dest.setAttribute('open', '')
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
  if (fragments.size) {
    for (const heading of out.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
      const key = normalized((heading.textContent || '').trim())
      if (key && !targets.has(key)) targets.set(key, heading)
    }
    let index = 0
    for (const [link, key] of fragments) {
      const target = targets.get(key)
      if (target && !target.dataset.zyTarget && index < 999999) {
        if (target.textContent?.trim()) target.dataset.zyTarget = String(++index)
        else targets.delete(key)
      }
      const number = target?.dataset.zyTarget
      if (!number) {
        link.replaceWith(...link.childNodes)
        continue
      }
      link.setAttribute('href', '#zy-note-' + number)
    }
  }
  // Reject paths split across inline tags instead of sending even part of one.
  const plain = out.textContent || ''
  if (
    /(?:file|paperres|paperdemo):\/\/|\/(?:Users|Volumes|home|private|var|tmp|Applications|Library|System)\//i.test(
      plain,
    )
  )
    throw new Error('正文中仍含本地路径，请检查后再分享。')
  // Metadata and the editable share title are plain text. Keep the actual
  // formula only in the body so the web reader can render the original heading.
  const heading = out.querySelector('h1,h2')?.cloneNode(true) as Element | undefined
  heading?.querySelectorAll('.zy-math,.zy-math-block').forEach((math) => {
    math.textContent = '〔公式〕'
  })
  const title =
    heading?.textContent?.trim().slice(0, 100).replace(/[\uD800-\uDBFF]$/, '').trimEnd() ||
    '未命名笔记'
  const images = [...paths.keys()]
  if (images.length > 120) throw new Error('单篇最多处理 120 张图片，请精简后重试。')
  const vectors: Record<string, string> = {}
  let vectorBytes = 0
  for (const [index, image] of images.entries()) {
    if (!/\.svg$/i.test(image)) continue
    try {
      const original = await native<string>('share', {
        id,
        path,
        op: 'vector',
        image,
      })
      vectors[index] = shareVector(original)
    } catch {
      continue
    }
    vectorBytes += new TextEncoder().encode(vectors[index]).length
    if (vectorBytes > 24 * 1024 * 1024) throw new Error('图片合计过大，请精简后再分享。')
  }
  const { ticket, items } = await native<{
    ticket: string
    items: (string | null)[]
  }>('share', { id, path, op: 'images', images, vectors })
  try {
    for (const [img, i] of references) {
      const item = items[i]
      if (item) img.setAttribute('src', 'assets/' + item)
      else {
        missing++
        img.remove()
      }
    }
    const html = plain.trim() || out.querySelector('img') ? out.innerHTML : ''
    let rich: Snapshot['rich']
    if (raw && source.trim()) {
      const html = literal('html', cleanSource(source)).outerHTML
      rich = async () => html
    } else if (demos.size) {
      // Resolve only parser-recognized iframe attachments, only after the user
      // presses the publish button. Never follow links in their contents.
      rich = async () => {
        const mounted: [HTMLElement, Text][] = []
        let total = 0
        try {
          for (const [anchor, demo] of demos) {
            let { title, body } = demo
            if (demo.attachment) {
              const position = mounted.length + 1
              try {
                const attachment = localLink(id, path, demo.attachment, root).path
                const content = await native<string>('readEmbedded', { id, path, attachment })
                if (!content.trim()) throw new Error()
                body = cleanSource(content)
              } catch {
                throw new Error(
                  '第 ' + position + ' 个演示的 HTML 附件无法读取，请检查笔记库中的文件。',
                )
              }
              if (!title) {
                const caption = /<title(?:\s[^>]*)?>([^<]{1,200})<\/title>/i.exec(body)?.[1]
                if (caption) {
                  const decoder = document.createElement('textarea')
                  decoder.innerHTML = caption
                  title = scrub(decoder.value).trim().slice(0, 100)
                }
              }
            }
            total += new TextEncoder().encode(body).length
            if (total > 4194304) throw new Error('交互内容超过 4 MB，请精简后再分享。')
            const slot = literal('demo', body)
            slot.dataset.title = title || '交互演示 ' + (mounted.length + 1)
            anchor.replaceWith(slot)
            mounted.push([slot, anchor])
          }
          return out.innerHTML
        } finally {
          for (const [slot, anchor] of mounted) slot.replaceWith(anchor)
        }
      }
    }
    if (!html && !rich) throw new Error('没有可分享的静态正文或图片。')
    return {
      ticket,
      html,
      rich,
      demos: demos.size,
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
