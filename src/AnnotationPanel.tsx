import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSearchInput } from './useSearchInput'
import { windows } from './platform'
import {
  Search,
  Undo2,
  Redo2,
  Trash2,
  X,
  FolderSearch,
  ArrowLeft,
  Highlighter,
  MessageSquareText,
  ScanText,
  Underline,
} from 'lucide-react'
import type { Placement } from './annotationDom'
import type { InkStyle } from './annotationCore'

export const styleNames = {
  highlight: '高亮',
  underline: '下划线',
  wave: '波浪线',
  comment: '批注',
}
export function InkIcon({ style }: { style: InkStyle }) {
  if (style === 'wave')
    return (
      <svg
        className="lucide ink-icon ink-wave"
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 15 11.4 3.5a.65.65 0 0 1 1.2 0L18 15M8 11h8" />
        <path d="M3 20q2.25-2.6 4.5 0t4.5 0 4.5 0 4.5 0" />
      </svg>
    )
  const Icon = {
    highlight: Highlighter,
    underline: Underline,
    comment: MessageSquareText,
  }[style]
  return <Icon aria-hidden="true" className={'ink-icon ink-' + style} />
}

export interface AnnotationPanel {
  entries: Placement[]
  history: { undo: boolean; redo: boolean }
  busy: boolean
  back: (mode: 'undo' | 'redo') => void
  discard: (entry: Placement) => void
  current?: string
  showing: boolean
  error: string
  show: (on: boolean) => void
  pending: () => Promise<Placement[]>
  open: (entry: Placement, relink?: boolean) => void
}
export function AnnotationTabs({ panel }: { panel: AnnotationPanel }) {
  return (
    <div className="ink-tabs" role="group" aria-label="本页导航">
      <button aria-pressed={!panel.showing} onClick={() => panel.show(false)}>
        目录
      </button>
      <button aria-pressed={panel.showing} onClick={() => panel.show(true)} title="本页标注与批注">
        批注
        {panel.entries.length > 0 && <small>{panel.entries.length}</small>}
      </button>
    </div>
  )
}

