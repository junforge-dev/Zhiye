import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Folder,
  Code,
  LocateFixed,
  Check,
  ChevronRight,
  FileText,
  FolderOpen,
  Link2,
  Search,
  Unlink,
  X,
} from 'lucide-react'
import { matchingPaths, toggleFolder, visibleRows } from './noteTree'
import { ancestors, baseName, isHTML, normalized, type Index, type FileEntry } from './model'
import { type NoteLink } from './review'
import { useSearchInput } from './useSearchInput'

export type Notebook = {
  key?: string
  name: string
  index: Index
  expanded: ReadonlySet<string>
  active: string
}
export function noteTitle(path: string) {
  return baseName(path).replace(/\.(md|markdown|mdown|mkd|html?)$/i, '')
}
export function visibleLink(book: Notebook, link?: NoteLink) {
  if (!link || !book.key || link.library !== book.key) return
  return book.index.byPath.get(link.path)?.path
}
export function NoteChoice({
  book,
  link,
  choose,
  clear,
}: {
  book: Notebook
  link?: NoteLink
  choose: () => void
  clear: () => void
}) {
  const found = visibleLink(book, link)
  const detail =
    link &&
    (link.library !== book.key
      ? '来自其他笔记库'
      : !found
        ? '原笔记已移动、隐藏或删除'
        : link.path.includes('/')
          ? link.path.slice(0, link.path.lastIndexOf('/'))
          : book.name)
  return (
    <div className="note-choice">
      <button
        className="pick-note"
        onClick={choose}
        title={link ? link.path + ' · 更换笔记' : '从笔记库中选择一篇笔记'}
      >
        <Link2 />
        {link ? (
          <span className="chosen-name">
            <span className="truncate">{baseName(link.path)}</span>
            <small className="truncate path-end">
              <bdi>{detail}</bdi>
            </small>
          </span>
        ) : (
          <>
            <span>选择笔记</span>
            <small>可选</small>
          </>
        )}
        <span className="stretch" />
        {link && <span className="change-label">更换</span>}
        <ChevronRight />
      </button>
      {link && (
        <button className="unlink-note" onClick={clear} aria-label="解除关联" title="解除关联">
          <Unlink />
        </button>
      )}
    </div>
  )
}

