import type { InkStyle } from './annotationCore'

export type InkBox = { left: number; top: number; right: number; bottom: number }
type Bounds = Map<Element, DOMRect>

// Use glyph boxes, never the selection background calculated by WebKit.
// Inline formulae, CJK, emphasis and code all have different font metrics.
export function appendFragment(rows: InkBox[], part: InkBox, sameBlock: boolean) {
  const previous = rows.at(-1)
  if (previous && sameBlock) {
    const height = Math.min(previous.bottom - previous.top, part.bottom - part.top)
    const overlap = Math.min(previous.bottom, part.bottom) - Math.max(previous.top, part.top)
    const gap = Math.max(part.left - previous.right, previous.left - part.right)
    if (overlap > height * 0.45 && gap <= height * 0.68) {
      previous.left = Math.min(previous.left, part.left)
      previous.right = Math.max(previous.right, part.right)
      previous.top = Math.min(previous.top, part.top)
      previous.bottom = Math.max(previous.bottom, part.bottom)
      return
    }
  }
  rows.push(part)
}

export function inkRows(parts: Range[], sheet: DOMRect, bounds: Bounds = new Map()) {
  const rows: InkBox[] = []
  const rectFor = (element: Element) => {
    let rect = bounds.get(element)
    if (!rect) {
      rect = element.getBoundingClientRect()
      if (element.matches('.katex-html > :is(.katex-base,.base)')) {
        // The extra scroll padding protects overhanging glyphs, but must
        // not join the highlight to the line above or below.
        const style = getComputedStyle(element)
        const x = parseFloat(style.paddingLeft), y = parseFloat(style.paddingTop)
        if (x || y) rect = new DOMRect(rect.left + x, rect.top + y, rect.width - x * 2, rect.height - y * 2)
      }
      bounds.set(element, rect)
    }
    return rect
  }
  let previous: Element | null | undefined
  for (const part of parts) {
    const parent = part.startContainer instanceof Element ? part.startContainer : part.startContainer.parentElement
    if (!parent) continue
    const block = parent.closest(
      'p,li,td,th,pre,h1,h2,h3,h4,h5,h6,summary,figcaption,dt,dd,blockquote',
    )
    const overflow = parent.closest('table,pre,.katex-display')
    const clip = overflow ? rectFor(overflow) : sheet
    // KaTeX positions the numerator and denominator independently. Their
    // common base is a single inline box, even across several text runs.
    const base = parent.closest('.katex-html > :is(.katex-base,.base)')
    const formula = base && rectFor(base)
    for (const rect of formula && parent === base ? [formula] : part.getClientRects()) {
      const left = Math.max(sheet.left, clip.left, rect.left, formula?.left ?? -Infinity)
      const right = Math.min(sheet.right, clip.right, rect.right, formula?.right ?? Infinity)
      if (right - left < 0.1 || rect.height <= 0) continue
      const top = Math.min(rect.top, formula?.top ?? rect.top)
      const bottom = Math.max(rect.bottom, formula?.bottom ?? rect.bottom)
      appendFragment(rows, { left, top, right, bottom }, block === previous)
      previous = block
    }
  }
  return rows
}

const px = (n: number) => +n.toFixed(1)

function nextLine(a: InkBox, b: InkBox) {
  return b.top - a.bottom > -0.35 * Math.min(a.bottom - a.top, b.bottom - b.top)
}

export function inkPath(
  rows: InkBox[],
  sheet: Pick<DOMRect, 'left' | 'top'>,
  style: InkStyle | 'selection',
) {
  const paths: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const { left, right, top, bottom } = rows[i]
    const x = px(left - sheet.left)
    const width = px(right - left)
    const y = px(bottom - sheet.top)
    if (style === 'underline') paths.push(`M${x} ${y}h${width}`)
    else if (style === 'wave') {
      const cycles = Math.ceil(width / 7)
      const half = +(width / cycles / 2).toFixed(3)
      const middle = +(half / 2).toFixed(3)
      paths.push(`M${x} ${y}` + `q${middle} -2 ${half} 0t${half} 0`.repeat(cycles))
    } else {
      // A compact line height can put adjacent glyph boxes in contact.
      // Reserve a clear valley between rows, including on a 1x display.
      const prev = rows[i - 1],
        next = rows[i + 1]
      const a =
        prev && nextLine(prev, rows[i])
          ? Math.max(top - 0.7, (prev.bottom + top) / 2 + 1.5)
          : top - 0.7
      const b =
        next && nextLine(rows[i], next)
          ? Math.min(bottom + 0.7, (bottom + next.top) / 2 - 1.5)
          : bottom + 0.7
      const h = px(b - a)
      if (h <= 0) continue
      const r = Math.floor(Math.min(3.5, h * 0.15, width / 2) * 10) / 10
      const dx = px(width - 2 * r),
        dy = px(h - 2 * r)
      paths.push(
        `M${px(x + r)} ${px(a - sheet.top)}h${dx}q${r} 0 ${r} ${r}v${dy}q0 ${r} -${r} ${r}h${-dx}q-${r} 0 -${r} -${r}v${-dy}q0 -${r} ${r} -${r}Z`,
      )
    }
  }
  return paths.join('')
}