export function AnnotationList({
  panel,
  close,
  notify,
}: {
  panel: AnnotationPanel
  close?: () => void
  notify: (s: string) => void
}) {
  const [orphans, setOrphans] = useState<Placement[]>([])
  const [library, seeLibrary] = useState(false)
  const [commentsOnly, filterNotes] = useState(false)
  const { field, handlers, text, setText } = useSearchInput()
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const holder = list.current
    const active = holder?.querySelector<HTMLElement>('.ink-row[data-active=true]')
    if (!holder || !active) return
    const area = holder.getBoundingClientRect(),
      box = active.getBoundingClientRect()
    if (box.top < area.top || box.bottom > area.bottom)
      holder.scrollTop += box.top - area.top - Math.max(0, (area.height - box.height) / 2)
  }, [panel.current])
  // No library-wide query on page turns unless the annotations pane is open.
  useEffect(() => {
    let cancelled = false
    const local = new Set(panel.entries.map((entry) => entry.item.id))
    panel
      .pending()
      .then((records) => {
        if (cancelled) return
        const missing = records.filter(({ item }) => !local.has(item.id))
        setOrphans(missing)
        if (!missing.length) seeLibrary(false)
      })
      .catch(() => {
        if (!cancelled) {
          setOrphans([])
          seeLibrary(false)
          notify('暂时无法读取本库待找回的标注。')
        }
      })
    return () => {
      cancelled = true
    }
  }, [panel.pending, panel.entries, notify])
  const query = text.trim().toLocaleLowerCase()
  const here = library ? orphans : panel.entries
  const filtered = here.filter(({ item, fromPath }) => {
    if (!library && commentsOnly && !item.note) return false
    return (
      !query ||
      [item.quote, item.note, item.section, fromPath].some((value) =>
        value?.toLocaleLowerCase().includes(query),
      )
    )
  })
  const pending = filtered.filter((e) => !e.parts.length)
  const positioned = filtered.filter((e) => e.parts.length)
  function switchScope(all: boolean) {
    seeLibrary(all)
    filterNotes(false)
    setText('')
  }
  function entryView(entry: Placement) {
    const { item } = entry
    const go = (relink = false) => {
      close?.()
      panel.open(entry, relink)
    }
    const quote = item.quote
    const preview = quote.length > 360 ? quote.slice(0, 360) + '…' : quote
    const stale = !entry.parts.length
    return (
      <div
        key={item.id}
        data-type={item.style}
        data-active={panel.current === item.id}
        className="ink-row"
      >
        <button onClick={() => go(!!entry.fromPath)} className="ink-item">
          <span className="ink-label">
            <InkIcon style={item.style} />
            {styleNames[item.style]}
            {item.section && <span className="ink-section truncate">{item.section}</span>}
          </span>
          {entry.fromPath && (
            <span className="ink-source" title={entry.fromPath}>
              {entry.fromPath}
            </span>
          )}
          <span className="ink-excerpt">
            {preview.includes('\t') ? preview.replace(/\t/g, ' · ') : preview.replace(/\n/g, ' ')}
          </span>
          {item.note && (
            <span className="ink-summary">
              <span>{item.note}</span>
            </span>
          )}
        </button>
        {stale && (
          <div className="ink-repairs">
            <button className="ink-relink" onClick={() => go(true)}>
              <ScanText />
              {entry.fromPath ? '在本篇选取' : '重新定位'}
            </button>
            <button
              className="ink-discard"
              disabled={panel.busy}
              title="丢弃这条标注，可撤销"
              onClick={() => panel.discard(entry)}
            >
              <Trash2 />
              丢弃
            </button>
          </div>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="ink-compare-slot" />
      {library && (
        <button className="ink-library-back" onClick={() => switchScope(false)}>
          <ArrowLeft /> 返回本页批注
        </button>
      )}
      {(!!here.length || panel.history.undo || panel.history.redo || !!text) && (
        <div className="ink-controls">
          {!library && (
            <div className="ink-filter" role="group" aria-label="筛选标注">
              <button aria-pressed={!commentsOnly} onClick={() => filterNotes(false)}>
                全部
              </button>
              <button aria-pressed={commentsOnly} onClick={() => filterNotes(true)}>
                有批注
              </button>
            </div>
          )}
          <div className="ink-history">
            <button
              title={windows ? '撤销标注  Ctrl+Z' : '撤销标注  ⌘Z'}
              aria-keyshortcuts={windows ? 'Control+Z' : 'Meta+Z'}
              aria-label="撤销标注"
              disabled={panel.busy || !panel.history.undo}
              onClick={() => panel.back('undo')}
            >
              <Undo2 />
            </button>
            <button
              title={windows ? '重做标注  Ctrl+Y' : '重做标注  ⇧⌘Z'}
              aria-keyshortcuts={windows ? 'Control+Y Control+Shift+Z' : 'Shift+Meta+Z'}
              aria-label="重做标注"
              disabled={panel.busy || !panel.history.redo}
              onClick={() => panel.back('redo')}
            >
              <Redo2 />
            </button>
          </div>
        </div>
      )}
      {(here.length >= 6 || !!text) && (
        <div className="ink-search">
          <Search />
          <input
            ref={field}
            {...handlers}
            aria-label="搜索摘录或批注"
            placeholder="搜索摘录或批注"
            spellCheck={false}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && text && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.stopPropagation()
                setText('')
              }
            }}
          />
          {text && (
            <button
              aria-label="清空标注搜索"
              onClick={() => {
                setText('')
                field.current?.focus({ preventScroll: true })
              }}
            >
              <X />
            </button>
          )}
        </div>
      )}
      <div
        ref={list}
        key={library ? 'orphans' : 'here'}
        className="ink-list"
        data-comments={commentsOnly || undefined}
        aria-label={library ? '本库待找回' : '本页标注'}
      >
        {panel.error ? (
          <p className="ink-empty" role="alert">
            {panel.error}
          </p>
        ) : (query || commentsOnly) && !filtered.length ? (
          <div className="ink-empty">
            <b>{query ? '没有匹配的标注' : '还没有写批注'}</b>
            <button
              onClick={() => {
                filterNotes(false)
                setText('')
              }}
            >
              显示全部
            </button>
          </div>
        ) : library ? (
          <>
            <p className="ink-recovery-info">
              原文件已移走。可以在本篇重新选择文字，或丢弃不需要的标注。
            </p>
            {filtered.map(entryView)}
          </>
        ) : !here.length ? (
          <div className="ink-empty">
            <Highlighter />
            <b>还没有标注</b>
            <span>选中文字，高亮、划线或写批注。</span>
          </div>
        ) : (
          <>
            {positioned.map(entryView)}
            {!!pending.length && (
              <>
                <div className="ink-group">未匹配 · {pending.length}</div>
                {pending.map(entryView)}
              </>
            )}
          </>
        )}
      </div>
      {!!orphans.length && !library && (
        <button className="ink-library" onClick={() => switchScope(true)}>
          <FolderSearch />
          本库待找回 <strong>{orphans.length}</strong>
        </button>
      )}
    </>
  )
}
