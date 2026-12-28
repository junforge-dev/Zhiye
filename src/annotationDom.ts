import { createMarkKey, type Annotation, type Excerpt } from './annotationCore'
import { localSelection, restoreLocal, selectionWithMath } from './annotationRange'

// The snapshot just identifies the active render and detects edits made in
// another program. The Markdown source is never part of a stored mark.
type ReadingSnapshot = { source: string }
export const snapshots = new WeakMap<HTMLElement, ReadingSnapshot>()

export function formulaSelection(article: HTMLElement, range: Range) {
  const snapshot = snapshots.get(article)
  if (snapshot && article.contains(range.commonAncestorContainer) && article.querySelector('.inline-formula'))
    return selectionWithMath(article, snapshot, range)
}

export interface Placement {
  item: Annotation
  parts: Range[]
  fromPath?: string
}
export interface SelectionTarget extends Excerpt {
  range: Range
  block: HTMLElement
  location: string
  snapshot: ReadingSnapshot
}

function sectionAt(article: HTMLElement, block: Element) {
  const headings = article.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]')
  let low = 0,
    high = headings.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (headings[mid].compareDocumentPosition(block) & Node.DOCUMENT_POSITION_PRECEDING) high = mid
    else low = mid + 1
  }
  return headings[low - 1]?.textContent || ''
}

export function selectTarget(article: HTMLElement, selection: Range): SelectionTarget {
  const snapshot = snapshots.get(article)
  const selected =
    snapshot && article.contains(selection.commonAncestorContainer)
      ? localSelection(article, snapshot, selection)
      : undefined
  if (!snapshot || !selected) throw new Error('请选取笔记中的可见文字。')
  return {
    ...selected,
    snapshot,
    section: sectionAt(article, selected.block)
      .slice(0, 180)
      .replace(/[\uD800-\uDBFF]$/, ''),
  }
}

export function newAnnotation(target: SelectionTarget): Annotation {
  const { quote, prefix, suffix, section, location } = target
  return {
    id: createMarkKey(),
    original: quote,
    quote,
    prefix,
    suffix,
    section,
    style: 'highlight',
    note: '',
    revision: '',
    manual: true,
    location,
  }
}

export function missingPlacements(records: { path: string; item: string }[]): Placement[] {
  if (!Array.isArray(records)) return []
  return records.map(({ path, item }) => ({
    item: JSON.parse(item) as Annotation,
    fromPath: path,
    parts: [],
  }))
}

// All styles share one non-mutating range overlay.
export function paint(article: HTMLElement, items: Annotation[]): Placement[] {
  const snapshot = snapshots.get(article)!
  const results = items.map((item) => ({ item, parts: restoreLocal(article, snapshot, item) }))
  return results.sort((a, b) => {
    const x = a.parts[0],
      y = b.parts[0]
    if (!x || !y) return Number(!x) - Number(!y)
    return (
      x.compareBoundaryPoints(Range.START_TO_START, y) ||
      y.compareBoundaryPoints(Range.END_TO_END, x)
    )
  })
}

export function ownerOf(range: Range) {
  return range.startContainer.parentElement!
}
