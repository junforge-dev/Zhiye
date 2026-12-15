import { fingerprint } from './reading'
import { shortcut } from './platform'
import { useEffect, useRef, useState, memo, type MouseEvent, type ReactNode } from 'react'
import { FileQuestion, FolderOpen, BookOpen, X, ZoomIn, ZoomOut, Scan } from 'lucide-react'
import { cleanChunk, nextFrame, parseNote } from './markdown'
import { localLink, native, normalized, resource, isHTML, type Heading, type Page } from './model'

type ReaderProps = {
  children?: ReactNode
  id: string
  root: string
  page: Page
  version: number
  trusted: boolean
  setOutline: (list: Heading[]) => void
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
      fingerprint: fingerprint(target.textContent || ''),
    }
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
      pane.scrollTop += diff
      pane.dispatchEvent(new Event('paper-reflow'))
    }
  }
}
export function keepReadingPosition(slide = false) {
  const pane = document.querySelector<HTMLElement>('.scroller')
  const article = pane?.querySelector<HTMLElement>('.article')
  if (!pane || !article) return () => {}
  const restore = rememberBlock(pane, article)
  if (!slide || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    return restore || (() => {})
  const left = article.getBoundingClientRect().left
  return () => {
    if (!article.isConnected) return
    restore?.()
    // Animate a single horizontal translation, never the text width or scale.
    article
      .getAnimations()
      .filter((a) => a.id === 'align-page')
      .forEach((a) => a.cancel())
    const shift = left - article.getBoundingClientRect().left
    if (Math.abs(shift) > 1)
      article.animate([{ transform: `translateX(${shift}px)` }, { transform: 'translateX(0)' }], {
        id: 'align-page',
        duration: 165,
        easing: 'cubic-bezier(.2,.72,.3,1)',
      })
  }
}

// A window resize and a native menu command can change the column width outside
// React's event cycle. Preserve the last visible block until the new layout lands.
// Ignore automatic scrollTop clamping during the resize and deliberate link jumps.
function followColumnWidth(pane: HTMLElement, article: HTMLElement) {
  let width = article.clientWidth
  let restore: (() => void) | undefined
  const resizing = () => document.body.classList.contains('resizing')
  function record() {
    if (!resizing() && article.dataset.ready && width === article.clientWidth)
      restore = rememberBlock(pane, article)
  }
  function reset() {
    width = article.clientWidth
    restore = undefined
    record()
  }
  const observer = new ResizeObserver(() => {
    const next = article.clientWidth
    if (next === width) return
    width = next
    if (!resizing() && article.dataset.ready) {
      restore?.()
      record()
    }
  })
  observer.observe(article)
  pane.addEventListener('scroll', record, { passive: true })
  article.addEventListener('paper-ready', reset)
  article.addEventListener('paper-jump', reset)
  document.addEventListener('paper-layout', reset)
  return () => {
    observer.disconnect()
    pane.removeEventListener('scroll', record)
    article.removeEventListener('paper-ready', reset)
    article.removeEventListener('paper-jump', reset)
    document.removeEventListener('paper-layout', reset)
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
      text = old.textContent?.slice(0, 135)
    if (!text) continue
    // Start near the previous block in case there are repeated paragraphs.
    const near = Math.min(i, next.children.length - 1)
    for (let step = 0; step < Math.min(260, next.children.length); step++) {
      const index = near + (step % 2 === 1 ? 1 : -1) * Math.ceil(step / 2)
      const candidate = next.children[index]
      if (
        candidate &&
        candidate.tagName === old.tagName &&
        candidate.textContent?.startsWith(text)
      ) {
        const top = old.getBoundingClientRect().top
        return () => {
          pane.scrollTop += candidate.getBoundingClientRect().top - top
        }
      }
    }
  }
  return fallback
}

export function jump(anchor: string, root = document.querySelector<HTMLElement>('.article')) {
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
  for (let parent = match.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') (parent as HTMLDetailsElement).open = true
  }
  match.scrollIntoView({ block: 'start' })
  root.dispatchEvent(new Event('paper-jump'))
  return true
}

function ZoomPhoto({ image, close }: { image: { src: string; alt: string }; close: () => void }) {
  const [zoom, setZoom] = useState(1)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog ref={dialog} className="photo" onCancel={close}>
      <div
        className="photo-scroller"
        onClick={(e) => {
          if (e.currentTarget === e.target) close()
        }}
      >
        <img
          src={image.src}
          alt={image.alt}
          style={{
            maxWidth: zoom * 93 + 'vw',
            maxHeight: zoom * 85 + 'vh',
            width: zoom > 1 ? zoom * 83 + 'vw' : undefined,
          }}
          onClick={() => setZoom((z) => (z === 1 ? 2 : 1))}
        />
      </div>
      <div className="photo-tools">
        <button
          title="缩小"
          disabled={zoom <= 1}
          onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
        >
          <ZoomOut />
        </button>
        <button title="适应窗口" onClick={() => setZoom(1)}>
          <Scan />
        </button>
        <button
          title="放大"
          disabled={zoom >= 4}
          onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
        >
          <ZoomIn />
        </button>
        <button title="关闭图片" onClick={close}>
          <X />
        </button>
      </div>
    </dialog>
  )
}