export function NotePicker({
  book,
  selected,
  pick,
  cancel,
  chooseLibrary,
}: {
  book: Notebook
  selected?: NoteLink
  pick: (link: NoteLink) => void
  cancel: () => void
  chooseLibrary: () => void
}) {
  const { field, text, setText, handlers } = useSearchInput()
  const term = useDeferredValue(normalized(text.trim()))
  const list = useRef<HTMLDivElement>(null)
  const current = book.index.byPath.get(book.active)?.path
  const chosen = visibleLink(book, selected)
  const initial = chosen || current || ''
  // Start from a snapshot. Browsing this dialog never moves the reading sidebar.
  const [open, setOpen] = useState(() => new Set([...book.expanded, ...ancestors(initial)]))
  const [cursor, setCursor] = useState(initial)
  const matches = useMemo(() => matchingPaths(book.index.roots, term), [book.index, term])
  const [search, setSearch] = useState<{ term: string; open?: Set<string>; cursor?: string }>({
    term: '',
  })
  const filter = matches && term === search.term ? search : undefined
  const expanded = matches ? filter?.open || matches.paths : open
  const rows = useMemo(
    () => visibleRows(book.index.roots, expanded, matches?.paths),
    [book.index, expanded, matches],
  )
  const target = matches ? filter?.cursor : cursor
  const index = useMemo(() => {
    const found = target ? rows.findIndex((row) => row.path === target) : -1
    return found !== -1
      ? found
      : matches
        ? Math.max(
            0,
            rows.findIndex((row) => !row.children),
          )
        : 0
  }, [rows, target, matches])

  // Even very large notebooks render only the visible rows and a small buffer.
  const [frame, measure] = useState({ unit: 38, height: 360, top: 0 })
  useLayoutEffect(() => {
    const el = list.current!
    function update() {
      const unit = parseFloat(getComputedStyle(el).fontSize) * 2.54
      const height = el.clientHeight,
        top = el.scrollTop
      measure((prev) =>
        prev.unit === unit && prev.height === height && prev.top === top
          ? prev
          : { unit, height, top },
      )
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    update()
    field.current?.focus()
    return () => observer.disconnect()
  }, [field])
  const { unit, height, top } = frame
  const start = Math.max(0, Math.min(rows.length - 1, Math.floor(top / unit) - 6))
  const end = Math.min(rows.length, start + Math.ceil(height / unit) + 14)
  const activeID = index >= start && index < end ? 'choice-' + index : undefined
  const normalTop = useRef(0)
  const wasSearching = useRef(false)
  const locating = useRef(false)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    const el = list.current!
    if (wasSearching.current && !matches && !locating.current) {
      el.scrollTop = normalTop.current
    } else if (!mounted.current || locating.current) {
      el.scrollTop = index * unit > height - unit ? Math.max(0, index * unit - height * 0.45) : 0
    } else if (matches && term !== search.term) {
      el.scrollTop = 0
    } else if (index * unit < el.scrollTop) el.scrollTop = index * unit
    else if ((index + 1) * unit > el.scrollTop + height) el.scrollTop = (index + 1) * unit - height
    mounted.current = true
    locating.current = false
    wasSearching.current = !!matches
    measure((prev) => (prev.top === el.scrollTop ? prev : { ...prev, top: el.scrollTop }))
  }, [index, unit, height, term, matches])
  useLayoutEffect(() => {
    if (search.term !== term) setSearch({ term })
  }, [term, search.term])

  function move(row: FileEntry, toggle = false) {
    if (matches)
      setSearch({
        term,
        cursor: row.path,
        open: toggle ? toggleFolder(expanded, row.path) : filter?.open,
      })
    else {
      if (toggle) setOpen((old) => toggleFolder(old, row.path))
      setCursor(row.path)
    }
  }
  function choose(row: FileEntry) {
    if (!row || normalized(text.trim()) !== term) return
    if (row.children) move(row, true)
    else if (book.key && book.index.byPath.has(row.path))
      pick({ library: book.key, path: row.path })
  }
  function locate(path: string) {
    setText('')
    const next = new Set([...open, ...ancestors(path)])
    const at = visibleRows(book.index.roots, next).findIndex((row) => row.path === path)
    const el = list.current!
    if (matches) locating.current = true
    setOpen(next)
    setCursor(path)
    if (!matches) {
      el.scrollTop = Math.max(0, at * unit - height * 0.45)
      requestAnimationFrame(() => {
        if (list.current) list.current.scrollTop = Math.max(0, at * unit - height * 0.45)
      })
    }
    field.current?.focus()
  }
  const footPath = chosen || current
  return (
    <div
      className="note-picker"
      onKeyDown={(e) => {
        const typing = e.target === field.current
        if (
          (!typing && e.target !== list.current) ||
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          e.nativeEvent.keyCode === 229 ||
          e.metaKey ||
          e.altKey ||
          e.ctrlKey ||
          !rows.length
        )
          return
        const row = rows[index]
        let n = index
        switch (e.key) {
          case 'Enter':
            e.preventDefault()
            if (!e.repeat) choose(row)
            return
          case 'ArrowUp':
            n--
            break
          case 'ArrowDown':
            n++
            break
          case 'PageUp':
            n -= Math.max(1, Math.floor(height / unit) - 1)
            break
          case 'PageDown':
            n += Math.max(1, Math.floor(height / unit) - 1)
            break
          case 'Home':
            if (typing && text) return
            n = 0
            break
          case 'End':
            if (typing && text) return
            n = rows.length - 1
            break
          case 'ArrowRight':
            if (typing && text) return
            if (!row.children) return
            if (!expanded.has(row.path)) {
              e.preventDefault()
              move(row, true)
              return
            }
            n++
            break
          case 'ArrowLeft':
            if (typing && text) return
            if (row.children && expanded.has(row.path)) {
              e.preventDefault()
              move(row, true)
              return
            }
            if (!row.depth) return
            n = rows.findIndex(
              (entry) => entry.path === row.path.slice(0, row.path.lastIndexOf('/')),
            )
            break
          default:
            return
        }
        e.preventDefault()
        move(rows[Math.min(rows.length - 1, Math.max(0, n))])
      }}
    >
      <div className="panel-head" id="review-title">
        <button aria-label="返回" onClick={cancel}>
          <ArrowLeft />
        </button>
        选择笔记
        <span className="stretch" />
        <span className="truncate picker-book" title={book.name}>
          {book.name}
        </span>
      </div>
      <label className="search">
        <Search />
        <input
          ref={field}
          {...handlers}
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索文件名或路径"
          aria-label="搜索可关联的笔记"
          aria-controls="link-results"
          aria-expanded="true"
          aria-haspopup="tree"
          aria-activedescendant={activeID}
        />
        {text && (
          <button
            aria-label="清空筛选"
            onClick={() => {
              setText('')
              field.current?.focus()
            }}
          >
            <X />
          </button>
        )}
      </label>
      <div
        ref={list}
        className="picker-results"
        role="tree"
        tabIndex={0}
        aria-label="可关联的笔记"
        id="link-results"
        aria-activedescendant={activeID}
        onScroll={(e) => {
          const value = e.currentTarget.scrollTop
          if (!matches) normalTop.current = value
          measure((prev) => (prev.top === value ? prev : { ...prev, top: value }))
        }}
      >
        <div role="none" className="picker-inner" style={{ height: unit * rows.length }}>
          {rows.slice(start, end).map((entry, i) => {
            const n = start + i
            const folder = !!entry.children,
              opened = expanded.has(entry.path)
            const marked = chosen === entry.path
            const Icon = folder ? Folder : isHTML(entry.path) ? Code : FileText
            const Arrow = opened ? ChevronDown : ChevronRight
            return (
              <button
                type="button"
                role="treeitem"
                tabIndex={-1}
                id={'choice-' + n}
                key={entry.path}
                title={entry.path}
                aria-label={entry.name}
                aria-level={entry.depth + 1}
                style={{
                  top: n * unit,
                  height: unit - 1,
                  paddingInlineStart: 0.4 + Math.min(9, entry.depth) * 1.18 + 'rem',
                }}
                aria-expanded={folder ? opened : undefined}
                aria-selected={folder ? undefined : marked}
                className={
                  (folder ? 'picker-folder' : 'picker-file') + (n === index ? ' picker-cursor' : '')
                }
                onClick={() => {
                  if (folder) list.current?.focus({ preventScroll: true })
                  choose(entry)
                }}
              >
                {folder ? <Arrow className="branch-arrow" /> : <span className="branch-arrow" />}
                <Icon className={isHTML(entry.path) && !folder ? 'html-icon' : ''} />
                <span className="truncate">{entry.name}</span>
                {entry.path === current && <small>当前笔记</small>}
                {marked && <Check aria-label="已关联" />}
              </button>
            )
          })}
        </div>
        {!rows.length && <p>{text ? '没有匹配的笔记' : '当前笔记库没有可选笔记'}</p>}
      </div>
      <div className="picker-foot">
        {!book.index.searchable.length ? (
          <button onClick={chooseLibrary}>
            <FolderOpen />
            打开笔记文件夹
          </button>
        ) : footPath ? (
          <button className="picker-locate" onClick={() => locate(footPath)}>
            <LocateFixed />
            {chosen ? '定位已关联笔记' : '定位当前笔记'}
          </button>
        ) : null}
        <span className="stretch" />
        <span aria-live="polite">
          {matches ? '找到 ' + matches.count + ' 篇' : book.index.searchable.length + ' 篇笔记'}
        </span>
        <button onClick={cancel}>取消</button>
      </div>
    </div>
  )
}
