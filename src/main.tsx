import { shortcut, windows } from './platform'
import {
  useCallback,
  useRef,
  useState,
  useEffect,
  useLayoutEffect,
  type CSSProperties,
  type MouseEvent,
} from 'react'
import { createRoot } from 'react-dom/client'
import { FileMenu, type FileTarget } from './FileMenu'
import { imageExtension } from './localLinks'
import { invalidateNotes, refreshImages } from './markdown'
import { checkpoint, loadReading, markVisit, maxFavorites, type Reading } from './reading'
import { FindPanel } from './Find'
import { Sidebar } from './Sidebar'
import {
  Toolbar,
  StylePanel,
  Outline,
  FilterPanel,
  Trust,
  ReadingPanel,
  ClearRecent,
} from './Controls'
import { Reader, NoNotes, jump, keepReadingPosition, savePlace } from './Reader'
import { useRoomForOutline, useTitlebar } from './Layout'
import {
  native,
  indexNotes,
  initialStyle,
  initialLayout,
  type Layout,
  type WindowChrome,
  normalized,
  isHTML,
  type Library,
  type ReadingStyle,
  type Page,
  type Index,
  type Menu,
  type FileEntry,
  type Heading,
} from './model'
import 'katex/dist/katex.min.css'
import './ui.css'
import './article.css'

const narrow = window.matchMedia('(max-width: 840px)')
const dark = window.matchMedia('(prefers-color-scheme: dark)')
type Vault = { data: Library; idx: Index }
type Trail = { pages: Page[]; at: number }

