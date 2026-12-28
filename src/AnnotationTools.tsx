import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, ListPlus, MessageSquareText, ScanText, Trash2, X } from 'lucide-react'
import { native } from './model'
import { shiftShortcut, windows } from './platform'
import { InkIcon, styleNames } from './AnnotationPanel'
import { watchInkLayout } from './AnnotationLayer'
import { type Placement, type SelectionTarget } from './annotationDom'
import type { Annotation, Excerpt, InkStyle } from './annotationCore'

// Use the whole visible line for positioning, including code and maths.
// The first DOM rectangle can be just a single punctuation mark.
function lineSpan(rects: DOMRect[], reference: DOMRect) {
  let { left, right, top, bottom } = reference
  const center = (top + bottom) / 2
  for (const box of rects) {
    if (box.top > center || box.bottom < center || box.height > reference.height * 2.5) continue
    left = Math.min(left, box.left)
    right = Math.max(right, box.right)
    top = Math.min(top, box.top)
    bottom = Math.max(bottom, box.bottom)
  }
  return { left, right, top, bottom }
}

function neighboringText(node: Node, above: boolean) {
  const block = node.parentElement?.closest('p,li,pre,h1,h2,h3,h4,h5,h6,blockquote')
  const adjacent = above ? block?.previousElementSibling : block?.nextElementSibling
  if (!adjacent) return []
  if (
    adjacent.matches('.katex-block,.katex-display') ||
    adjacent.firstElementChild?.matches('.katex-display')
  ) {
    return [...adjacent.querySelectorAll('.katex-html > :is(.katex-base,.base)')].map((el) =>
      el.getBoundingClientRect(),
    )
  }
  if (!adjacent.matches('h1,h2,h3,h4,h5,h6,p,summary') || adjacent.childElementCount > 32) return []
  const range = new Range()
  range.selectNodeContents(adjacent)
  return [...range.getClientRects()].slice(above ? -8 : 0, above ? undefined : 8)
}

function Context({ value }: { value: Excerpt }) {
  const left = [...value.prefix]
    .slice(-48)
    .join('')
    .match(/(?:[^。！？\n]*[。！？\n])?[^。！？\n]*$/)?.[0]
  const right = [...value.suffix]
    .slice(0, 48)
    .join('')
    .match(/^[^。！？\n]*(?:[。！？\n][^。！？\n]*[。！？\n]?)?/)?.[0]
  return (
    <p>
      {left}
      <mark>{value.quote}</mark>
      {right}
    </p>
  )
}

export type ToolTarget = {
  entry?: Placement
  target?: SelectionTarget
  range?: Range
  issue?: string
  text: string
  context?: boolean
  draft?: string
}

export function MarginNotes({
  article,
  entries,
  open,
}: {
  article: HTMLElement
  entries: Placement[]
  open: (e: Placement) => void
}) {
  const holder = useRef<HTMLDivElement>(null)
  const sheet = article.parentElement!
  useLayoutEffect(() => {
    const el = holder.current
    if (!el) return
    function place() {
      const paper = article.getBoundingClientRect(),
        box = sheet.getBoundingClientRect()
      const left = Math.min(paper.right - box.left + 3, box.width - 20)
      let bottom = -50
      const tops = entries.map(({ parts }) => {
        const rect = parts[0]?.getClientRects()[0]
        if (!rect?.width) return -1
        const top = Math.max(rect.top + rect.height / 2 - box.top - 10, bottom + 2)
        bottom = top + 20
        return top
      })
      el!.style.left = left + 'px'
      for (let i = 0; i < tops.length; i++) {
        const node = el!.children[i] as HTMLElement
        node.hidden = tops[i] < 0
        node.style.top = tops[i] + 'px'
      }
    }
    return watchInkLayout(article, place)
  }, [sheet, article, entries])
  return createPortal(
    <div className="ink-margin" ref={holder}>
      {entries.map((e) => (
        <button
          key={e.item.id}
          title={e.item.note}
          aria-label={'查看批注 · ' + e.item.note}
          onClick={() => open(e)}
        >
          <MessageSquareText />
        </button>
      ))}
    </div>,
    sheet,
  )
}

