import { excerpt, passageKey, rangeLocation, rangeMatch, type Annotation } from './annotationCore'

// Offsets refer to readable text. Markup, toolbar buttons and iframe contents
// never participate. Editing or zooming the page cannot move a pixel anchor.
const skip =
  'button,input,select,textarea,svg,script,style,math,[hidden],.codebar,.toc,.demo-slot,.diagram,.katex-mathml,[data-image-error],.footnote-ref,.footnote-backref'
const blocks = 'p,li,h1,h2,h3,h4,h5,h6,td,th,pre,summary,figcaption,dt,dd,div,blockquote,article'
type Run = { node: Text; at: number; block: HTMLElement }
type Flow = { runs: Run[]; text: string; key: string; inline: () => string }
const indexed = new WeakMap<HTMLElement, { identity: object; flow: Flow }>()

function readFlow(article: HTMLElement, identity: object): Flow {
  const cached = indexed.get(article)
  if (cached?.identity === identity) return cached.flow
  const runs: Run[] = []
  const pieces: string[] = []
  let position = 0
  let space = false
  const walker = document.createTreeWalker(
    article,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node instanceof Text) return NodeFilter.FILTER_ACCEPT
        const el = node as Element
        if (el.matches(skip)) return NodeFilter.FILTER_REJECT
        return el.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
      },
    },
  )
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      space = true
      continue
    }
    const parent = node.parentElement!
    if (
      !node.length ||
      (!node.data.trim() &&
        parent.matches('article,table,tr,thead,tbody,tfoot,ul,ol,blockquote,div,details'))
    )
      continue
    const block = parent.closest<HTMLElement>(blocks) || article
    const last = runs.at(-1)?.block
    // Markdown emits <br> followed by a real newline. Count that wrap
    // only once, retaining the text node's own offsets for DOM ranges.
    if (last && (last !== block || (space && !node.data.startsWith('\n')))) {
      const column = last !== block && last.matches('th,td') && last.parentNode === block.parentNode
      pieces.push(column ? '\t' : '\n')
      position++
    }
    space = false
    runs.push({ at: position, node, block })
    pieces.push(node.data)
    position += node.length
  }
  const text = pieces.join('')
  let singleLine: string | undefined
  const flow = {
    text,
    runs,
    key: passageKey(text),
    inline: () => (singleLine ??= text.replace(/\n/g, ' ')),
  }
  indexed.set(article, { identity, flow })
  return flow
}

function lowerBound(runs: Run[], before: (run: Run) => boolean) {
  let low = 0,
    high = runs.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (before(runs[mid])) low = mid + 1
    else high = mid
  }
  return low
}

// A Range per text run prevents painting images, table gutters or the
// generated controls between two pieces of selected prose.
function slices(
  flow: Flow,
  start: number,
  end: number,
  viewport?: { top: number; bottom: number },
) {
  const parts: Range[] = []
  let lastBlock: HTMLElement | undefined
  let visible = true
  for (
    let i = lowerBound(flow.runs, (r) => r.at + r.node.length <= start);
    i < flow.runs.length;
    i++
  ) {
    const { node, at, block } = flow.runs[i]
    if (at >= end) break
    if (viewport && block !== lastBlock) {
      lastBlock = block
      const rect = block.getBoundingClientRect()
      visible = rect.bottom >= viewport.top && rect.top <= viewport.bottom
    }
    if (!visible) continue
    const part = new Range()
    part.setStart(node, Math.max(start - at, 0))
    part.setEnd(node, Math.min(end - at, node.length))
    parts.push(part)
  }
  return parts
}

function offsets({ runs }: Flow, selection: Range) {
  const first = lowerBound(runs, (r) => selection.comparePoint(r.node, r.node.length) === -1)
  const stop = lowerBound(runs, (r) => selection.comparePoint(r.node, 0) !== 1)
  if (first >= stop) return
  const a = runs[first],
    b = runs[stop - 1]
  const start = a.at + (a.node === selection.startContainer ? selection.startOffset : 0)
  const end = b.at + (b.node === selection.endContainer ? selection.endOffset : b.node.length)
  if (end > start) return { start, end, count: stop - first }
}

// Measure only selected text. A DOM range spanning whole elements also
// returns their block boxes, which can fill entire paragraphs and gutters.
export function selectionParts(article: HTMLElement, identity: object, selection: Range) {
  if (
    selection.startContainer === selection.endContainer &&
    selection.startContainer instanceof Text
  )
    return selection.startContainer.parentElement?.closest(skip) ? [] : [selection]
  const flow = readFlow(article, identity)
  const span = offsets(flow, selection)
  if (!span) return []
  // Only the transient paint can be limited to the visible area. Keep
  // another screen either side for smooth scrolling through long selections.
  const viewport = span.count > 256 ? { top: -innerHeight, bottom: 2 * innerHeight } : undefined
  return slices(flow, span.start, span.end, viewport)
}

export function localSelection(article: HTMLElement, identity: object, selection: Range) {
  const flow = readFlow(article, identity)
  const { runs, text } = flow
  const span = offsets(flow, selection)
  if (!span) return
  let { start, end } = span
  const raw = text.slice(start, end)
  const quote = raw.trim()
  if (!quote) return
  start += raw.indexOf(quote)
  end = start + quote.length
  // Keep only the endpoints in the toolbar, independent of the preview.
  const head = runs[lowerBound(runs, (r) => r.at + r.node.length <= start)]
  const tail = runs[lowerBound(runs, (r) => r.at < end) - 1]
  if (!head || !tail) return
  const range = new Range()
  range.setStart(head.node, start - head.at)
  range.setEnd(tail.node, end - tail.at)
  return {
    ...excerpt(text, start, end, ''),
    block: head.block,
    range,
    location: rangeLocation(text, flow.key, quote, start, flow.inline),
  }
}

export function restoreLocal(article: HTMLElement, identity: object, item: Annotation) {
  const flow = readFlow(article, identity)
  const position = rangeMatch(flow.text, flow.key, item, flow.inline)
  if (!position) return []
  const { start, end } = position
  return slices(flow, start, end)
}
