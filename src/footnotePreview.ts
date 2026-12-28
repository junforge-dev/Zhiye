// This tooltip lives outside the article so opening it cannot invalidate
// selections, paragraph signatures, search hits, or the current scroll anchor.
export function footnotePreview(article: HTMLElement) {
  const fine = matchMedia('(any-hover: hover)')
  let source: HTMLAnchorElement | undefined
  let card: HTMLDivElement | undefined
  let timer = 0
  const stop = new AbortController()
  const { signal } = stop
  function hide() {
    if (!source && !card) return
    clearTimeout(timer)
    if (source?.getAttribute('aria-describedby') === card?.id) source?.removeAttribute('aria-describedby')
    source = undefined
    card?.remove()
    card = undefined
  }

  function show(ref: HTMLAnchorElement, note: HTMLElement) {
    if (!ref.isConnected || !note.isConnected || ref !== source) return
    const rect = ref.getBoundingClientRect()
    if (rect.bottom < 0 || rect.top >= innerHeight) return
    // Extract text only, never duplicate IDs, embedded frames, images or URLs.
    // KaTeX includes an accessibility subtree with the original TeX.
    const words: string[] = []
    let length = 0
    function collect(node: Node) {
      if (length > 330) return
      if (node instanceof Element) {
        if (node.matches('.footnote-backref,.katex-mathml,.demo-slot,.diagram,.codebar,.zy-demo,.zy-html,.zy-mermaid,[hidden],script,style,annotation')) return
        if (node.matches('p,li,br,pre,div')) words.push(' ')
        for (const child of node.childNodes) {
          collect(child)
          if (length > 330) break
        }
      } else if (node.nodeType === Node.TEXT_NODE) {
        const text = (node.textContent || '').slice(0, 332)
        length += text.length
        words.push(text)
      }
    }
    collect(note)
    const text = words.join('').replace(/\s+/g, ' ').trim()
    if (!text) return
    card = document.createElement('div')
    card.className = 'footnote-peek'
    card.id = 'paper-footnote-tip'
    card.setAttribute('role', 'tooltip')
    const label = document.createElement('strong')
    label.textContent = '脚注 ' + (ref.innerText.match(/\d+/)?.[0] || '')
    const summary = document.createElement('span')
    summary.textContent = length > 330 ? text.slice(0, 320).replace(/[\uD800-\uDBFF]$/, '') + '…' : text
    card.append(label, summary)
    ;(article.closest('.app') ?? document.body).append(card)
    if (!ref.hasAttribute('aria-describedby')) ref.setAttribute('aria-describedby', card.id)
    const x = Math.min(innerWidth - card.offsetWidth - 12, rect.left + rect.width / 2 - card.offsetWidth / 2)
    const height = card.offsetHeight
    const below = rect.bottom + 9
    const top = below + height < innerHeight - 12 ? below : Math.max(8, rect.top - height - 9)
    card.style.left = Math.max(12, x) + 'px'
    card.style.top = top + 'px'
  }
  function offer(event: Event) {
    if (event instanceof PointerEvent && (event.pointerType === 'touch' || !fine.matches)) return
    const ref = (event.target as Element)?.closest<HTMLAnchorElement>('sup a[href^="#"]')
    if (!ref || ref === source) return
    const id = ref.getAttribute('href')!.slice(1)
    if (!/^(?:fn|zy-note-)[1-9]\d{0,6}$/.test(id)) return
    const note = article.querySelector<HTMLElement>('li#' + id)
    if (!note) return
    hide()
    source = ref
    timer = window.setTimeout(() => show(ref, note), 210)
  }
  function leave(event: MouseEvent | FocusEvent) {
    if (source?.contains(event.target as Node) && !source.contains(event.relatedTarget as Node | null)) hide()
  }
  article.addEventListener('pointerover', offer, { signal })
  article.addEventListener('focusin', offer, { signal })
  article.addEventListener('pointerout', leave, { signal })
  article.addEventListener('focusout', leave, { signal })
  article.addEventListener('paper-ready', hide, { signal })
  document.addEventListener('pointerdown', hide, { signal, capture: true })
  document.addEventListener('scroll', hide, { signal, capture: true, passive: true })
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hide() }, { signal })
  window.addEventListener('resize', hide, { signal })
  window.addEventListener('blur', hide, { signal })
  return () => { hide(); stop.abort() }
}
