import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { AnnotationLayer, SelectionLayer, markAt } from './AnnotationLayer'
import { ScanText, Redo2, Undo2, X } from 'lucide-react'
import { native } from './model'
import { navigateReading } from './Reader'
import { windows } from './platform'
import type { Annotation, InkStyle } from './annotationCore'
import {
  ownerOf,
  missingPlacements,
  newAnnotation,
  paint,
  selectTarget,
  snapshots,
  type Placement,
  type SelectionTarget,
} from './annotationDom'
import { AnnotationTools, MarginNotes, type ToolTarget } from './AnnotationTools'
import type { AnnotationPanel } from './AnnotationPanel'

export const supportsAnnotations = window.paperAnnotations === true
type HistoryState = { undo: boolean; redo: boolean }
const noHistory: HistoryState = { undo: false, redo: false }
const commands = ['highlight', 'underline', 'wave', 'comment']
function editing() {
  const focus = document.activeElement
  return !!(
    focus?.matches('input,textarea,select,iframe') ||
    (focus instanceof HTMLElement && focus.isContentEditable) ||
    document.querySelector('dialog:modal,.ink-writer')
  )
}

type Props = {
  id: string
  path: string
  paused: boolean
  panel: (value?: AnnotationPanel) => void
  notify: (text: string, duration?: number) => void
  refresh: () => void
  dismiss: () => void
  remember?: (text: string, comment?: string) => void
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const articleFor = (path: string) => {
  const article = document.querySelector<HTMLElement>('article.article[data-ready]')
  return article?.dataset.page === path ? article : undefined
}

export function Annotations({
  id,
  path,
  paused,
  panel,
  notify,
  refresh,
  dismiss,
  remember,
}: Props) {
  const [article, attach] = useState<HTMLElement>()
  const [entries, showEntries] = useState<Placement[]>([])
  const [error, fail] = useState('')
  const [loadError, unavailable] = useState('')
  const [showing, tab] = useState(false)
  const [busy, wait] = useState(false)
  const [popup, present] = useState<ToolTarget>()
  const [moving, relocate] = useState<Placement>()
  const relocating = moving?.item
  const [resume, setResume] = useState<string>()
  const [history, setHistory] = useState<HistoryState>(noHistory)
  const [feedback, offer] = useState<{ text: string; action: 'undo' | 'redo' }>()
  const [stale, outdated] = useState(false)
  const alive = useRef(true)
  const saving = useRef(false)
  const drafts = useRef(new Map<string, string>())
  const serial = useRef(0)
  const notes = useMemo(() => entries.filter((e) => e.parts.length && e.item.note), [entries])
  const close = useCallback(() => {
    present(undefined)
    fail('')
    outdated(false)
  }, [])
  const open = useCallback((target: ToolTarget) => {
    ++serial.current
    fail('')
    outdated(false)
    present(target)
  }, [])
  const stop = useCallback(() => {
    close()
    relocate(undefined)
    setResume(undefined)
  }, [close])
  const point = useCallback(
    (entry: Placement, relink = false, clicked?: Range) => {
      if (saving.current) return
      stop()
      dismiss()
      getSelection()?.removeAllRanges()
      if (relink) {
        relocate(entry)
        return
      }
      const origin = entry.parts[0]
      // Only navigation from the list may move the document. A click on
      // a later line of a long mark must keep the reader on that line.
      if (origin && !clicked) {
        const element = ownerOf(origin)
        for (let el: HTMLElement | null = element; el; el = el.parentElement)
          if (el instanceof HTMLDetailsElement) el.open = true
        const r = origin.getClientRects()[0] || origin.getBoundingClientRect()
        const table = element.closest<HTMLElement>('table,pre')
        if (table) {
          const b = table.getBoundingClientRect()
          if (r.left < b.left || r.right > b.right) table.scrollLeft += r.left - b.left - 14
        }
        const scroller = element.closest<HTMLElement>('.scroller')
        if (scroller && (r.top < 72 || r.bottom > innerHeight - 40))
          navigateReading(scroller, () => {
            scroller.scrollTop += r.top - innerHeight * 0.38
          })
      }
      open({ entry, range: clicked, text: entry.item.quote })
    },
    [dismiss, open, stop],
  )

  const write = useCallback(
    async (mode: string, item: Annotation, params?: Record<string, unknown>) => {
      const raw = await native<string>('annotationSave', {
        id,
        path,
        mode,
        item: JSON.stringify(item),
        ...params,
      })
      return JSON.parse(raw) as Annotation
    },
    [id, path],
  )
  const pending = useCallback(async () => {
    const records = await native<{ path: string; item: string }[]>('annotationPending', {
      id,
      path,
    })
    return missingPlacements(records)
  }, [id, path])
  useLayoutEffect(() => {
    alive.current = true
    let turn = 0
    const load = async () => {
      const el = articleFor(path)
      if (!el || !snapshots.has(el)) return
      const current = ++turn
      attach(el)
      try {
        const [list, state] = await Promise.all([
          native<string[]>('annotationLoad', { id, path }),
          native<HistoryState>('annotationHistory', { id, path, mode: 'state' }),
        ])
        if (current !== turn || !el.isConnected) return
        if (state && typeof state === 'object') setHistory(state)
        unavailable('')
        const next = paint(
          el,
          list.map((s) => JSON.parse(s) as Annotation),
        )
        showEntries(next)
      } catch (e) {
        if (current !== turn) return
        unavailable(message(e))
        notify('标注暂时无法读取。' + message(e))
      }
    }
    document.addEventListener('paper-ready', load)
    document.addEventListener('paper-ink-refresh', load)
    void load()
    return () => {
      alive.current = false
      ++turn
      panel(undefined)
      document.removeEventListener('paper-ready', load)
      document.removeEventListener('paper-ink-refresh', load)
    }
  }, [id, path, panel, notify])

  useLayoutEffect(() => {
    if (!popup || busy) return
    if (popup.target && article && snapshots.get(article) !== popup.target.snapshot) {
      outdated(true)
      fail('笔记已更新，请重新选择要标注的文字。')
    }
    if (popup.entry) {
      const updated = entries.find((e) => e.item.id === popup.entry?.item.id)
      if (updated && updated !== popup.entry && updated.item.revision === popup.entry.item.revision)
        present({ ...popup, entry: updated, text: updated.item.quote })
    }
  }, [entries, popup, busy, article])

  const back = useCallback(
    async (mode: 'undo' | 'redo') => {
      if (!article || saving.current || !history[mode]) return
      saving.current = true
      wait(true)
      try {
        const state = await native<HistoryState>('annotationHistory', { id, path, mode })
        if (!alive.current) return
        setHistory(state)
        stop()
        getSelection()?.removeAllRanges()
        offer({
          text: mode === 'undo' ? '已撤销标注操作' : '已重做标注操作',
          action: mode === 'undo' ? 'redo' : 'undo',
        })
        article.dispatchEvent(new Event('paper-ink-refresh', { bubbles: true }))
      } catch (e) {
        if (alive.current) {
          notify(message(e))
          article.dispatchEvent(new Event('paper-ink-refresh', { bubbles: true }))
        }
      } finally {
        saving.current = false
        if (alive.current) wait(false)
      }
    },
    [article, id, path, history, stop, notify],
  )
  const discard = useCallback(
    async (entry: Placement) => {
      if (!article || saving.current) return
      saving.current = true
      wait(true)
      try {
        await write('remove', entry.item, entry.fromPath ? { from: entry.fromPath } : {})
        if (!alive.current) return
        drafts.current.delete(entry.item.id)
        stop()
        offer({ text: '已丢弃标注', action: 'undo' })
        article.dispatchEvent(new Event('paper-ink-refresh', { bubbles: true }))
      } catch (e) {
        if (alive.current) notify(message(e))
      } finally {
        saving.current = false
        if (alive.current) wait(false)
      }
    },
    [article, stop, notify, write],
  )

  useLayoutEffect(() => {
    const current = popup?.entry?.item.id ?? relocating?.id
    panel({
      entries,
      showing,
      show: tab,
      open: point,
      pending,
      current,
      error: loadError,
      history,
      back,
      discard,
      busy,
    })
  }, [
    entries,
    showing,
    point,
    panel,
    popup,
    loadError,
    pending,
    relocating,
    history,
    back,
    discard,
    busy,
  ])
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => offer(undefined), 4200)
    return () => clearTimeout(timer)
  }, [feedback])

  useLayoutEffect(() => {
    let last: boolean | undefined
    let composing = false
    const sync = () => {
      const typing = paused || composing || editing()
      if (last === typing) return
      last = typing
      void native('inkControls', {
        id,
        editing: typing,
        undo: history.undo,
        redo: history.redo,
      }).catch(() => {})
    }
    const start = () => {
      composing = true
      sync()
    }
    const end = () => {
      composing = false
      sync()
    }
    const blur = () => {
      composing = false
      sync()
    }
    document.addEventListener('focusin', sync, true)
    document.addEventListener('focusout', blur, true)
    document.addEventListener('compositionstart', start, true)
    document.addEventListener('compositionend', end, true)
    sync()
    return () => {
      document.removeEventListener('focusin', sync, true)
      document.removeEventListener('focusout', blur, true)
      document.removeEventListener('compositionstart', start, true)
      document.removeEventListener('compositionend', end, true)
    }
  }, [id, paused, history, popup])
  useLayoutEffect(
    () => () => {
      void native('inkControls', { id, editing: false, undo: false, redo: false }).catch(() => {})
    },
    [id, path],
  )

  useLayoutEffect(() => {
    if (paused) {
      stop()
      return
    }
    if (!article) return
    const selected = (context = false) => {
      const selection = getSelection()
      if (
        !selection ||
        !selection.rangeCount ||
        selection.isCollapsed ||
        saving.current ||
        document.querySelector('dialog:modal')
      )
        return false
      const range = selection.getRangeAt(0).cloneRange()
      if (!article.contains(range.commonAncestorContainer)) return false
      const text = range.toString().trim()
      if (!text) return false
      const matching = entries.find((e) => {
        if (!e.parts.length) return false
        const first = e.parts[0]
        const end = e.parts[e.parts.length - 1]
        if (
          range.compareBoundaryPoints(Range.END_TO_START, end) >= 0 ||
          range.compareBoundaryPoints(Range.START_TO_END, first) <= 0
        )
          return false
        const selected = first.cloneRange()
        if (end !== first) selected.setEnd(end.endContainer, end.endOffset)
        return selected.toString().trim() === text
      })
      if (matching && !relocating) {
        open({ entry: matching, context, text })
        return true
      }
      let target: SelectionTarget
      try {
        target = selectTarget(article, range)
      } catch (e) {
        if (relocating || resume !== undefined) {
          notify(message(e))
          return true
        }
        if (context) {
          open({ range, context, issue: message(e), text })
          return true
        }
        const container = range.commonAncestorContainer
        const el = container instanceof Element ? container : container.parentElement
        if (el?.closest('pre,code,.demo-slot,.diagram,.katex')) return false
        open({ range, issue: message(e), text })
        return true
      }
      dismiss()
      open({ target, text: target.quote, context, draft: resume })
      if (resume !== undefined) setResume(undefined)
      return true
    }
    const down = (e: PointerEvent) => {
      if (saving.current || (e.target as Element).closest('.ink-tools,.ink-banner')) return
      close()
    }
    const context = (e: MouseEvent) => {
      const el = e.target as Element
      if (!article.contains(el) || el.closest('.demo-slot') || !selected(true)) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    let timer = 0
    const selectionEnd = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof MouseEvent && (e.button !== 0 || e.ctrlKey)) return
      if (e instanceof KeyboardEvent && !e.shiftKey) return
      const el = e.target as Element
      if (!article.contains(el) && !el.matches('.scroller')) return
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        selected()
      }, 0)
    }
    const click = (e: MouseEvent) => {
      if (
        saving.current ||
        relocating ||
        e.ctrlKey ||
        e.button !== 0 ||
        getSelection()?.toString().trim()
      )
        return
      if ((e.target as Element).closest('button, a, input, summary, .diagram, .demo-slot')) return
      const match = markAt(entries, e)
      if (match) point(match.entry, false, match.range)
    }
    function command(action: string) {
      if (saving.current || editing()) return
      if (action === 'undo' || action === 'redo') {
        void back(action)
        return
      }
      if (!commands.includes(action) || relocating) return
      const button = () =>
        document.querySelector<HTMLButtonElement>('.ink-tools .ink-set-' + action)
      if (!button()) {
        clearTimeout(timer)
        flushSync(() => {
          selected()
        })
      }
      const control = button()
      if (control) control.click()
      else notify('先选中要标注的文字。', 1500)
    }
    const run = (e: Event) => command((e as CustomEvent<string>).detail)
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape' && (relocating || resume !== undefined)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        stop()
        return
      }
      if (e.altKey || (windows ? !e.ctrlKey || e.metaKey : !e.metaKey || e.ctrlKey) || editing()) return
      const key = e.key.toLowerCase()
      const action =
        windows && key === 'y' && !e.shiftKey
          ? 'redo'
          : key === 'z'
            ? e.shiftKey
              ? 'redo'
              : 'undo'
            : !e.shiftKey && /^[1-4]$/.test(key)
              ? commands[Number(key) - 1]
              : ''
      if (!action) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) command(action)
    }
    document.addEventListener('paper-ink-command', run)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('contextmenu', context, true)
    document.addEventListener('mouseup', selectionEnd)
    document.addEventListener('keyup', selectionEnd)
    document.addEventListener('keydown', key, true)
    article.addEventListener('click', click)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('paper-ink-command', run)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('contextmenu', context, true)
      document.removeEventListener('mouseup', selectionEnd)
      document.removeEventListener('keyup', selectionEnd)
      document.removeEventListener('keydown', key, true)
      article.removeEventListener('click', click)
    }
  }, [
    paused,
    article,
    entries,
    dismiss,
    notify,
    open,
    close,
    point,
    stop,
    relocating,
    resume,
    back,
  ])

  async function save(
    mode: 'create' | 'edit' | 'remove' | 'relink',
    item: Annotation,
    target?: SelectionTarget,
  ) {
    if (!article || saving.current) return
    saving.current = true
    wait(true)
    fail('')
    try {
      if (target && (snapshots.get(article) !== target.snapshot || !target.block.isConnected))
        throw new Error('笔记已更新，请重新选择原文。')
      await write(
        mode,
        item,
        target
          ? {
              source: target.snapshot.source,
              ...(moving?.fromPath ? { from: moving.fromPath } : {}),
            }
          : undefined,
      )
      if (!alive.current) return
      drafts.current.delete(popup?.entry?.item.id || popup?.text || '')
      stop()
      getSelection()?.removeAllRanges()
      // The mark itself confirms a normal save. Reserve a toast for less
      // visible operations so it doesn't cover the next passage to select.
      offer(
        mode === 'create' || mode === 'edit'
          ? undefined
          : {
              text: mode === 'remove' ? '已删除标注' : '已重新定位',
              action: 'undo',
            },
      )
      article.dispatchEvent(new Event('paper-ink-refresh', { bubbles: true }))
    } catch (e) {
      if (!alive.current) return
      if (popup) fail(message(e))
      else notify(message(e))
      if (target && /刷新|已更新/.test(message(e))) {
        outdated(true)
        refresh()
      }
    } finally {
      saving.current = false
      if (alive.current) wait(false)
    }
  }

  if (paused || !article) return null
  return (
    <>
      {!!entries.length && (
        <AnnotationLayer article={article} entries={entries} active={popup?.entry?.item.id} />
      )}
      <SelectionLayer article={article} preview={stale ? undefined : popup?.target?.range} />
      {!!notes.length && (
        <MarginNotes
          article={article}
          entries={notes}
          open={(entry) => point(entry, false, entry.parts[0])}
        />
      )}
      {popup && (
        <AnnotationTools
          key={serial.current}
          popup={popup}
          drafts={drafts.current}
          stale={stale}
          busy={busy}
          error={error}
          relocating={relocating}
          fromPath={moving?.fromPath}
          close={relocating ? stop : close}
          retry={() => {
            getSelection()?.removeAllRanges()
            close()
          }}
          notify={notify}
          remember={remember}
          reselect={(draft) => {
            close()
            setResume(draft)
          }}
          save={(style: InkStyle, note: string) => {
            const { entry, target } = popup
            if (loadError || popup.issue) {
              fail(loadError || popup.issue || '')
              return
            }
            if (entry) void save('edit', { ...entry.item, style, note })
            else if (target) void save('create', { ...newAnnotation(target), style, note }, target)
          }}
          remove={() => {
            if (popup.entry) void save('remove', popup.entry.item)
          }}
          relink={() => {
            if (popup.entry) point(popup.entry, true)
            else if (relocating && popup.target) {
              const { quote, prefix, suffix, section, location } = popup.target
              void save(
                'relink',
                { ...relocating, quote, prefix, suffix, section, manual: true, location },
                popup.target,
              )
            }
          }}
        />
      )}
      {(relocating || resume !== undefined) && !popup && (
        <div className="ink-banner" data-popup role="status">
          <ScanText />
          <span>{relocating ? '请在正文中选取新的位置' : '请重新选择要批注的文字'}</span>
          {relocating && <small>{relocating.quote}</small>}
          <button onClick={stop}>取消</button>
        </div>
      )}
      {feedback && !popup && !relocating && resume === undefined && (
        <div className="ink-banner" data-popup role="status">
          <span>{feedback.text}</span>
          <button
            onClick={() => void back(feedback.action)}
            disabled={busy || !history[feedback.action]}
          >
            {feedback.action === 'undo' ? (
              <>
                <Undo2 />
                撤销
              </>
            ) : (
              <>
                <Redo2 />
                重做
              </>
            )}
          </button>
          <button onClick={() => offer(undefined)} aria-label="关闭">
            <X />
          </button>
        </div>
      )}
    </>
  )
}
