import { memo, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { inkRows, inkPath } from './inkGeometry'
import { selectionParts } from './annotationRange'
import { ownerOf, snapshots, type Placement } from './annotationDom'

// An occluded WebKit view can delay ResizeObserver. Apply explicit reading
// layout changes synchronously too, including a pinned outline and font changes.
export function watchInkLayout(article: HTMLElement, draw: () => void) {
  const observer = new ResizeObserver(draw)
  observer.observe(article)
  observer.observe(article.parentElement!)
  article.addEventListener('load', draw, true)
  article.addEventListener('toggle', draw, true)
  window.addEventListener('resize', draw)
  document.addEventListener('paper-layout', draw)
  document.addEventListener('visibilitychange', draw)
  document.fonts.addEventListener('loadingdone', draw)
  draw()
  return () => {
    observer.disconnect()
    article.removeEventListener('load', draw, true)
    article.removeEventListener('toggle', draw, true)
    window.removeEventListener('resize', draw)
    document.removeEventListener('paper-layout', draw)
    document.removeEventListener('visibilitychange', draw)
    document.fonts.removeEventListener('loadingdone', draw)
  }
}

// Retain the native range registry for print and high-contrast fallback.
// On screen all four tools use the same non-interactive line geometry.
const fills = ['highlight', 'comment'] as const
function highlight(ranges: Range[], name: string) {
  if (!ranges.length) return
  const ink = new Highlight()
  for (const range of ranges) ink.add(range)
  ink.priority = -1
  CSS.highlights.set(name, ink)
}

export const SelectionLayer = memo(function SelectionLayer({
  article,
  preview,
}: {
  article: HTMLElement
  preview?: Range
}) {
  const path = useRef<SVGPathElement>(null)
  const sheet = article.parentElement!
  useLayoutEffect(() => {
    const node = path.current!
    const pane = article.closest('.scroller')
    let drawnAt: number | undefined
    function draw() {
      const selection = getSelection()
      const current =
        selection && selection.rangeCount && !selection.isCollapsed
          ? selection.getRangeAt(0)
          : undefined
      const live =
        current && article.contains(current.commonAncestorContainer) ? current : undefined
      const range = live ?? preview
      drawnAt = range ? pane?.scrollTop : undefined
      const snapshot = snapshots.get(article)
      let d = ''
      if (
        snapshot &&
        range &&
        !range.collapsed &&
        article.contains(range.commonAncestorContainer)
      ) {
        const parts = selectionParts(article, snapshot, range)
        const rect = sheet.getBoundingClientRect()
        d = inkPath(inkRows(parts, rect), rect, 'selection')
      }
      if (node.getAttribute('d') !== d) node.setAttribute('d', d)
      // WebKit can paint its *previous* selection for a frame after focus
      // moves to the comment field or the mark is saved. Keep that paint
      // transparent at rest too. Unmeasured selections use the system paint.
      article.toggleAttribute('data-ink-overlay', !current || !!(live && d))
    }
    const stop = watchInkLayout(article, draw)
    const scroll = () => {
      if (drawnAt !== undefined && pane && Math.abs(pane.scrollTop - drawnAt) > innerHeight / 2)
        draw()
    }
    // WebKit coalesces selectionchange itself. Do not wait for an animation
    // frame here: it can be suspended in a background or occluded window.
    document.addEventListener('selectionchange', draw)
    article.addEventListener('scroll', draw, true)
    pane?.addEventListener('scroll', scroll, { passive: true })
    return () => {
      stop()
      pane?.removeEventListener('scroll', scroll)
      document.removeEventListener('selectionchange', draw)
      article.removeEventListener('scroll', draw, true)
      article.removeAttribute('data-ink-overlay')
    }
  }, [article, sheet, preview])
  return createPortal(
    <svg className="ink-selection" aria-hidden="true">
      <path ref={path} />
    </svg>,
    sheet,
  )
})

export const AnnotationLayer = memo(function AnnotationLayer({
  article,
  entries,
  active,
}: {
  article: HTMLElement
  entries: Placement[]
  active?: string
}) {
  const root = useRef<SVGSVGElement>(null)
  const sheet = article.parentElement!
  useLayoutEffect(() => {
    const svg = root.current
    if (!svg) return
    const custom = !!CSS.highlights && typeof Highlight !== 'undefined'
    if (custom) {
      for (const style of fills) {
        const ranges = entries.flatMap((e) => (e.item.style === style ? e.parts : []))
        highlight(ranges, 'ink-' + style)
      }
    }
    function draw() {
      if (!article.isConnected) return
      const rect = sheet.getBoundingClientRect()
      const bounds = new Map<Element, DOMRect>()
      const paths = entries.map((e) => inkPath(inkRows(e.parts, rect, bounds), rect, e.item.style))
      for (let i = 0; i < paths.length; i++) {
        const node = svg!.children[i]
        if (node.getAttribute('d') !== paths[i]) node.setAttribute('d', paths[i])
      }
    }
    const stop = watchInkLayout(article, draw)
    article.addEventListener('scroll', draw, true)
    return () => {
      stop()
      article.removeEventListener('scroll', draw, true)
      if (custom) for (const style of fills) CSS.highlights.delete('ink-' + style)
    }
  }, [article, entries, sheet])
  return createPortal(
    <svg ref={root} className="ink-layer" aria-hidden="true">
      {entries.map(({ item, parts }) => (
        <path
          key={item.id}
          data-ink={parts.length ? item.id : undefined}
          data-active={active === item.id || undefined}
          data-ink-style={parts.length ? item.style : undefined}
        />
      ))}
    </svg>,
    sheet,
  )
})

// Native selection and normal link navigation keep precedence over editing.
// Check only ranges in the clicked text block, then use their real line boxes.
export function markAt(entries: Placement[], event: MouseEvent) {
  const node = event.target as Element
  let result: { entry: Placement; range: Range } | undefined
  for (const entry of entries) {
    if (result && result.entry.item.quote.length <= entry.item.quote.length) continue
    const range = entry.parts.find((part) => {
      const parent = part.commonAncestorContainer
      if (!node.contains(parent) && !parent.contains(node) && !ownerOf(part).contains(node))
        return false
      return Array.from(part.getClientRects()).some(
        (r) =>
          r.width &&
          event.clientX >= r.left &&
          event.clientX <= r.right &&
          event.clientY >= r.top - 1 &&
          event.clientY <= r.bottom + 3,
      )
    })
    if (range) result = { entry, range }
  }
  return result
}