// Keep filtered entries for later, but never enable a command with no reachable note.
function historyTarget({ pages, at }: Trail, idx: Index | undefined, step: -1 | 1) {
  if (!idx) return -1
  for (let i = at + step; pages[i]; i += step) {
    const name = idx.names.get(normalized(pages[i].path))
    if (name && name !== pages[at]?.path) return i
  }
  return -1
}
const initial: Page = { path: '' }
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
function Paper() {
  const [vault, setVault] = useState<Vault>()
  const [page, setPage] = useState<Page>(initial)
  const [version, setVersion] = useState(0)
  const [reading, setReading] = useState<Reading>(() => loadReading())
  const records = useRef(reading)
  const scrollTimer = useRef(0)
  const [findText, setFindText] = useState('')
  const [searchRevision, refreshSearch] = useState(0)
  const [style, setStyle] = useState<ReadingStyle>(initialStyle)
  const [layout, setLayout] = useState<Layout>(initialLayout)
  const [chrome, setChrome] = useState<WindowChrome>(
    window.paperChrome || { leading: 0, height: windows ? 56 : 52 },
  )
  const [failure, setFailure] = useState('')
  const [fullScreen, setFullScreen] = useState(false)
  const [hidden, setHidden] = useState(narrow.matches)
  const [night, setNight] = useState(dark.matches)
  const [menu, setMenu] = useState<Menu>('none')
  const [ctx, setCtx] = useState<FileTarget>()
  const [extraRule, setExtraRule] = useState('')
  const [outline, setOutline] = useState<Heading[]>([])
  const [folded, setFolded] = useState(false)
  const [trusted, setTrusted] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshRequested = useRef(false)
  const delay = useRef(0)
  const trail = useRef<Trail>({ pages: [], at: -1 })
  const active = useRef<Page>(initial)
  const library = useRef<Vault | undefined>(undefined)
  const turns = useRef(0)
  const data = vault?.data
  const room = useRoomForOutline()
  const reserved =
    layout.dockOutline && room && !!page.path && !isHTML(page.path) && outline.length > 0
  const docked = reserved && !folded
  useLayoutEffect(() => {
    if (reserved && menu === 'outline') {
      setMenu('none')
      setFolded(false)
    } else if (!outline.length && menu === 'outline') setMenu('none')
  }, [reserved, menu, outline.length])
  const canGoBack = historyTarget(trail.current, vault?.idx, -1) >= 0
  const canGoForward = historyTarget(trail.current, vault?.idx, 1) >= 0
  useTitlebar(
    data?.id,
    page.path,
    menu,
    layout.fixedTitle,
    !data || hidden,
    chrome,
    canGoBack,
    canGoForward,
  )
  const notify = useCallback((s: string, duration = 3000) => {
    setNotice(s)
    clearTimeout(delay.current)
    delay.current = window.setTimeout(() => setNotice(''), duration)
  }, [])
  const close = useCallback(() => setMenu('none'), [])
  function toggle(next: Menu) {
    setExtraRule('')
    if (next === 'outline' && reserved) {
      close()
      setFolded((old) => !old)
      return
    }
    if (narrow.matches && (next === 'style' || next === 'outline')) setHidden(true)
    setMenu((prev) => (prev === next ? 'none' : next))
  }
  const storeReading = useCallback(
    (value: Reading, mode: 'update' | 'location' | 'clear' = 'update') => {
      const current = library.current
      if (!current) return
      records.current = value
      if (mode !== 'location') setReading(value)
      void native('writeReading', {
        id: current.data.id,
        state: JSON.stringify(value),
        forgetLast: mode === 'clear',
      }).catch(() => {
        if (library.current?.data.id === current.data.id)
          notify('无法保存本机阅读记录，请检查存储空间与权限')
      })
    },
    [notify],
  )
  const keepPage = useCallback(
    (persist: boolean) => {
      clearTimeout(scrollTimer.current)
      const { pages, at } = trail.current
      const here = pages[at]
      if (!here || isHTML(here.path) || here.path !== records.current.recent[0]?.path) return
      savePlace(here)
      if (here.position === undefined) return
      const [previous, ...others] = records.current.recent
      const next = checkpoint(here)
      if (JSON.stringify(previous) === JSON.stringify(next)) return
      const changed = { ...records.current, recent: [next, ...others] }
      if (persist) storeReading(changed, 'location')
      else records.current = changed
    },
    [storeReading],
  )
  const rememberScroll = useCallback(
    (position: number) => {
      const { pages, at } = trail.current
      if (!pages[at]) return
      pages[at].position = position
      clearTimeout(scrollTimer.current)
      scrollTimer.current = window.setTimeout(() => keepPage(true), 260)
    },
    [keepPage],
  )
  useEffect(() => {
    const flush = () => keepPage(true)
    window.addEventListener('blur', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(scrollTimer.current)
      window.removeEventListener('blur', flush)
      window.removeEventListener('pagehide', flush)
    }
  }, [keepPage])
  function favorite(path: string) {
    if (!path || !library.current?.idx.byPath.has(path)) return
    const { favorites } = records.current
    const saved = favorites.includes(path)
    if (!saved && favorites.length >= maxFavorites) {
      notify(`当前笔记库最多可收藏 ${maxFavorites} 篇笔记`)
      return
    }
    storeReading({
      ...records.current,
      favorites: saved ? favorites.filter((v) => v !== path) : [path, ...favorites],
    })
    notify(saved ? '已取消收藏' : '已加入收藏', 1250)
  }
  const display = useCallback(
    (next: Page, mode: 'new' | 'jump' | 'reset' = 'new') => {
      const history = trail.current
      if (mode === 'new') keepPage(false)
      if (mode !== 'jump' && next.path && !next.anchor && next.position === undefined) {
        const saved = records.current.recent.find((entry) => entry.path === next.path)
        if (saved) next = { ...saved }
      }
      if (mode === 'reset') {
        history.pages = []
        history.at = -1
      }
      if (mode !== 'jump' && next.path) {
        history.pages.length = history.at + 1
        history.pages.push({ ...next })
        if (history.pages.length > 100) history.pages.shift()
        history.at = history.pages.length - 1
      }
      setMenu('none')
      setTrusted(false)
      setFolded(false)
      setOutline([])
      setPage(next)
      active.current = next
      if (next.path && library.current) {
        storeReading(markVisit(records.current, next))
        void native('remember', {
          id: library.current.data.id,
          path: next.path,
        }).catch((e) => notify(message(e)))
      }
    },
    [notify, keepPage, storeReading],
  )
  const visitHistory = useCallback(
    (index: number) => {
      const h = trail.current
      const to = h.pages[index]
      if (!to) return
      const path = library.current?.idx.names.get(normalized(to.path))
      if (!path) return
      keepPage(false)
      h.at = index
      display(
        {
          ...to,
          path,
          anchor: to.position === undefined ? to.anchor : undefined,
        },
        'jump',
      )
    },
    [display, keepPage],
  )
  const follow = useCallback(
    (target: Page) => {
      const lib = library.current
      if (!lib) return
      const path =
        lib.idx.byPath.get(target.path)?.path || lib.idx.names.get(normalized(target.path))
      if (!path) {
        notify('未找到这篇笔记，请检查路径或隐藏目录设置')
        return
      }
      if (active.current.path === path) {
        if (target.anchor) jump(target.anchor)
        setMenu('none')
      } else display({ ...target, path })
      if (narrow.matches) setHidden(true)
    },
    [display, notify],
  )

  const scan = useCallback(
    async (kind: 'start' | 'change' | 'update' | 'filters' | 'reload') => {
      // A concurrent filesystem scan can supersede this one. Carry the user's
      // explicit reload over to the last successful scan of this library.
      if (kind === 'reload') {
        if (refreshRequested.current) return
        refreshRequested.current = true
        setRefreshing(true)
        invalidateNotes()
      }
      const serial = ++turns.current
      const timer = window.setTimeout(() => setBusy(true), 240)
      try {
        const data = await native<Library>('scan')
        if (serial !== turns.current) return
        const previous = library.current
        const same = previous?.data.id === data.id
        if (same && data.error && active.current.path) {
          notify(`笔记库暂时无法读取，已保留上次内容。可按 ${shortcut('R')} 重试。`)
          return
        }
        if (!same) {
          clearTimeout(scrollTimer.current)
          records.current = loadReading(data.reading)
          setReading(records.current)
        }
        const idx = indexNotes(data)
        const next = { data, idx }
        setVault(next)
        library.current = next
        const current = active.current.path
        if (!previous) {
          if (windows) setFullScreen(!!data.fullScreen)
          setStyle({ ...initialStyle, ...data.style })
          setLayout({ ...initialLayout, ...data.layout })
        }
        const preferred = (same && current) || data.last || records.current.recent[0]?.path || ''
        const retained = idx.byPath.get(preferred)?.path || idx.names.get(normalized(preferred))
        setFailure(data.error)
        if (same && refreshRequested.current && !data.error) {
          setVersion((v) => v + 1)
          if (isHTML(current)) setTrusted(false)
          notify(`笔记库已刷新 · ${data.files.length} 篇笔记`, 1550)
        }
        if (same && current && !retained) {
          // A filter or an external deletion removed the current file.
          const prev = historyTarget(trail.current, idx, -1)
          const target = prev >= 0 ? prev : historyTarget(trail.current, idx, 1)
          if (target >= 0) return visitHistory(target)
        }
        const path = retained || idx.searchable[0]?.path || ''
        if (!same || current !== path || kind === 'change') {
          display({ path }, 'reset')
        }
        if (kind === 'change' && narrow.matches) setHidden(true)
      } catch (e) {
        if (serial === turns.current) {
          setFailure(message(e))
          if (refreshRequested.current) notify('刷新失败。' + message(e))
        }
      } finally {
        clearTimeout(timer)
        if (serial === turns.current) {
          setBusy(false)
          refreshRequested.current = false
          setRefreshing(false)
        }
      }
    },
    [display, visitHistory, notify],
  )
  useEffect(() => {
    void scan('start')
    const hide = () => {
      setHidden(narrow.matches)
      setMenu('none')
    }
    const theme = () => setNight(dark.matches)
    narrow.addEventListener('change', hide)
    dark.addEventListener('change', theme)
    return () => {
      narrow.removeEventListener('change', hide)
      dark.removeEventListener('change', theme)
    }
  }, [scan])
  // Apply the position correction in React's layout phase, before the first paint.
  const afterLayout = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    const restore = afterLayout.current
    afterLayout.current = undefined
    restore?.()
  }, [style, layout.dockOutline, hidden])
  function update(change: ReadingStyle) {
    afterLayout.current = keepReadingPosition()
    setStyle(change)
    void native('style', { style: change }).catch((e) => notify(message(e)))
  }
  function changeLayout(changes: Partial<Layout>) {
    setLayout((old) => ({ ...old, ...changes }))
    void native('layout', { layout: changes }).catch((e) => notify(message(e)))
  }
  function dock(on: boolean) {
    afterLayout.current = keepReadingPosition(true)
    setFolded(false)
    changeLayout({ dockOutline: on })
    setMenu(on ? 'none' : 'outline')
  }
  async function apply(filters: string[]) {
    close()
    try {
      await native('filters', { filters })
      await scan('filters')
    } catch (e) {
      notify(message(e))
    }
  }
  function context(e: MouseEvent, item: FileEntry) {
    e.preventDefault()
    e.stopPropagation()
    setCtx({ item, x: e.clientX, y: e.clientY })
    setMenu('context')
  }
  async function act(command: string, value = '') {
    try {
      if (windows && command === 'fullScreenChanged') {
        setFullScreen(value === 'true')
        return
      }
      if (windows && command === 'frameEscape') {
        if (document.activeElement instanceof HTMLIFrameElement && !document.querySelector('dialog[open]'))
          escape()
        return
      }
      if (windows && (command === 'fullScreen' || command === 'exitFullScreen')) {
        await native('fullScreen', { enabled: command === 'fullScreen' && !fullScreen })
        return
      }
      if (command === 'chrome') {
        setChrome(JSON.parse(value))
        return
      }
      if (command === 'htmlScroll') {
        document.dispatchEvent(new CustomEvent('paper-html-scroll', { detail: value }))
        return
      }
      if (command === 'changed') {
        if (!value) {
          await scan('reload')
          return
        }
        const event = JSON.parse(value) as {
          paths: string[]
          refresh: boolean
          id: string
          html?: string
        }
        if (library.current?.data.id !== event.id) return
        const here = normalized(active.current.path)
        const changes = new Set(event.paths.map(normalized))
        if (here && (changes.has(here) || (event.html && normalized(event.html) === here))) {
          if (isHTML(here)) setTrusted(false)
          setVersion((v) => v + 1)
        } else if (here && !isHTML(here) && event.paths.some((p) => imageExtension.test(p))) {
          // An image-only save must not re-read the note or reload unrelated images.
          const article = document.querySelector<HTMLElement>('article.article')
          if (article) refreshImages(article, changes)
        }
        if (event.paths.some((p) => /\.(md|markdown|mdown|mkd)$/i.test(p)))
          refreshSearch((n) => n + 1)
        const fresh = event.paths.some(
          (p) =>
            /\.(md|markdown|mdown|mkd|html?)$/i.test(p) &&
            !library.current?.idx.names.has(normalized(p)),
        )
        if (event.refresh || fresh) await scan('update')
        return
      }
      if (command === 'find') {
        if (!active.current.path) return
        if (narrow.matches) setHidden(true)
        setFindText('')
        setMenu('find')
        requestAnimationFrame(() => {
          const field = document.querySelector<HTMLInputElement>('#find')
          field?.focus()
          field?.select()
        })
        return
      }
      close()
      const path = active.current.path
      switch (command) {
        case 'favorite':
          favorite(value || path)
          break
        case 'navigate':
          follow({ path: value })
          break
        case 'typesetting':
          if (isHTML(path) || !path) return
          if (narrow.matches) setHidden(true)
          setMenu('style')
          break
        case 'pinTitle':
          changeLayout({ fixedTitle: !layout.fixedTitle })
          break
        case 'resetSidebar':
        case 'sidebar': {
          if (command === 'sidebar') {
            if (!narrow.matches) afterLayout.current = keepReadingPosition(true)
            setHidden((v) => !v)
          } else changeLayout({ sidebarWidth: 0 })
          break
        }
        case 'searchText':
        case 'search': {
          const focus = () => {
            document.dispatchEvent(
              new CustomEvent('paper-search', { detail: command === 'searchText' }),
            )
            const input = document.querySelector<HTMLInputElement>('#query')
            input?.focus()
            input?.select()
          }
          if (hidden) {
            setHidden(false)
            requestAnimationFrame(focus)
          } else focus()
          break
        }
        case 'choose':
          keepPage(true)
          if (await native('choose')) await scan('change')
          break
        case 'reload':
          await scan('reload')
          break
        case 'trust':
          if (trusted) setTrusted(false)
          else setMenu('trust')
          break
        case 'back':
        case 'forward':
          visitHistory(
            historyTarget(trail.current, library.current?.idx, command === 'back' ? -1 : 1),
          )
          break
        case 'typora':
        case 'reveal':
          if (value || path)
            await native(command, {
              path: value || path,
              id: library.current?.data.id,
            })
          break
      }
    } catch (error) {
      notify(message(error))
    }
  }
  function escape() {
    if (menu !== 'none') close()
    else if (narrow.matches && !hidden) setHidden(true)
    else if (windows && fullScreen) void act('exitFullScreen')
  }
  useLayoutEffect(() => {
    window.paperEvent = (cmd, value) => {
      void act(cmd, value)
    }
    const dismiss = (e: globalThis.MouseEvent) => {
      if (!(e.target as Element)?.closest('[data-popup]')) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        if (!e.defaultPrevented && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)
          escape()
        return
      }
      if (windows && e.key === 'F11' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault()
        if (!e.repeat) void act('fullScreen')
        return
      }
      if (
        windows &&
        (e.key === 'F5' || (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)))
      ) {
        e.preventDefault()
        void act(e.key === 'F5' ? 'reload' : e.key === 'ArrowLeft' ? 'back' : 'forward')
        return
      }
      if (!e.metaKey && !e.ctrlKey) return
      const commands: Record<string, string> = {
        f: e.shiftKey ? 'searchText' : 'find',
        d: 'favorite',
        k: 'search',
        ...(e.shiftKey ? { t: 'pinTitle' } : {}),
        b: 'sidebar',
        o: 'choose',
        r: 'reload',
        j: 'reveal',
        ',': 'typesetting',
        '[': 'back',
        ']': 'forward',
      }
      const cmd = commands[e.key.toLowerCase()]
      if (cmd) {
        e.preventDefault()
        void act(cmd)
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', key)
    }
  })
  const theme = style.theme === 'system' ? (night ? 'dark' : 'light') : style.theme
  useEffect(() => {
    if (windows) void native('appearance', { theme }).catch(() => {})
  }, [theme])
  const variables = {
    '--leading': style.height,
    '--bar': chrome.height + 'px',
    '--traffic': chrome.leading + 'px',
    '--sidebar': layout.sidebarWidth ? layout.sidebarWidth + 'px' : undefined,
    '--spacing': style.spacing + 'em',
    ...(style.size ? { '--size': style.size + 'px' } : {}),
  }
  return (
    <div className={'app ' + theme} style={variables as CSSProperties}>
      {!hidden && data && (
        <button className="scrim" onClick={() => setHidden(true)} aria-label="关闭文件栏" />
      )}
      {vault && (
        <Sidebar
          key={vault.data.id}
          idx={vault.idx}
          id={vault.data.id}
          reading={reading}
          revision={searchRevision}
          active={page.path}
          name={vault.data.name}
          demo={vault.data.demo}
          refreshing={refreshing}
          hide={hidden}
          resize={(sidebarWidth) => changeLayout({ sidebarWidth })}
          open={(path, match) => {
            follow(match ? { path, position: 0 } : { path })
            if (match) {
              setFindText(match)
              setMenu('find')
            }
          }}
          act={act}
          toggle={toggle}
          context={context}
          contextPath={menu === 'context' ? ctx?.item.path : undefined}
        />
      )}
      <main
        data-measure={style.measure}
        data-font={style.font}
        data-fixed={layout.fixedTitle}
        data-inset={!data || hidden}
        data-outline-space={reserved}
      >
        <div className="reveal-strip" aria-hidden="true" />
        <Toolbar
          hidden={!data || hidden}
          library={data?.name || '纸页'}
          favorite={reading.favorites.includes(page.path)}
          heading={outline[0]}
          hasHeadings={!!outline.length}
          fixed={layout.fixedTitle}
          fullScreen={fullScreen}
          barHeight={chrome.height}
          docked={docked}
          reserved={reserved}
          page={page.path}
          back={canGoBack}
          forward={canGoForward}
          act={act}
          toggle={toggle}
          menu={menu}
          trusted={trusted}
        />
        {menu === 'find' && (
          <FindPanel
            key={page.path + ':' + findText}
            initial={findText}
            html={isHTML(page.path)}
            close={close}
          />
        )}
        {page.path && !isHTML(page.path) && (
          <ReadingPanel
            key={'tools:' + page.path}
            menu={menu}
            reserved={reserved}
            stylePanel={<StylePanel style={style} update={update} close={close} />}
            outlinePanel={
              outline.length > 0 && (
                <Outline
                  items={outline}
                  close={close}
                  notify={notify}
                  docked={false}
                  canDock={room}
                  setDocked={dock}
                />
              )
            }
          />
        )}
        {page.path && data ? (
          <Reader
            key={data.id + page.path}
            id={data.id}
            root={data.root}
            page={page}
            trusted={trusted}
            setOutline={setOutline}
            version={version}
            follow={follow}
            notify={notify}
            rememberScroll={rememberScroll}
          >
            {docked && (
              <Outline
                key={page.path}
                items={outline}
                close={() => setFolded(true)}
                notify={notify}
                docked={docked}
                canDock={room}
                setDocked={dock}
              />
            )}
          </Reader>
        ) : data || failure ? (
          <NoNotes error={failure} choose={() => act('choose')} filters={() => toggle('filters')} />
        ) : null}
        {busy && <div className="loading" aria-label="正在读取目录" />}
      </main>
      {menu === 'filters' && data && (
        <FilterPanel
          initial={extraRule ? [...data.filters, extraRule] : data.filters}
          close={close}
          apply={apply}
        />
      )}
      {menu === 'clearRecent' && (
        <ClearRecent
          close={close}
          clear={() => {
            clearTimeout(scrollTimer.current)
            storeReading({ ...records.current, recent: [] }, 'clear')
            close()
            notify('已清空此笔记库的最近阅读和续读位置')
          }}
        />
      )}
      {menu === 'trust' && (
        <Trust
          close={close}
          enable={() => {
            close()
            setTrusted(true)
          }}
        />
      )}
      {menu === 'context' && ctx && vault && (
        <FileMenu
          target={ctx}
          index={vault.idx}
          saved={reading.favorites.includes(ctx.item.path)}
          close={close}
          retarget={setCtx}
          hideFolder={(name) => {
            setExtraRule(name)
            setMenu('filters')
          }}
          act={act}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Paper />)
