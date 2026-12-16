import { windows, shortcut } from './platform'
import {
  useMemo,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  useDeferredValue,
  type KeyboardEvent,
  type MouseEvent,
  type CSSProperties,
} from 'react'
import {
  PanelLeft,
  ChevronDown,
  ChevronRight,
  Code,
  Folder,
  File,
  FolderOpen,
  RefreshCw,
  Search,
  ListFilter,
  Star,
  History,
  Files,
  TextSearch,
  FileSearch,
  Trash2,
  X,
} from 'lucide-react'
import type { Reading } from './reading'
import { useBodySearch, type SearchRow } from './search'
import { useSearchInput } from './useSearchInput'
import { SidebarGrip } from './Layout'
import { ancestors, isHTML, normalized, type Index, type FileEntry, type Menu } from './model'

type SideProps = {
  idx: Index
  id: string
  revision: number
  reading: Reading
  active: string
  name: string
  demo: boolean
  refreshing: boolean
  hide: boolean
  resize: (width: number) => void
  open: (path: string, match?: string) => void
  act: (action: string) => void
  toggle: (menu: Menu) => void
  context: (e: MouseEvent, item: FileEntry) => void
  contextPath?: string
}
export function Sidebar({
  idx,
  id,
  reading,
  revision,
  active,
  name,
  demo,
  refreshing,
  hide,
  resize,
  act,
  open,
  toggle,
  context,
  contextPath,
}: SideProps) {
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set([...ancestors(active), ...(demo ? ['读书笔记', '技术手记'] : [])]),
  )
  const { field, text: keyword, setText: setKeyword, handlers } = useSearchInput()
  const [view, setView] = useState<'files' | 'favorites' | 'recent'>('files')
  const [body, setBody] = useState(false)
  const query = keyword.trim()
  const searching = !!query || body
  const flat = searching || view !== 'files'
  const bodyResults = useBodySearch(id, idx, body ? query : '', revision)
  const favorites = useMemo(() => new Set(reading.favorites), [reading.favorites])
  const resetSearch = () => {
    setKeyword('')
    setBody(false)
    setCursor(-1)
  }
  const focus = () => field.current?.focus()
  useEffect(() => {
    const search = (e: Event) => setBody(Boolean((e as CustomEvent).detail))
    document.addEventListener('paper-search', search)
    return () => document.removeEventListener('paper-search', search)
  }, [])
  const term = useDeferredValue(normalized(query))
  const [cursor, setCursor] = useState(-1)
  const tree = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState({ top: 0, height: 760, unit: 40 })
  const { top, height, unit } = metrics
  const rows = useMemo<SearchRow[]>(() => {
    if (body) return bodyResults.rows
    if (term) {
      const words = term.split(/\s+/)
      return idx.searchable.filter((item) => words.every((word) => item.key.includes(word)))
    }
    if (view !== 'files') {
      const paths =
        view === 'favorites' ? reading.favorites : reading.recent.map((item) => item.path)
      return paths.flatMap((path) => idx.byPath.get(path) || [])
    }
    const list: FileEntry[] = []
    function walk(nodes: FileEntry[]) {
      for (const node of nodes) {
        list.push(node)
        if (node.children && expanded.has(node.path)) walk(node.children)
      }
    }
    walk(idx.roots)
    return list
  }, [idx, expanded, term, body, bodyResults.rows, view, reading])

  useLayoutEffect(() => {
    const node = tree.current!
    const observe = () => {
      const unit = parseFloat(getComputedStyle(node).fontSize) * (body ? 5.05 : flat ? 3.56 : 2.53)
      const height = node.clientHeight,
        top = node.scrollTop
      if (height)
        setMetrics((m) =>
          m.height === height && m.unit === unit && m.top === top ? m : { top, height, unit },
        )
    }
    const ro = new ResizeObserver(observe)
    ro.observe(node)
    observe()
    return () => ro.disconnect()
  }, [body, flat, hide])

  useLayoutEffect(() => {
    setExpanded((current) => {
      const parents = ancestors(active)
      if (parents.every((path) => current.has(path))) return current
      return new Set([...current, ...parents])
    })
    setCursor(-1)
  }, [active])
  useLayoutEffect(() => {
    if (!tree.current) return
    tree.current.scrollTop = 0
    setCursor(searching ? 0 : -1)
    setMetrics((m) => ({ ...m, top: 0 }))
  }, [term, view, body])
  function assure(index: number) {
    const node = tree.current
    if (!node || index < 0 || hide) return
    if (index * unit < node.scrollTop) node.scrollTop = index * unit
    else if ((index + 1) * unit > node.scrollTop + height)
      node.scrollTop = (index + 1) * unit - height
    if (node.scrollTop !== top) setMetrics((m) => ({ ...m, top: node.scrollTop }))
  }
  const reveal = useRef('')
  useLayoutEffect(() => {
    if (hide || flat) {
      reveal.current = ''
      return
    }
    if (active === reveal.current) return
    const index = rows.findIndex((x) => x.path === active)
    if (index >= 0) {
      assure(index)
      reveal.current = active
    }
  }, [hide, active, rows, flat, unit, height])

  function select(item: SearchRow) {
    if (!item) return
    if (item.children) {
      setExpanded((old) => {
        const next = new Set(old)
        if (next.has(item.path)) next.delete(item.path)
        else next.add(item.path)
        return next
      })
    } else {
      open(item.path, item.snippet ? query : undefined)
    }
  }
  function keys(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
    const fromSearch = e.target instanceof HTMLInputElement
    if (e.key === 'Escape' && (fromSearch || searching)) {
      e.stopPropagation()
      if (searching) resetSearch()
      else (e.target as HTMLInputElement).blur()
      return
    }
    if (e.metaKey || e.altKey || e.ctrlKey || !rows.length) return
    let index = cursor < 0 ? rows.findIndex((x) => x.path === active) : cursor
    const item = rows[index]
    switch (e.key) {
      case 'Enter':
        select(item || rows[0])
        break
      case 'ArrowDown':
        index++
        break
      case 'ArrowUp':
        index--
        break
      case 'Home':
        if (fromSearch) return
        index = 0
        break
      case 'End':
        if (fromSearch) return
        index = rows.length - 1
        break
      case 'ArrowLeft':
        if (fromSearch) return
        if (item?.children && expanded.has(item.path)) select(item)
        else if (!flat && item && item.depth > 0)
          index = rows.findIndex((x) => x.path === ancestors(item.path).at(-1))
        break
      case 'ArrowRight':
        if (fromSearch) return
        if (item?.children) {
          if (expanded.has(item.path)) index++
          else select(item)
        }
        break
      default:
        return
    }
    e.preventDefault()
    if (e.key === 'Enter' && !item?.children) return
    index = Math.max(0, Math.min(rows.length - 1, index))
    setCursor(index)
    assure(index)
  }

  const start = Math.max(0, Math.min(rows.length - 1, Math.floor(top / unit) - 7))
  const end = Math.min(rows.length, start + Math.ceil(height / unit) + 16)
  const activeRow = cursor >= start && cursor < end ? 'note-row-' + cursor : undefined

  const searchField = (
    <label className="search">
      <Search />
      <input
        id="query"
        ref={field}
        {...handlers}
        spellCheck={false}
        autoComplete="off"
        placeholder={body ? '搜索 Markdown 正文' : windows ? '搜索笔记' : '搜索文件名或路径'}
        aria-label="搜索笔记"
        title={
          body
            ? `搜索 Markdown 正文  ${shortcut('Shift+F')}`
            : `按文件名或路径搜索  ${shortcut('K')}`
        }
        aria-controls="note-tree"
        onKeyDown={keys}
      />
      {searching ? (
        <button
          aria-label="清空搜索"
          onClick={() => {
            resetSearch()
            focus()
          }}
        >
          <X />
        </button>
      ) : (
        <kbd>{shortcut('K')}</kbd>
      )}
    </label>
  )
  return (
    <aside id="files" className={hide ? 'hide' : ''} aria-label="笔记文件栏" inert={hide}>
      <div className="sidebar-top">
        {windows ? searchField : <span className="stretch" />}
        <button
          aria-label="隐藏侧边栏"
          title={`隐藏侧边栏  ${shortcut('B')}`}
          onClick={() => act('sidebar')}
        >
          <PanelLeft />
        </button>
      </div>
      {!windows && searchField}
      <div className="section-title">
        <span className="library-name truncate" title={name}>
          {name}
        </span>
        <span className="stretch" />
        <button
          className="open-folder"
          title={`打开文件夹  ${shortcut('O')}`}
          aria-label="打开文件夹"
          onClick={() => act('choose')}
        >
          <FolderOpen />
        </button>
        <button
          className="refresh-library"
          aria-label="刷新笔记库"
          aria-busy={refreshing}
          disabled={refreshing}
          title={`刷新笔记库和当前笔记  ${shortcut('R')}`}
          onClick={() => act('reload')}
        >
          <RefreshCw />
        </button>
        <button title="隐藏目录" aria-label="隐藏目录" onClick={() => toggle('filters')} data-popup>
          <ListFilter />
        </button>
      </div>
      <div className="library-views" role="group" aria-label={searching ? '搜索范围' : '笔记列表'}>
        {searching ? (
          <>
            <button
              className="search-names"
              aria-pressed={!body}
              onClick={() => {
                setBody(false)
                focus()
              }}
            >
              <FileSearch />
              文件名
            </button>
            <button
              className="search-body"
              aria-pressed={body}
              title={`搜索 Markdown 正文  ${shortcut('Shift+F')}`}
              onClick={() => {
                setBody(true)
                focus()
              }}
            >
              <TextSearch />
              正文
            </button>
          </>
        ) : (
          <>
            <button
              className="show-files"
              aria-pressed={view === 'files'}
              onClick={() => setView('files')}
            >
              <Files />
              文件
            </button>
            <button
              className="show-favorites"
              aria-pressed={view === 'favorites'}
              onClick={() => setView('favorites')}
            >
              <Star />
              收藏
            </button>
            <button
              className="show-recent"
              aria-pressed={view === 'recent'}
              onClick={() => setView('recent')}
            >
              <History />
              最近
            </button>
          </>
        )}
      </div>
      {body && bodyResults.progress && (
        <div className="search-progress" role="status">
          {bodyResults.progress}
        </div>
      )}
      <div
        ref={tree}
        className="tree"
        tabIndex={0}
        id="note-tree"
        role="tree"
        aria-activedescendant={activeRow}
        aria-label={name}
        onKeyDown={keys}
        onBlur={() => setCursor(-1)}
        onScroll={(e) => {
          const y = e.currentTarget.scrollTop
          if (Math.abs(y - top) > unit * 2) setMetrics({ ...metrics, top: y })
        }}
      >
        {!rows.length && (
          <p className="tree-empty">
            {body
              ? !query
                ? '输入关键词，搜索当前可见的 Markdown 文件'
                : bodyResults.done
                  ? '没有匹配的正文'
                  : ''
              : term
                ? '没有匹配的笔记'
                : view === 'favorites'
                  ? `还没有可见的收藏。按 ${shortcut('D')} 收藏当前笔记。`
                  : view === 'recent'
                    ? '暂无最近阅读的笔记'
                    : '暂无可见笔记'}
          </p>
        )}
        <div className="tree-inner" style={{ height: unit * rows.length }}>
          {rows.slice(start, end).map((item, i) => {
            const folder = Boolean(item.children),
              opened = expanded.has(item.path)
            const fileType = isHTML(item.path)
            const index = start + i
            const dot = folder ? -1 : item.name.lastIndexOf('.')
            const stem = dot > 0 ? item.name.slice(0, dot) : item.name
            return (
              <div
                key={item.path}
                role="treeitem"
                id={'note-row-' + index}
                aria-level={flat ? 1 : item.depth + 1}
                aria-label={flat ? item.path : item.name}
                aria-selected={active === item.path}
                aria-expanded={folder ? opened : undefined}
                className={
                  'tree-row' +
                  (flat ? ' match' : '') +
                  (item.snippet ? ' result' : '') +
                  (cursor === index ? ' focus' : '')
                }
                style={
                  {
                    top: unit * index,
                    height: unit - 1.4,
                    '--indent': Math.min(9, item.depth),
                  } as CSSProperties
                }
                title={item.path}
                data-context={contextPath === item.path || undefined}
                onClick={(e) => {
                  // WebKit sends both contextmenu and click for Control-click.
                  if (contextPath || e.button !== 0 || (!windows && e.ctrlKey)) return
                  setCursor(-1)
                  select(item)
                }}
                onContextMenu={(e) => context(e, item)}
              >
                {folder && !flat ? (
                  opened ? (
                    <ChevronDown className="disclosure" />
                  ) : (
                    <ChevronRight className="disclosure" />
                  )
                ) : (
                  !flat && <span className="disclosure" />
                )}
                {folder ? (
                  <Folder className="tree-folder" />
                ) : fileType ? (
                  <Code className="html-icon" />
                ) : (
                  <File />
                )}
                <div className="row-text">
                  <span className="entry truncate">
                    <span>{stem}</span>
                    {dot > 0 && <span className="extension">{item.name.slice(dot)}</span>}
                  </span>
                  {flat && (
                    <small className="truncate path-end">
                      <bdi>{item.path.slice(0, -item.name.length - 1) || name}</bdi>
                    </small>
                  )}
                  {item.snippet && (
                    <small className="snippet">
                      {Array.from(item.snippet.before).slice(-6).join('')}
                      <mark>{item.snippet.match}</mark>
                      {item.snippet.after}
                    </small>
                  )}
                </div>
                {favorites.has(item.path) && !body && (
                  <Star className="saved-star" fill="currentColor" aria-label="已收藏" />
                )}
              </div>
            )
          })}
        </div>
      </div>
      {!searching && view === 'recent' && reading.recent.length > 0 && (
        <button className="clear-recent" data-popup onClick={() => toggle('clearRecent')}>
          <Trash2 />
          清空最近阅读
        </button>
      )}
      {!hide && <SidebarGrip resize={resize} />}
    </aside>
  )
}