export const Reader = memo(function Reader({
  id,
  root,
  page,
  version,
  trusted,
  setOutline,
  follow,
  notify,
  rememberScroll,
  children,
}: ReaderProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLElement>(null)
  const [photo, setPhoto] = useState<{ src: string; alt: string }>()
  const [issue, setIssue] = useState('')
  const [loading, setLoading] = useState(false)
  const [empty, setEmpty] = useState(false)
  const { path } = page
  const html = isHTML(path)
  const first = useRef(true)
  const lastText = useRef<string | null>(null)
  const location = useRef(page)
  location.current = page

  useEffect(() => {
    if (scroller.current && paper.current) return followColumnWidth(scroller.current, paper.current)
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
      // Avoid reflow on unrelated saves. Refresh local image URLs as necessary.
      if (source === lastText.current && !first.current) {
        article.querySelectorAll<HTMLImageElement>('img[data-local]').forEach((img) => {
          const url = new URL(img.src)
          url.searchParams.set('v', String(version))
          img.src = url.href
        })
        setIssue('')
        return
      }
      const result = await parseNote(id + '/' + path, source, signal)
      if (signal.aborted) return
      const { headings, chunks } = result
      const anchor = first.current ? location.current.anchor : ''
      const position = first.current ? location.current.position || 0 : pane.scrollTop
      const refreshing = !first.current
      // Keep the previous article visible during a live update. Mount the new document
      // in one operation so scroll position isn't repeatedly clamped to a partial page.
      const staged = refreshing ? document.createDocumentFragment() : null
      let started = performance.now()
      let restored = false
      if (!refreshing) article.removeAttribute('data-ready')
      for (let i = 0; i < chunks.length; i++) {
        if (signal.aborted) return
        const frag = cleanChunk(chunks[i], id, path, version, root)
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
          if (!staged && !restored) {
            if (anchor) {
              if (article.querySelector('#' + CSS.escape(anchor)) || last) {
                restored = jump(anchor, article)
                if (!restored) notify('未找到对应的小节')
              }
            } else if (position > 0) {
              pane.scrollTop = position
              restored = pane.scrollTop >= position - 1
            }
          }
          if (!last) await nextFrame()
          started = performance.now()
        }
      }
      if (signal.aborted) return
      if (staged) {
        const restore = bookmark(pane, article, staged)
        article.replaceChildren(staged)
        restore()
        setOutline(headings)
        setIssue('')
      } else if (!chunks.length) {
        article.replaceChildren()
        setOutline([])
        setIssue('')
      }
      const place = location.current.place
      if (first.current && place && !anchor) {
        // Small insertions from an external editor can shift the paragraph.
        // Probe nearby blocks, then fall back to the old scroll offset.
        const at = (i: number) => {
          const node = article.children[i]
          return node && fingerprint(node.textContent || '') === place.fingerprint
            ? node
            : undefined
        }
        let target = at(place.index)
        for (let d = 1; !target && d <= 64; d++) target = at(place.index - d) || at(place.index + d)
        if (target) {
          pane.scrollTop += target.getBoundingClientRect().top - place.top
        }
      }
      first.current = false
      lastText.current = source
      setEmpty(!source.trim())
      article.dataset.ready = 'true'
      article.dispatchEvent(new Event('paper-ready', { bubbles: true }))
    }
    load()
      .catch((error) => {
        if (!signal.aborted) {
          if (!first.current) {
            notify(`暂时无法更新，已保留上次内容。可按 ${shortcut('R')} 重试。`)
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
  }, [path, id, version, html, root, setOutline, notify])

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
        if (normalized(next.path) === normalized(path)) {
          if (next.anchor) {
            if (!jump(next.anchor)) notify('未找到对应的小节')
          } else scroller.current?.scrollTo({ top: 0 })
        } else if (/\.(png|jpe?g|webp|bmp|gif|avif|svg)$/i.test(next.path)) {
          setPhoto({
            src: resource(id, next.path),
            alt: link.textContent || '',
          })
        } else follow(next)
      } else if (img && img.src && img.naturalWidth) setPhoto({ src: img.src, alt: img.alt })
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error))
    }
  }
  if (html)
    return (
      <iframe
        title={path}
        key={String(trusted) + '-' + version}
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
            onDragStart={(e) => {
              if ((e.target as Element).closest('a')) e.preventDefault()
            }}
          />
        </div>
        {children}
      </div>
      {photo && <ZoomPhoto image={photo} close={() => setPhoto(undefined)} />}
    </div>
  )
})
export function NoNotes({
  error,
  choose,
  filters,
}: {
  error?: string
  choose: () => void
  filters: () => void
}) {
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
