import { flushSync } from 'react-dom'
import { snapshots, formulaSelection } from './annotationDom'
import { createDiagram, watchDiagrams } from './diagrams'
import { DemoCards } from './DemoCards'
import { createDemoSlot, omitDemoFallback, retainDemos, type DemoSlot } from './demoSlots'
import type { DemoTheme } from './demoDocument'
import { imageExtension } from './localLinks'
import { fingerprint } from './reading'
import type { Detour } from './readingTrail'
import { blockSignature, changeGroups, renderedSignature, type Revision } from './changes'
import { shortcut, windows } from './platform'
import { useEffect, useRef, useState, memo, type MouseEvent, type ReactNode } from 'react'
import { FileQuestion, FolderOpen, BookOpen } from 'lucide-react'
import { enablePhotos, openPhoto, pictureOf, type Picture } from './photoViewer'
import './photo.css'
import { footnotePreview } from './footnotePreview'
import './footnotePreview.css'
import { cleanChunk, nextFrame, parseNote, refreshImages } from './markdown'
import { localLink, native, normalized, resource, isHTML, type Heading, type Page } from './model'

export type ReadReceipt = { id: string; path: string; version: number; ok: boolean }

type ReaderProps = {
  children?: ReactNode
  id: string
  root: string
  page: Page
  version: number
  force: boolean
  onRead: (receipt: ReadReceipt) => boolean
  setRevision: (value: Revision | undefined) => void
  trusted: boolean
  theme: DemoTheme
  setOutline: (list: Heading[]) => void
  resolveLink: (path: string) => string | null | undefined
  follow: (target: Page) => void
  notify: (message: string) => void
  rememberScroll: (position: number) => void
}

// Find a stable text block even when the first visible line is a margin. A binary
// search avoids measuring thousands of paragraphs on every save of a long article.
function atReadingEdge(article: HTMLElement, edge: number) {
  const blocks = article.children
  let lo = 0,
    hi = blocks.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (blocks[mid].getBoundingClientRect().bottom <= edge) lo = mid + 1
    else hi = mid
  }
  return lo
}

function readingEdge(pane: HTMLElement) {
  return (
    Math.max(
      pane.getBoundingClientRect().top,
      document.querySelector('main > header')?.getBoundingClientRect().bottom ?? 0,
    ) + 10
  )
}

// Sample one visible block when scrolling settles or the user leaves a note.
// A pixel offset alone becomes stale if the next note has a different layout.
function blockText(el: Element) {
  const text = el.getAttribute('data-demo-title') ?? el.textContent ?? ''
  if (text.trim()) return text
  // Consecutive image-only paragraphs have the same empty text. The local
  // name, unlike src, is stable across read sessions and cache refreshes.
  const images = el.matches('img') ? [el] : Array.from(el.querySelectorAll('img'))
  return images.length
    ? 'image:' + blockSignature(JSON.stringify(images.map((img) =>
        img.getAttribute('data-local') || img.getAttribute('alt') || '')))
    : text
}

// Remember whether the rendered prose is still intact, without retaining a
// second copy of a long note. Live diagrams and demos own their own content.
function observeProse(article: HTMLElement, invalidate: () => void) {
  const observer = new MutationObserver((records) => {
    for (const { target } of records) {
      const el = target instanceof Element ? target : target.parentElement
      if (el?.closest('.demo-slot, .diagram')) continue
      observer.disconnect()
      invalidate()
      break
    }
  })
  observer.observe(article, { subtree: true, childList: true, characterData: true })
  return observer
}
export function savePlace(page?: Page) {
  if (!page || isHTML(page.path)) return
  const pane = document.querySelector<HTMLElement>('.scroller')
  const article = pane?.querySelector<HTMLElement>('article[data-ready]')
  if (!pane || !article || article.dataset.page !== page.path) return
  page.position = pane.scrollTop
  page.place = undefined
  if (pane.scrollTop < 8) return
  const index = atReadingEdge(article, readingEdge(pane))
  const target = article.children[index]
  if (target)
    page.place = {
      index,
      top: target.getBoundingClientRect().top,
      fingerprint: fingerprint(blockText(target)),
    }
}