type ToolProps = {
  popup: ToolTarget
  busy: boolean
  error: string
  stale: boolean
  relocating?: Annotation
  fromPath?: string
  retry: () => void
  save: (style: InkStyle, note: string) => void
  remove: () => void
  relink: () => void
  reselect: (note: string) => void
  close: () => void
  remember?: (text: string, comment?: string) => void
  notify: (text: string) => void
  drafts: Map<string, string>
}

export function AnnotationTools({
  popup,
  busy,
  error,
  stale,
  relocating,
  fromPath,
  retry,
  save,
  remove,
  relink,
  reselect,
  close,
  remember,
  notify,
  drafts,
}: ToolProps) {
  const { entry, target, text } = popup
  const mark = entry?.item
  const identity = mark?.id || text
  const [writing, compose] = useState(popup.draft !== undefined || drafts.has(identity))
  const [draft, setDraft] = useState(popup.draft ?? drafts.get(identity) ?? mark?.note ?? '')
  const [style, setStyle] = useState<InkStyle>(mark?.style ?? 'comment')
  const panel = useRef<HTMLElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const detached = mark && !entry?.parts.length
  const comparing = !!(relocating && target)
  const slot = comparing ? document.querySelector('.inline-outline .ink-compare-slot') : null
  const changed = mark && mark.original !== mark.quote
  const confirm = () => {
    if (busy || (!draft.trim() && style === 'comment')) return
    save(style, draft.trim())
  }
  const cancel = () => {
    if (relocating) getSelection()?.removeAllRanges()
    else drafts.delete(identity)
    close()
  }
  useLayoutEffect(() => {
    const el = panel.current!
    const pane = document.querySelector('.scroller')
    const openedAt = pane?.scrollTop
    const place = () => {
      if (slot) return
      const origin = popup.range || entry?.parts[0] || target?.range
      const rects = origin ? [...origin.getClientRects()] : []
      const minTop = Math.max(
        10,
        (document.querySelector('main > header')?.getBoundingClientRect().bottom || 0) + 6,
      )
      const visible = rects.filter(
        (r) => r.width > 0 && r.height > 0 && r.bottom > minTop && r.top < innerHeight,
      )
      const margin = 10,
        gap = 12
      const width = el.offsetWidth,
        height = el.offsetHeight
      let top = (innerHeight - height) / 2,
        left = (innerWidth - width) / 2
      let side: 'above' | 'below' | undefined
      if (visible.length && origin && !stale) {
        const first = lineSpan(visible, visible[0])
        const last = lineSpan(visible, visible.at(-1)!)
        const bounds = article?.getBoundingClientRect()
        const low = bounds && bounds.width >= width ? bounds.left : margin
        const high =
          bounds && bounds.width >= width ? bounds.right - width : innerWidth - width - margin
        left = Math.max(low, Math.min((first.left + first.right - width) / 2, high))
        let tip = width / 2
        // Prefer a small horizontal adjustment to covering a nearby
        // annotation. Inspect only the current and adjacent blocks, even
        // in very long documents. Never reflow the text to make room.
        const avoid = [...document.querySelectorAll('.ink-margin button:not([hidden])')]
          .slice(0, 64)
          .map((node) => node.getBoundingClientRect())
        avoid.push(
          ...neighboringText(origin.startContainer, true),
          ...neighboringText(origin.endContainer, false),
        )
        let best = Infinity
        for (const above of [true, false]) {
          const line = above ? first : last
          const anchor = (line.left + line.right) / 2
          const originalX = Math.max(low, Math.min(anchor - width / 2, high))
          const y = above ? first.top - height - gap : last.bottom + gap
          if (y < minTop || y + height + margin > innerHeight) continue
          const nearby = avoid.filter((r) => r.bottom + 3 > y && r.top - 3 < y + height)
          for (const x of [
            originalX,
            ...nearby.flatMap((r) => [r.right + 9, r.left - width - 9]),
          ]) {
            if (x < low || x > high || line.right < x || line.left > x + width) continue
            const covers = nearby.some((r) => r.left <= x + width + 3 && r.right >= x - 3)
            const score = (covers ? 1000 : 0) + (above ? 0 : width / 3) + Math.abs(x - originalX)
            if (score < best) {
              best = score
              left = x
              top = y
              side = above ? 'above' : 'below'
              tip = Math.min(
                width - 18,
                Math.max(18, Math.min(line.right, Math.max(line.left, x + width / 2)) - x),
              )
            }
          }
        }
        if (!side) top = first.top > innerHeight / 2 ? first.top - height - gap : first.bottom + gap
        el.style.setProperty('--tip', tip + 'px')
      }
      if (side) el.dataset.side = side
      else delete el.dataset.side
      el.style.left =
        Math.round(Math.max(margin, Math.min(left, innerWidth - width - margin))) + 'px'
      el.style.top =
        Math.round(Math.max(minTop, Math.min(top, innerHeight - height - margin))) + 'px'
    }
    const article = document.querySelector('article.article')
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    if (article) observer.observe(article)
    const scroll = () => {
      if (!writing && !busy && !comparing && pane?.scrollTop !== openedAt) close()
      else place()
    }
    pane?.addEventListener('scroll', scroll, { passive: true })
    // An occluded WebKit window can defer ResizeObserver. The explicit toggle
    // event also covers expanding the original excerpt in a background window.
    el.addEventListener('toggle', place, true)
    document.addEventListener('visibilitychange', place)
    window.addEventListener('resize', place)
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!busy) cancel()
      } else if (writing && e.target === field.current) {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault()
          if (!stale) confirm()
        }
        e.stopPropagation()
      } else if (
        e.key === 'Tab' ||
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        if (e.shiftKey && e.key !== 'Tab') return
        const buttons = Array.from(
          el.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, details > summary'),
        )
        if (!buttons.length) return
        const current = buttons.findIndex((b) => b === document.activeElement)
        const back = e.shiftKey || e.key === 'ArrowUp' || e.key === 'ArrowLeft'
        const next =
          current < 0
            ? back
              ? buttons.length - 1
              : 0
            : (current + (back ? -1 : 1) + buttons.length) % buttons.length
        e.preventDefault()
        e.stopPropagation()
        buttons[next].focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      pane?.removeEventListener('scroll', scroll)
      el.removeEventListener('toggle', place, true)
      document.removeEventListener('visibilitychange', place)
      window.removeEventListener('resize', place)
      observer.disconnect()
    }
  })
  useLayoutEffect(() => {
    if (writing && field.current) {
      field.current.focus({ preventScroll: true })
      field.current.setSelectionRange(draft.length, draft.length)
    }
  }, [writing])
  function choose(next: InkStyle) {
    if (next === 'comment') {
      if (writing) setStyle('comment')
      else compose(true)
    } else if (writing) setStyle(next)
    else if (mark?.style === next) close()
    else save(next, mark?.note || '')
  }
  const copy = () => {
    void native('copy', { text })
      .then((ok) => {
        if (!ok) notify('复制失败')
      })
      .catch(() => notify('复制失败'))
    close()
  }
  const tools = (
    <section
      ref={panel}
      className={'ink-tools' + (popup.context ? ' review-selection' : '')}
      data-writing={writing || undefined}
      data-popup
      aria-label={comparing ? '核对标注位置' : mark ? '编辑标注' : '选中文字'}
      role="dialog"
      onContextMenu={(e) => {
        if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault()
      }}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) e.preventDefault()
      }}
    >
      <div className="ink-body">
        {detached && (
          <div className="ink-lost">
            <strong>未匹配</strong>
            <span>{text}</span>
          </div>
        )}
        {relocating && target && (
          <div className="ink-comparison">
            <div>
              上次摘录{' '}
              {fromPath && (
                <span className="ink-source" title={fromPath}>
                  {fromPath}
                </span>
              )}
            </div>
            <Context value={relocating} />
            <div>新选的位置</div>
            <Context value={target} />
          </div>
        )}
        <div className="ink-actions" data-icons={!relocating || undefined}>
          {relocating ? (
            <>
              <button disabled={busy || stale} className="ink-primary" onClick={relink}>
                <Check />
                {fromPath ? '关联到本篇' : '确认位置'}
              </button>
              <button disabled={busy} onClick={retry}>
                重新选择
              </button>
              <button disabled={busy} onClick={cancel}>
                稍后
              </button>
            </>
          ) : (
            (Object.keys(styleNames) as InkStyle[]).map((key, index) => (
              <button
                key={key}
                className={'ink-action ink-set-' + key}
                title={
                  (key === 'comment' && mark?.note && !writing ? '编辑批注' : styleNames[key]) +
                  (windows ? '  Ctrl+' : '  ⌘') +
                  (index + 1)
                }
                aria-keyshortcuts={(windows ? 'Control+' : 'Meta+') + (index + 1)}
                aria-label={
                  key === 'comment' && mark?.note && !writing ? '编辑批注' : styleNames[key]
                }
                aria-pressed={(writing ? style : mark?.style) === key}
                disabled={busy || stale || !!popup.issue}
                onClick={() => choose(key)}
              >
                <InkIcon style={key} />
              </button>
            ))
          )}
          {!writing && !relocating && (
            <>
              <i aria-hidden="true" />
              <button
                title={windows ? '复制文字  Ctrl+C' : '复制文字  ⌘ C'}
                aria-label="复制文字"
                aria-keyshortcuts={windows ? 'Control+C' : 'Meta+C'}
                onClick={copy}
              >
                <Copy />
              </button>
              {remember && (
                <button
                  title={'添加到复习  ' + shiftShortcut('N')}
                  aria-label="添加到复习"
                  aria-keyshortcuts={windows ? 'Control+Shift+N' : 'Shift+Meta+N'}
                  className="remember-selection"
                  onClick={() => {
                    close()
                    remember(text, mark?.note)
                  }}
                >
                  <ListPlus />
                </button>
              )}
              {mark && !detached && (
                <button title="重新定位" aria-label="重新定位" onClick={relink} disabled={busy}>
                  <ScanText />
                </button>
              )}
              {mark && (
                <button
                  title="删除标注"
                  aria-label="删除标注"
                  className="ink-remove"
                  disabled={busy}
                  onClick={remove}
                >
                  <Trash2 />
                </button>
              )}
            </>
          )}
          {!relocating && (writing || detached) && (
            <button title="取消" aria-label="取消" disabled={busy} onClick={cancel}>
              <X />
            </button>
          )}
        </div>
        {!writing && mark?.note && (
          <button className="ink-comment-text" onClick={() => compose(true)} title="编辑批注">
            {mark.note}
          </button>
        )}
        {writing && (
          <div className="ink-writer">
            <div className="ink-writing-quote" title={text}>
              {text}
            </div>
            <textarea
              ref={field}
              rows={3}
              aria-label="批注内容"
              maxLength={8192}
              spellCheck={false}
              placeholder="写下你的想法…"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                if (e.target.value && e.target.value !== mark?.note)
                  drafts.set(identity, e.target.value)
                else drafts.delete(identity)
              }}
            />
            <div>
              <span>
                {stale ? '笔记已更新，草稿已保留' : windows ? 'Ctrl+Enter 保存' : '⌘ ↵ 保存'}
              </span>
              {stale ? (
                <button onClick={() => reselect(draft)}>重新选择原文</button>
              ) : (
                <button
                  className="ink-primary"
                  disabled={busy || (!draft.trim() && style === 'comment')}
                  onClick={confirm}
                >
                  保存批注
                </button>
              )}
            </div>
          </div>
        )}
        {changed && (
          <details className="ink-before">
            <summary>查看标注时的原文</summary>
            <p>{mark.original}</p>
          </details>
        )}
        {!writing && detached && (
          <div className="ink-location">
            <span>未找到对应文字</span>
            <button onClick={relink} disabled={busy}>
              <ScanText />
              重新定位
            </button>
          </div>
        )}
        {(error || popup.issue) && (
          <p className="ink-error" role="alert">
            {error || popup.issue}
          </p>
        )}
      </div>
    </section>
  )
  return slot ? createPortal(tools, slot) : tools
}
