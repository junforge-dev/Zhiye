import { inlineMath } from './inlineMath'

// A typeset fraction has a hidden MathML tree and a visual tree whose
// denominator can precede the numerator. Index the original spelling once.
// Treat arbitrary aria-labels in user-authored HTML as untrusted.
const spellings = new WeakMap<Element, string>()
export function formulaText(element: Element | null) {
  if (!element?.classList.contains('inline-formula')) return
  const cached = spellings.get(element)
  if (cached) return cached
  const source = element.getAttribute('aria-label')
  if (
    !source ||
    !inlineMath(source) ||
    element.childNodes.length !== 1 ||
    !element.querySelector(':scope > .katex > .katex-html > :is(.katex-base,.base)')
  )
    return
  spellings.set(element, source)
  return source
}