// Only intentional jumps belong in history. Loading a note, reflowing it or
// scrolling with the wheel never calls this function.
export function navigateReading(pane: Element, move: () => void, group?: symbol) {
  const article = pane.querySelector<HTMLElement>('article[data-ready][data-page]')
  const from: Page = { path: article?.dataset.page || '' }
  if (article) savePlace(from)
  move()
  if (!article || !article.isConnected) return
  pane.dispatchEvent(new Event('paper-reflow'))
  article.dispatchEvent(new Event('paper-jump'))
  const to: Page = { path: from.path, position: pane.scrollTop }
  article.dispatchEvent(
    new CustomEvent<Detour>('paper-detour', { bubbles: true, detail: { from, to, group } }),
  )
}

// Moving a divider can re-wrap every paragraph. Keep the visible block in place.
function rememberBlock(pane: HTMLElement, article: HTMLElement) {
  if (pane.scrollTop < 8 || !article.childElementCount) return
  const target = article.children[atReadingEdge(article, readingEdge(pane))]
  if (!target) return
  const y = target.getBoundingClientRect().top
  return () => {
    if (!target.isConnected) return
    const diff = target.getBoundingClientRect().top - y
    if (Math.abs(diff) > 0.5) {
      // WebKit truncates a fractional scrollTop towards zero. Round the
      // delta first so shrinking and expanding a column cancel each other
      // instead of drifting down by a pixel on every layout round trip.
      pane.scrollTop += Math.round(diff)
      pane.dispatchEvent(new Event('paper-reflow'))
    }
  }
}
export function keepReadingPosition(slide = false) {
  const pane = document.querySelector<HTMLElement>('.scroller')
  const article = pane?.querySelector<HTMLElement>('.article')
  if (!pane || !article) return () => {}
  const restore = rememberBlock(pane, article)
  if (!slide || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    return restore || (() => {})
  const left = article.getBoundingClientRect().left
  return () => {
    if (!article.isConnected) return
    restore?.()
    // Translate the text, ink and margin buttons as one sheet. Measuring
    // ranges relative to this sheet also cancels the transient animation.
    const sheet = article.parentElement!
    sheet
      .getAnimations()
      .filter((a) => a.id === 'align-page')
      .forEach((a) => a.cancel())
    const shift = left - article.getBoundingClientRect().left
    if (!document.hidden && Math.abs(shift) > 1)
      sheet.animate([{ transform: `translateX(${shift}px)` }, { transform: 'translateX(0)' }], {
        id: 'align-page',
        duration: 165,
        easing: 'cubic-bezier(.2,.72,.3,1)',
      })
  }
}

// Images may finish decoding after the article has been swapped. Keep the
// intended block even if the first scrollTop was clamped by a short page.
// Use the same anchor when resizing the reading column outside React.
type ReadingTarget = { block: Element; top: number; offset: number }
const targets = new WeakMap<HTMLElement, ReadingTarget>()
function alignBlock(pane: HTMLElement, article: HTMLElement, block: Element, top: number) {
  const before = pane.scrollTop
  const delta = Math.round(block.getBoundingClientRect().top - top)
  if (delta) pane.scrollTop += delta
  const offset = pane.scrollTop
  targets.set(article, { block, top, offset })
  if (offset !== before) pane.dispatchEvent(new Event('paper-reflow'))
}
function alignPlace(pane: HTMLElement, article: HTMLElement, place: Page['place']) {
  if (!place) return false
  const at = (i: number) => {
    const node = article.children[i]
    return node && fingerprint(blockText(node)) === place.fingerprint ? node : undefined
  }
  let target = at(place.index)
  for (let d = 1; !target && d <= 64; d++) target = at(place.index - d) || at(place.index + d)
  if (!target) return false
  alignBlock(pane, article, target, place.top)
  return true
}

// Return without replacing the DOM. Live diagrams, selection, open details,
// local annotations and running sandboxed demos stay in the same document.
export function returnToPlace(page: Page) {
  const pane = document.querySelector<HTMLElement>('.scroller')
  const article = pane?.querySelector<HTMLElement>('article[data-ready]')
  if (!pane || !article || article.dataset.page !== page.path) return false
  if (!alignPlace(pane, article, page.place)) pane.scrollTop = page.position || 0
  pane.dispatchEvent(new Event('paper-reflow'))
  article.dispatchEvent(new Event('paper-jump'))
  savePlace(page)
  return true
}

function followReadingEdge(pane: HTMLElement, article: HTMLElement) {
  let width = article.clientWidth
  const resizing = () => document.body.classList.contains('resizing')
  function record() {
    if (resizing() || !article.dataset.ready || width !== article.clientWidth) return
    const offset = pane.scrollTop
    const last = targets.get(article)
    if (last && last.offset === offset && article.contains(last.block)) return
    const block = offset >= 8 && article.children[atReadingEdge(article, readingEdge(pane))]
    if (block) targets.set(article, { block, top: block.getBoundingClientRect().top, offset })
    else targets.delete(article)
  }
  function reset() {
    width = article.clientWidth
    targets.delete(article)
    record()
  }
  const observer = new ResizeObserver(() => {
    const changed = width !== article.clientWidth
    width = article.clientWidth
    if (resizing() || !article.dataset.ready) return
    const last = targets.get(article)
    // A user scroll or link jump always takes precedence over a late image.
    if (last && article.contains(last.block) && (changed || last.offset === pane.scrollTop))
      alignBlock(pane, article, last.block, last.top)
    else record()
  })
  observer.observe(article)
  pane.addEventListener('scroll', record, { passive: true })
  article.addEventListener('paper-ready', record)
  article.addEventListener('paper-jump', reset)
  document.addEventListener('paper-layout', reset)
  return () => {
    observer.disconnect()
    targets.delete(article)
    pane.removeEventListener('scroll', record)
    article.removeEventListener('paper-ready', record)
    article.removeEventListener('paper-jump', reset)
    document.removeEventListener('paper-layout', reset)
  }
}

// Reserve space only for images already decoded in this document. Explicit
// Markdown/HTML dimensions take priority. If a file changed, release the
// temporary size as soon as the new pixels (or error message) arrive.
function reserveImages(article: HTMLElement, next: DocumentFragment) {
  if (!article.querySelector('img[data-local]')) return
  const sizes = new Map<string, [number, number]>()
  for (const img of article.querySelectorAll<HTMLImageElement>('img[data-local]')) {
    if (img.naturalWidth && img.naturalHeight)
      sizes.set(img.dataset.local!, [img.naturalWidth, img.naturalHeight])
  }
  for (const img of next.querySelectorAll<HTMLImageElement>('img[data-local]:not([width]):not([height])')) {
    const size = sizes.get(img.dataset.local!)
    if (!size || img.complete) continue
    img.width = size[0]
    img.height = size[1]
    function release() {
      img.removeEventListener('load', release)
      img.removeEventListener('error', release)
      img.removeAttribute('width')
      img.removeAttribute('height')
    }
    img.addEventListener('load', release)
    img.addEventListener('error', release)
  }
}

function bookmark(pane: HTMLElement, article: HTMLElement, next: DocumentFragment) {
  const y = pane.scrollTop
  const fallback = () => {
    pane.scrollTop = y
  }
  if (y < 8) return fallback
  const blocks = article.children
  const lo = atReadingEdge(article, readingEdge(pane))
  for (let i = lo; i < Math.min(blocks.length, lo + 4); i++) {
    const old = blocks[i],
      text = blockText(old).slice(0, 135)
    if (!text) continue
    // Start near the previous block in case there are repeated paragraphs.
    const near = Math.min(i, next.children.length - 1)
    for (let step = 0; step < Math.min(260, next.children.length); step++) {
      const index = near + (step % 2 === 1 ? 1 : -1) * Math.ceil(step / 2)
      const candidate = next.children[index]
      if (candidate && candidate.tagName === old.tagName && blockText(candidate).startsWith(text)) {
        const top = old.getBoundingClientRect().top
        return () => {
          const target = article.children[index]
          if (target) alignBlock(pane, article, target, top)
        }
      }
    }
  }
  return fallback
}

export function jump(anchor: string, article?: HTMLElement) {
  const root = article || document.querySelector<HTMLElement>('.article')
  if (!root) return false
  const normalizedAnchor = normalized(anchor)
  const exact =
    root.querySelector('#' + CSS.escape(anchor)) ||
    root.querySelector('#' + CSS.escape(normalizedAnchor))
  const match =
    exact ||
    Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6')).find(
      (h) => normalized(h.textContent || '') === normalizedAnchor,
    )
  if (!match) return false
  const move = () => {
    for (let parent = match.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') (parent as HTMLDetailsElement).open = true
    }
    match.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
  }
  const pane = root.closest('.scroller')
  if (article || !pane) {
    // Initial anchor of a newly opened note already has a file history entry.
    move()
    root.dispatchEvent(new Event('paper-jump'))
  } else navigateReading(pane, move)
  return true
}

