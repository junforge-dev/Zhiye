import { localLink, resource } from './model'
import { sameDemos, sameDemoTarget, type DemoBlock } from './demoBlock'

export interface DemoSlot extends DemoBlock {
  host: HTMLDivElement
}

export function createDemoSlot(block: DemoBlock, id: string, path: string, root: string): DemoSlot {
  const host = document.createElement('div')
  host.className = 'demo-slot'
  host.dataset.demoTitle = block.title
  if (!block.attachment) return { ...block, host }
  // Resolve against the Markdown file, never against the reader's file: URL.
  let attachment = ''
  try {
    attachment = localLink(id, path, block.attachment, root).path
  } catch {
    /* show the local-file error in this card only */
  }
  return { ...block, host, attachment }
}

// Only the very next block may be a fallback for non-interactive readers.
// Never suppress prose, linked images, unrelated links, or a later reference.
export function omitDemoFallback(
  section: DocumentFragment,
  frame: string,
  id: string,
  path: string,
) {
  const first = section.firstElementChild
  if (!first?.matches('p,blockquote')) return
  let el = first
  while (el.matches('p,blockquote,em,strong')) {
    if (
      el.childElementCount !== 1 ||
      Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
    )
      return
    el = el.firstElementChild!
  }
  if (!el.matches('a[href]') || !el.textContent?.trim() || el.querySelector('img,svg,br,input'))
    return
  if (!sameDemoTarget(resource(id, path), frame, el.getAttribute('href')!)) return
  first.remove()
  // A descriptive fallback can label a frame with no title, without
  // opening or executing the attachment before the reader presses Run.
  return /^(?:独立窗口打开|在(?:新|独立)窗口中?打开|放大查看)\s*[:：]\s*(.{1,180})$/
    .exec(el.textContent.trim())?.[1]
    .trim()
}

// Keep live frames attached while replacing the prose *between* demos. Moving
// an iframe to a fragment would reload it and erase the user's input. If the
// demo set changed, discard the old frames and their temporary approvals.
export function retainDemos(
  article: HTMLElement,
  staged: DocumentFragment,
  old: DemoSlot[],
  next: DemoSlot[],
) {
  if (
    !old.length ||
    !sameDemos(old, next) ||
    old.some((x) => x.host.parentNode !== article) ||
    next.some((x) => x.host.parentNode !== staged)
  )
    return false
  let after: Node | null = article.firstChild
  for (let i = 0; i <= old.length; i++) {
    const stop = old[i]?.host ?? null
    const placeholder = next[i]?.host ?? null
    const fragment = document.createDocumentFragment()
    while (staged.firstChild && staged.firstChild !== placeholder)
      fragment.append(staged.firstChild)
    placeholder?.remove()
    while (after && after !== stop) {
      const sibling: Node | null = after.nextSibling
      article.removeChild(after)
      after = sibling
    }
    article.insertBefore(fragment, stop)
    after = stop?.nextSibling ?? null
  }
  return true
}
