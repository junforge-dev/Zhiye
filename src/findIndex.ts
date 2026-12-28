import { textMatches, type MatchOptions } from './textMatches'
import { formulaText } from './formulaText'

const breaks = new Set(
  'address article aside blockquote br caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr img li main nav ol p pre section summary table tbody td tfoot th thead tr ul'.split(
    ' ',
  ),
)
const skip =
  'button,input,select,textarea,iframe,script,style,template,[hidden],[inert],[data-image-error],[data-skip-find],.katex-mathml,.diagram,.zy-mermaid,.codebar,.demo-actions,.demo-stage,.demo-consent'
const separator = '\0'

// Index the rendered text once while Find is open. Keep a single searchable
// string, but never let a hit bridge two cells, a line break or a skipped UI.
// Both edges of a block matter, e.g. <div>first<p>second</p>third</div>.
export function makeIndex(article: HTMLElement) {
  const nodes: (Text | Element)[] = [],
    starts: number[] = [],
    parts: string[] = []
  let length = 0
  let boundary = false
  function append(node: Text | Element, text: string) {
    if (!text.length) return
    if (boundary && length) {
      parts.push(separator)
      length++
    }
    boundary = false
    nodes.push(node)
    starts.push(length)
    parts.push(text)
    length += text.length
  }
  function visit(parent: Node) {
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 3) {
        append(node as Text, (node as Text).data)
      } else if (node.nodeType === 1) {
        const element = node as Element
        if (element.matches(skip)) {
          boundary = true
          continue
        }
        const literal = formulaText(element)
        if (literal) {
          append(element, literal)
          continue
        }
        const block = breaks.has(element.localName)
        if (block) boundary = true
        if (element.firstChild) visit(element)
        if (block) boundary = true
      }
    }
  }
  visit(article)
  const plain = parts.join('')
  const point = (index: number) => {
    let lo = 0,
      hi = starts.length
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (starts[mid] <= index) lo = mid
      else hi = mid
    }
    return { node: nodes[lo], offset: index - starts[lo] }
  }
  return (needle: string, options?: MatchOptions) => {
    const matches = textMatches(plain, needle.includes(separator) ? '' : needle, options)
    return {
      count: matches.count,
      range: (i: number) => {
        const { start, end } = matches.at(i)
        const a = point(start),
          b = point(end)
        const r = article.ownerDocument.createRange()
        if (a.node.nodeType === 3) r.setStart(a.node, a.offset)
        else r.setStartBefore(a.node)
        if (b.node.nodeType === 3) r.setEnd(b.node, b.offset + 1)
        else r.setEndAfter(b.node)
        return r
      },
    }
  }
}