function ZoomPhoto({ image, close }: { image: Picture; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => openPhoto(dialog.current!, image), [image])
  return <dialog ref={dialog} className="photo" onClose={close} />
}

export const Reader = memo(function Reader({
  id,
  root,
  page,
  version,
  force,
  onRead,
  setRevision,
  trusted,
  theme,
  setOutline,
  resolveLink,
  follow,
  notify,
  rememberScroll,
  children,
}: ReaderProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLElement>(null)
  const [photo, setPhoto] = useState<Picture>()
  const [issue, setIssue] = useState('')
  const [loading, setLoading] = useState(false)
  const [empty, setEmpty] = useState(false)
  const { path } = page
  const html = isHTML(path)
  const [cards, setCards] = useState<{ slots: DemoSlot[]; generation: number }>({
    slots: [],
    generation: 0,
  })
  const live = useRef<DemoSlot[]>([])
  const first = useRef(true)
  const lastText = useRef<string | null>(null)
  const baseline = useRef<string[] | null>(null)
  const intact = useRef<MutationObserver | null>(null)
  const location = useRef(page)
  location.current = page

  useEffect(() => () => {
    intact.current?.disconnect()
    setRevision(undefined)
  }, [setRevision])

  useEffect(() => {
    if (scroller.current && paper.current) return followReadingEdge(scroller.current, paper.current)
  }, [path])

  useEffect(() => {
    if (paper.current) return watchDiagrams(paper.current, theme === 'dark', keepReadingPosition)
  }, [path, theme])

  useEffect(() => {
    if (!paper.current) return
    const photos = enablePhotos(paper.current)
    const peek = footnotePreview(paper.current)
    return () => {
      photos()
      peek()
    }
  }, [path])

  useEffect(() => {
    if (html || !path) return
    const job = new AbortController()
    const { signal } = job
    const timer = first.current ? window.setTimeout(() => setLoading(true), 160) : undefined
    async function load() {
      let source = await native<string>('read', { path, id })
      // In-place writers may truncate the file, pause and then write several
      // fragments. A non-empty second read alone is not proof that it is done.
      // Only this exceptional path needs a stable pair of snapshots.
      if (!signal.aborted && !first.current && !source.trim() && lastText.current?.trim()) {
        let previous: string
        do {
          previous = source
          await new Promise((resolve) => setTimeout(resolve, 480))
          if (signal.aborted) return
          source = await native<string>('read', { path, id })
        } while (!signal.aborted && source !== previous)
      }
      if (signal.aborted) return
      const article = paper.current!,
        pane = scroller.current!
      // Always read the file. Preserve selection and live frames only if the
      // saved text still matches and the visible prose survived the last render.
      if (!first.current && source === lastText.current && (!force || intact.current)) {
        refreshImages(article)
        if (window.paperAnnotations)
          article.dispatchEvent(new Event('paper-ink-refresh', { bubbles: true }))
        setIssue('')
        return
      }
      const result = await parseNote(id + '/' + path, source, signal)
      if (signal.aborted) return
      const { headings, chunks } = result
      const signatures: string[] = []
      const demos: DemoSlot[] = []
      function mountDemos() {
        if (!demos.length && !live.current.length) return
        live.current = demos
        // Measure cards before restoring the last paragraph or a search result.
        flushSync(() => setCards((state) => ({ slots: demos, generation: state.generation + 1 })))
      }
      const anchor = first.current ? location.current.anchor : ''
      const position = first.current ? location.current.position || 0 : pane.scrollTop
      const refreshing = !first.current
      // Keep the previous article visible during a live update. Mount the new document
      // in one operation so scroll position isn't repeatedly clamped to a partial page.
      const staged = refreshing ? document.createDocumentFragment() : null
      let started = performance.now()
      let restored = false
      // The reader is already scrollable while the worker's chunks are being
      // attached. A later user scroll must win over our saved paragraph or link.
      let expectedTop = 0
      let moved = false
      const stillHere = () => !moved && Math.abs(pane.scrollTop - expectedTop) <= 1
      if (!refreshing) article.removeAttribute('data-ready')
      for (let i = 0; i < chunks.length; i++) {
        if (signal.aborted) return
        const part = chunks[i]
        let frag: DocumentFragment | HTMLDivElement
        if (typeof part === 'string') {
          frag = cleanChunk(part, id, path, version, root, result.imageRoot)
          const previous = chunks[i - 1]
          if (
            previous &&
            typeof previous !== 'string' &&
            previous.kind === 'demo' &&
            previous.attachment
          ) {
            const caption = omitDemoFallback(frag, previous.attachment, id, path)
            const slot = demos[demos.length - 1]
            if (caption && /\.html?$/i.test(slot.title)) {
              slot.title = caption
              slot.host.dataset.demoTitle = caption
            }
          }
        } else if (part.kind === 'diagram') frag = createDiagram(part)
        else {
          const demo = createDemoSlot(part, id, path, root)
          demos.push(demo)
          frag = demo.host
        }
        // Record the static blocks before charts, image error notices and
        // running demos can alter the DOM. Cache-busting URLs are not edits.
        if (typeof part === 'string') {
          for (const block of frag.children) signatures.push(renderedSignature(block))
        } else signatures.push(blockSignature(JSON.stringify(part)))
        if (staged) staged.append(frag)
        else if (i === 0) {
          article.replaceChildren(frag)
          setIssue('')
          setEmpty(false)
          setLoading(false)
          clearTimeout(timer)
          setOutline(headings)
        } else article.append(frag)
        const last = i === chunks.length - 1
        if (last || performance.now() - started > 4) {
          if (!staged && !restored && !moved && (anchor || position > 0)) {
            if (!stillHere()) moved = true
            else if (anchor) {
              if (article.querySelector('#' + CSS.escape(anchor)) || last) {
                restored = jump(anchor, article)
                if (!restored) {
                  pane.scrollTop = position
                  notify('未找到对应的小节')
                }
                expectedTop = pane.scrollTop
              }
            } else {
              pane.scrollTop = position
              expectedTop = pane.scrollTop
              restored = expectedTop >= position - 1
            }
          }
          if (!last) await nextFrame()
          started = performance.now()
        }
      }
      if (signal.aborted) return
      if (staged) {
        reserveImages(article, staged)
        const restore = bookmark(pane, article, staged)
        if (!retainDemos(article, staged, live.current, demos)) {
          article.replaceChildren(staged)
          mountDemos()
        }
        restore()
        // Restoring a paragraph after lines were inserted above it changes
        // scrollTop. It must not count as a downward user scroll and hide
        // the freshly displayed update control on the next frame.
        pane.dispatchEvent(new Event('paper-reflow'))
        setOutline(headings)
        setIssue('')
      } else if (!chunks.length) {
        article.replaceChildren()
        setOutline([])
        setIssue('')
      }
      if (!staged) {
        mountDemos()
        // A link can point beyond cards that were placeholders while parsing.
        if (demos.length && anchor && restored && stillHere()) jump(anchor, article)
      }
      const place = location.current.place
      if (first.current && place && (!anchor || !restored) && stillHere()) {
        // Small insertions from an external editor can shift the paragraph.
        // Probe nearby blocks, then fall back to the old scroll offset.
        alignPlace(pane, article, place)
      }
      first.current = false
      const previous = baseline.current
      // An empty file has no paragraph to jump to. An editor may still be
      // writing it, so keep the last non-empty comparison through a blank read.
      const groups = previous && signatures.length ? changeGroups(previous, signatures) : []
      if (groups.length) {
        // Keep the starting point through a burst of AI saves until the user
        // dismisses it. Do not re-scroll or carry changes into another note.
        setRevision({
          article,
          groups,
          dismiss() {
            baseline.current = signatures
            setRevision(undefined)
          },
        })
        pane.dispatchEvent(new Event('paper-edited'))
      } else {
        if (signatures.length || !previous) baseline.current = signatures
        setRevision(undefined)
      }
      lastText.current = source
      intact.current?.disconnect()
      intact.current = observeProse(article, () => {
        intact.current = null
      })
      snapshots.set(article, { source })
      setEmpty(!source.trim())
      article.dataset.ready = 'true'
      article.dispatchEvent(new Event('paper-ready', { bubbles: true }))
    }
    load()
      .then(() => {
        if (!signal.aborted) onRead({ id, path, version, ok: true })
      })
      .catch((error) => {
        if (!signal.aborted) {
          const handled = onRead({ id, path, version, ok: false })
          if (!first.current) {
            if (!handled) notify(`暂时无法更新，已保留上次内容。可按 ${shortcut('R')} 重试。`)
          } else {
            setIssue(String(error.message || error))
            setOutline([])
          }
        }
      })
      .finally(() => {
        clearTimeout(timer)
        if (!signal.aborted) setLoading(false)
      })
    return () => {
      job.abort()
      clearTimeout(timer)
    }
  }, [path, id, version, force, html, root, setOutline, notify, onRead, setRevision])

  async function handleLink(e: MouseEvent<HTMLElement>) {
    const target = e.target as Element
    const copy = target.closest<HTMLButtonElement>('button.copy')
    const link = target.closest('a')
    const img = target.closest('img')
    try {
      if (copy) {
        const text = copy.closest('.codeframe')?.querySelector('code')?.textContent
        if (text) {
          await native('copy', { text })
          copy.textContent = '已复制'
          window.setTimeout(() => {
            copy.textContent = '复制'
          }, 1400)
        }
      } else if (link) {
        e.preventDefault()
        const raw = link.getAttribute('href') || ''
        if (/^https?:\/\//i.test(raw)) {
          await native('external', { path: raw })
          return
        }
        if (!raw) return
        const next = localLink(id, path, raw, root)
        const resolved = resolveLink(next.path)
        if (next.path === path || resolved === path) {
          if (next.anchor) {
            if (!jump(next.anchor)) notify('未找到对应的小节')
          } else if (scroller.current) {
            const pane = scroller.current
            navigateReading(pane, () => pane.scrollTo({ top: 0 }))
          }
        } else if (imageExtension.test(next.path)) {
          setPhoto({
            src: resource(id, next.path),
            alt: link.textContent || '',
          })
        } else {
          const frame =
            isHTML(next.path) &&
            live.current.find(
              (item) => item.attachment && (item.attachment === next.path ||
                (resolved && resolved === item.attachment)),
            )
          if (frame) frame.host.dispatchEvent(new Event('paper-expand-demo'))
          else follow(next)
        }
      } else if (img && img.src && img.naturalWidth)
        setPhoto(pictureOf(img))
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error))
    }
  }
  if (html)
    return (
      <iframe
        title={path}
        key={String(trusted) + '-' + version}
        onLoad={async (event) => {
          const frame = event.currentTarget
          const ok =
            windows ||
            !force ||
            (await native('htmlLoaded', { id, path, version }).catch(() => false))
          if (frame.isConnected) onRead({ id, path, version, ok })
        }}
        onError={() => onRead({ id, path, version, ok: false })}
        sandbox={trusted ? 'allow-scripts' : ''}
        src={
          resource(id, path) +
          '?v=' +
          version +
          (page.anchor ? '#' + encodeURIComponent(page.anchor) : '')
        }
      />
    )
  return (
    <div
      className="scroller"
      ref={scroller}
      tabIndex={0}
      onScroll={(e) => rememberScroll(e.currentTarget.scrollTop)}
    >
      {loading && <div className="loading" aria-label="正在排版" />}
      {issue && (
        <div className="blank">
          <FileQuestion />
          <h3>无法读取这篇笔记</h3>
          <p>{issue}</p>
        </div>
      )}
      {empty && !issue && (
        <div className="blank">
          <BookOpen />
          <p>这是一篇空白笔记</p>
        </div>
      )}
      <div className="reading-spread">
        <div className="reading-sheet">
          <article
            data-page={path}
            className="article"
            ref={paper}
            hidden={Boolean(issue)}
            onClick={handleLink}
            onCopy={(e) => {
              const selection = window.getSelection()
              if (!selection?.rangeCount || selection.isCollapsed || !e.clipboardData) return
              const source = formulaSelection(e.currentTarget, selection.getRangeAt(0))
              if (source) {
                e.clipboardData.setData('text/plain', source)
                e.preventDefault()
              }
            }}
            onDragStart={(e) => {
              if ((e.target as Element).closest('a')) e.preventDefault()
            }}
          />
        </div>
        {children}
      </div>
      {cards.slots.length > 0 && (
        <DemoCards
          key={cards.generation}
          slots={cards.slots}
          id={id}
          path={path}
          theme={theme}
          remember={keepReadingPosition}
        />
      )}
      {photo && <ZoomPhoto image={photo} close={() => setPhoto(undefined)} />}
    </div>
  )
})
export function NoNotes({
  error,
  choose,
  filters,
  pick,
}: {
  error?: string
  choose: () => void
  filters: () => void
  pick?: () => void
}) {
  if (!error && pick) {
    return (
      <div className="blank">
        <FolderOpen />
        <h3>原笔记已移动或删除</h3>
        <p>请从文件列表中重新选择一篇笔记。</p>
        <button className="default" onClick={pick}>搜索笔记</button>
      </div>
    )
  }
  return (
    <div className="blank">
      <FolderOpen />
      <h3>{error ? '暂时无法打开此文件夹' : '没有找到笔记'}</h3>
      <p>{error || '选择包含 Markdown 或 HTML 文件的文件夹，或调整隐藏目录。'}</p>
      <div className="row">
        <button className="default" onClick={choose}>
          打开文件夹
        </button>
        <button onClick={filters}>调整隐藏目录</button>
      </div>
    </div>
  )
}
