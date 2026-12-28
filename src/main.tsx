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
import {
  checkpoint,
  loadReading,
  markVisit,
  maxFavorites,
  moveCandidate,
  type Reading,
} from './reading'
import { FindPanel } from './Find'
import { snapshots } from './annotationDom'
import type { Revision } from './changes'
import { Annotations, supportsAnnotations } from './Annotations'
import type { AnnotationPanel } from './AnnotationPanel'
import demoTemplate from '../guides/交互演示模板.md?raw'
import { SharePanel } from './SharePanel'
import { Sidebar } from './Sidebar'
import { hasReviews, useReviews } from './useReviews'
import { ReviewBar, ReviewPane, ReviewReadingFeedback } from './ReviewPane'
import { visibleLink } from './NotePicker'
import { ReviewDialog, ReviewSelection, selectedPrompt } from './ReviewDialogs'
import {
  Toolbar,
  StylePanel,
  Outline,
  FilterPanel,
  Trust,
  ReadingPanel,
  ClearRecent,
} from './Controls'
import {
  Reader,
  NoNotes,
  jump,
  keepReadingPosition,
  returnToPlace,
  savePlace,
  type ReadReceipt,
} from './Reader'
import {
  addVisit,
  rebaseVisits,
  recordDetour,
  trailTarget,
  type Detour,
  type Trail,
} from './readingTrail'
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
import './review.css'
import './reviewPlan.css'
import './annotations.css'
import './readingTheme.css'

const narrow = window.matchMedia('(max-width: 840px)')
const dark = window.matchMedia('(prefers-color-scheme: dark)')
type Vault = { data: Library; idx: Index }
type ScanReceipt = { count: number; missing?: boolean; failed?: boolean; skipped?: number }
type Refresh = { tree?: ScanReceipt; note?: ReadReceipt }

// Keep filtered entries for later, but never enable a command with no reachable note.
function historyTarget(trail: Trail, idx: Index | undefined, step: -1 | 1) {
  return idx ? trailTarget(trail, step, (path) => idx.byPath.get(path)?.path) : -1
}
const waitingIndex = indexNotes({ files: [], demo: false })
const initial: Page = { path: '' }
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
function Paper() {
  const [vault, setVault] = useState<Vault>()
  const [expanded, setExpanded] = useState(() => new Set<string>())
  const [page, setPage] = useState<Page>(initial)
  const [revision, setRevision] = useState<Revision>()
  const [{ version, force }, setRead] = useState({ version: 0, force: false })
  const [studyRevision, refreshStudy] = useState(0)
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
  const [sharing, setSharing] = useState('')
  const [menu, setMenu] = useState<Menu>('none')
  const [ctx, setCtx] = useState<FileTarget>()
  const [extraRule, setExtraRule] = useState('')
  const [outline, setOutline] = useState<Heading[]>([])
  const folded = layout.outlineFolded
  const [trusted, setTrusted] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState<Refresh>()
  const refreshRequested = useRef(false)
  const delay = useRef(0)
  const trail = useRef<Trail>({ pages: [], at: -1 })
  const active = useRef<Page>(initial)
  const waitingForSelection = useRef(false)
  const library = useRef<Vault | undefined>(undefined)
  const turns = useRef(0)
  const data = vault?.data
  const room = useRoomForOutline()
  const [annotations, setAnnotations] = useState<AnnotationPanel>()
  const canAnnotate = supportsAnnotations && !!page.path && !isHTML(page.path)
  const hasPanel = !!outline.length || canAnnotate
  const refreshNote = useCallback(() => {
    const force = refreshRequested.current
    setRead((prev) => ({ version: prev.version + 1, force }))
  }, [])
  const onRead = useCallback((note: ReadReceipt) => {
    if (!refreshRequested.current) return false
    setRefresh((job) => job && { ...job, note })
    return true
  }, [])
  const pinned = layout.dockOutline && room && !!page.path && !isHTML(page.path) && hasPanel
  const docked = pinned && !folded
  useLayoutEffect(() => {
    if (pinned && menu === 'outline') {
      setMenu('none')
      if (folded) changeLayout({ outlineFolded: false })
    } else if (!hasPanel && menu === 'outline') setMenu('none')
  }, [pinned, menu, hasPanel, folded])
  const canGoBack = historyTarget(trail.current, vault?.idx, -1) >= 0
  const canGoForward = historyTarget(trail.current, vault?.idx, 1) >= 0
  const notify = useCallback((s: string, duration = 3000) => {
    setNotice(s)
    clearTimeout(delay.current)
    delay.current = window.setTimeout(() => setNotice(''), duration)
  }, [])
  const reviews = useReviews(notify)
  // Only a receipt for the currently rendered page can complete a manual
  // refresh. A later navigation or filesystem notification supersedes it.
  const note = refresh?.note
  const noteReady =
    !page.path ||
    !!(note && note.id === data?.id && note.path === page.path && note.version === version)
  const progress = !refresh
    ? ''
    : !noteReady
      ? refresh.tree
        ? '正在刷新当前笔记…'
        : '正在刷新当前笔记和目录…'
      : '正在刷新目录…'
  useEffect(() => {
    const tree = refresh?.tree
    if (!tree || !noteReady || !refreshRequested.current) return
    refreshRequested.current = false
    setRefresh(undefined)
    const failed = !!page.path && !note?.ok
    if (tree.failed)
      notify(failed ? '目录和当前笔记刷新失败，已保留上次内容。' : '目录刷新失败，已保留上次目录。')
    else if (tree.skipped)
      notify(
        `目录中有 ${tree.skipped} 项未能读取。${failed ? '当前笔记刷新失败。' : '请检查读取权限。'}`,
      )
    else if (failed) notify('目录已更新，当前笔记读取失败。请检查文件后重试。')
    else if (tree.missing) notify('目录已更新，原笔记已移动或删除。')
    else notify(`笔记库已刷新 · ${tree.count} 篇笔记`, 1550)
  }, [refresh, noteReady, note, page.path, notify])
  const reviewing = reviews.reviewing
  const book = {
    key: data?.reviewKey,
    name: data?.name || '笔记库',
    index: vault?.idx || waitingIndex,
    expanded,
    active: page.path,
  }
  function addPrompt(text: string, comment?: string) {
    const selected =
      text && book.key && book.index.byPath.has(book.active)
        ? { library: book.key, path: book.active }
        : undefined
    reviews.remember(text, selected, comment)
  }
  const beforeReview = useRef<
    | {
        id: string
        page: Page
        at: number
        folded: boolean
        hidden: boolean
        narrow: boolean
        lookedUp: boolean
      }
    | undefined
  >(undefined)
  useTitlebar(
    data?.id,
    reviewing ? '' : page.path,
    menu,
    reviewing || layout.fixedTitle,
    (!data && !hasReviews) || hidden,
    chrome,
    !reviewing && canGoBack,
    !reviewing && canGoForward,
    reviewing,
    !!reviews.dialog || !!sharing,
  )
  const close = useCallback(() => setMenu('none'), [])
  function togglePinnedPanel() {
    afterLayout.current = keepReadingPosition(true)
    changeLayout({ outlineFolded: !folded })
  }
  function toggle(next: Menu) {
    setExtraRule('')
    if (next === 'outline' && canAnnotate && !docked && menu !== 'outline' && !outline.length)
      annotations?.show(true)
    if (next === 'outline' && pinned) {
      close()
      togglePinnedPanel()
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
      if (!here || isHTML(here.path)) return
      savePlace(here)
      if (here.position === undefined || here.path !== records.current.recent[0]?.path) return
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
    const detour = (event: Event) => {
      const detail = (event as CustomEvent<Detour>).detail
      const inGroup = detail.group && detail.group === trail.current.group
      if (!recordDetour(trail.current, detail)) return
      active.current = detail.to
      // Repeated matches change only the current scroll checkpoint. The
      // history buttons and the file tree already reflect this visit.
      if (!inGroup) setPage(detail.to)
      clearTimeout(scrollTimer.current)
      scrollTimer.current = window.setTimeout(flush, 260)
    }
    document.addEventListener('paper-detour', detour)
    window.addEventListener('blur', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(scrollTimer.current)
      document.removeEventListener('paper-detour', detour)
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
      waitingForSelection.current = false
      if (mode !== 'jump' && next.path && next.position === undefined) {
        const saved = records.current.recent.find((entry) => entry.path === next.path)
        if (saved) next = { ...saved, ...next }
      }
      if (mode === 'reset') {
        history.pages = []
        history.at = -1
      }
      history.group = undefined
      if (mode !== 'jump' && next.path) addVisit(history, next)
      setMenu('none')
      setTrusted(false)
      setOutline([])
      // Returning to the same path during a slow scan mounts a new reader.
      // A receipt from the previous visit must not finish that reader's load.
      if (refreshRequested.current && next.path !== active.current.path) refreshNote()
      setSharing('')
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
    [notify, keepPage, storeReading, refreshNote],
  )
  const visitHistory = useCallback(
    (index: number) => {
      const h = trail.current
      const to = h.pages[index]
      if (!to) return
      const path = library.current?.idx.byPath.get(to.path)?.path
      if (!path) return
      keepPage(false)
      h.at = index
      h.group = undefined
      if (path === active.current.path && !isHTML(path)) {
        const dest = { ...to, path, anchor: undefined }
        if (returnToPlace(dest)) {
          h.pages[index] = { ...dest }
          active.current = dest
          setPage(dest)
          setMenu('none')
          storeReading(markVisit(records.current, dest), 'location')
          return
        }
        // Two fast back presses can land in the same note while its first
        // render is still in flight. Restart that render at the latest target.
        refreshNote()
      }
      display(
        {
          ...to,
          path,
          anchor: to.position === undefined ? to.anchor : undefined,
        },
        'jump',
      )
    },
    [display, keepPage, refreshNote, storeReading],
  )
  const resolveLink = useCallback((path: string) => library.current?.idx.resolveLink(path), [])
  const follow = useCallback(
    (target: Page) => {
      const lib = library.current
      if (!lib) return
      const path = lib.idx.resolveLink(target.path)
      if (!path) {
        notify(
          path === null
            ? '有多个近似文件名，请检查链接的大小写'
            : '未找到这篇笔记，请检查路径或隐藏目录设置',
        )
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
        setNotice('')
        setRefresh({})
        invalidateNotes()
        refreshNote()
        if (isHTML(active.current.path)) setTrusted(false)
        else document.dispatchEvent(new Event('paper-check-attachments'))
      } else if (refreshRequested.current) {
        setRefresh((job) => job && { ...job, tree: undefined })
      }
      const serial = ++turns.current
      let receipt: ScanReceipt = { count: 0, failed: true }
      const timer = window.setTimeout(() => setBusy(true), 240)
      try {
        const data = await native<Library>('scan')
        if (serial !== turns.current) return
        const previous = library.current
        const same = previous?.data.id === data.id
        if (same && data.error && active.current.path) {
          if (!refreshRequested.current)
            notify(`笔记库暂时无法读取，已保留上次内容。可按 ${shortcut('R')} 重试。`)
          return
        }
        if (!same) {
          if (previous && refreshRequested.current) {
            refreshRequested.current = false
            setRefresh(undefined)
          }
          clearTimeout(scrollTimer.current)
          setExpanded(new Set(data.demo ? ['读书笔记', '技术手记'] : []))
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
        if (same && !current && waitingForSelection.current && kind !== 'change') {
          setFailure(data.error)
          receipt = {
            count: data.files.length,
            skipped: data.unreadable?.length,
            failed: !!data.error,
          }
          return
        }
        const preferred = (same && current) || data.last || records.current.recent[0]?.path || ''
        const existing = idx.byPath.get(preferred)?.path
        const blocked = data.unreadable?.some((p) => current === p || current.startsWith(p + '/'))
        const missing =
          same && current && !blocked && !existing && kind !== 'filters' && kind !== 'change'
        let moved =
          missing && data.movedFrom === current && data.movedTo
            ? idx.byPath.get(data.movedTo)?.path
            : undefined
        if (missing && !moved && !isHTML(current)) {
          // An unrelated README can appear in the same scan. Only a native
          // move or a matching non-empty document can inherit this position.
          const candidate = moveCandidate(current, previous.data.files, data.files)
          const article = document.querySelector<HTMLElement>('article[data-ready]')
          const original = article?.dataset.page === current && snapshots.get(article)?.source
          if (candidate && original && original.trim()) {
            const content = await native<string>('read', { path: candidate, id: data.id }).catch(
              () => undefined,
            )
            if (serial !== turns.current) return
            if (active.current.path !== current) {
              receipt = { count: data.files.length, skipped: data.unreadable?.length }
              return
            }
            if (content === original) moved = candidate
          }
        }
        const retained = existing || moved
        setFailure(data.error)
        receipt = {
          count: data.files.length,
          skipped: data.unreadable?.length,
          failed: !!data.error,
          missing: !!(same && current && !retained),
        }
        // A temporarily unavailable folder is not a deletion. Keep the
        // previous article and retry the same path when access comes back.
        if (same && current && blocked && !retained) return
        if (moved) {
          savePlace(active.current)
          const nextPage = { ...active.current, path: moved, anchor: undefined }
          rebaseVisits(trail.current, current, moved)
          if (trail.current.at >= 0) trail.current.pages[trail.current.at] = { ...nextPage }
          display(nextPage, 'jump')
          return
        }
        if (missing) {
          display({ path: '' }, 'reset')
          waitingForSelection.current = true
          setHidden(false)
          return
        }
        if (same && current && !retained) {
          // An explicit filter change can move to the previous visible page.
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
          if (!refreshRequested.current && kind !== 'start') notify('刷新失败。' + message(e))
        }
      } finally {
        clearTimeout(timer)
        if (serial === turns.current) {
          setBusy(false)
          if (refreshRequested.current) setRefresh((job) => job && { ...job, tree: receipt })
        }
      }
    },
    [display, visitHistory, notify, refreshNote],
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
    if (restore) {
      restore()
      // Reset the passive resize observer to the corrected position. Its
      // previous sample may predate the final frame of a divider drag.
      document.dispatchEvent(new Event('paper-layout'))
    }
  }, [style, layout.dockOutline, layout.sidebarWidth, layout.outlineWidth, hidden, folded])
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
    changeLayout({ dockOutline: on, outlineFolded: false })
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
  function enterReviews(reset = false) {
    setNotice('')
    if (reviews.mode === 'reading') {
      keepPage(true)
      const prior = { ...active.current }
      savePlace(prior)
      beforeReview.current = {
        id: data?.id || '',
        page: prior,
        at: trail.current.at,
        folded,
        hidden,
        narrow: narrow.matches,
        lookedUp: false,
      }
    }
    close()
    setHidden(narrow.matches)
    reviews.show(reset || reviews.mode === 'reading')
  }
  function leaveReviews() {
    const saved = beforeReview.current
    beforeReview.current = undefined
    close()
    reviews.read()
    setHidden(narrow.matches || (!!saved && !saved.narrow && saved.hidden))
    if (
      !saved ||
      data?.id !== saved.id ||
      !saved.page.path ||
      !vault?.idx.byPath.has(saved.page.path)
    )
      return
    if (saved.lookedUp && saved.page.path !== page.path) {
      const keep = trail.current.pages[saved.at]
      if (keep?.path === saved.page.path) {
        trail.current.pages[saved.at] = saved.page
        visitHistory(saved.at)
      } else display(saved.page)
    } else if (saved.lookedUp && saved.page.position !== undefined) {
      const position = saved.page.position
      afterReview.current = () => document.querySelector('.scroller')?.scrollTo({ top: position })
    }
    if (folded !== saved.folded) changeLayout({ outlineFolded: saved.folded })
  }
  const afterReview = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    if (!reviewing) {
      afterReview.current?.()
      afterReview.current = undefined
    }
  }, [reviewing])
  async function act(command: string, value = '') {
    try {
      if (canAnnotate && /^ink(Highlight|Underline|Wave|Comment|Undo|Redo)$/.test(command)) {
        document.dispatchEvent(
          new CustomEvent('paper-ink-command', { detail: command.slice(3).toLowerCase() }),
        )
        return
      }
      if (
        !windows &&
        supportsAnnotations &&
        data &&
        /^study(Backup|Restore|Move|Undo)$/.test(command)
      ) {
        if (reviews.dialog || document.querySelector('dialog:modal,.ink-writer')) {
          notify('请先完成当前编辑。')
          return
        }
        close()
        keepPage(true)
        const result = await native<{ reading?: string; message?: string }>('study', {
          id: data.id,
          command,
        })
        if (library.current?.data.id !== data.id) return
        if (result.reading) {
          clearTimeout(scrollTimer.current)
          const next = loadReading(result.reading)
          records.current = next
          setReading(next)
          const saved = next.recent.find((x) => x.path === active.current.path)
          if (saved) {
            active.current = { ...saved }
            trail.current.pages[trail.current.at] = { ...saved }
            setPage({ ...saved })
          }
          document.dispatchEvent(new Event('paper-review-refresh'))
          if (refreshRequested.current) refreshNote()
          refreshStudy((n) => n + 1)
        }
        if (result.message) notify(result.message, 4200)
        return
      }
      if (windows && command === 'fullScreenChanged') {
        setFullScreen(value === 'true')
        return
      }
      if (windows && command === 'frameEscape') {
        if (
          document.activeElement instanceof HTMLIFrameElement &&
          !document.querySelector('dialog[open]')
        )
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
        if (here && !isHTML(here) && event.paths.some(isHTML))
          document.dispatchEvent(new CustomEvent('paper-check-attachments', { detail: changes }))
        if (
          here &&
          (changes.has(here) ||
            (event.html && normalized(event.html) === here) ||
            (event.refresh && !event.paths.length))
        ) {
          if (isHTML(here)) setTrusted(false)
          refreshNote()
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
            !/(?:^|\/)\./.test(p) &&
            !library.current?.idx.byPath.has(p),
        )
        if (event.refresh || fresh) await scan('update')
        return
      }
      if (hasReviews) {
        if (command === 'reviewRefresh') {
          document.dispatchEvent(new Event('paper-review-refresh'))
          return
        }
        if (command === 'reviewIssue') {
          reviews.setAlertIssue(value)
          if (reviewing) notify(value)
          return
        }
        if (command === 'reviewOpen') {
          enterReviews(true)
          return
        }
        if (reviews.dialog || document.querySelector('dialog:modal')) return
        switch (command) {
          case 'reviewUndo':
            if (
              reviewing &&
              !document.activeElement?.closest('input,textarea,[contenteditable=true]')
            )
              void reviews.revert()
            return
          case 'reviewToggle':
            if (reviewing) leaveReviews()
            else enterReviews()
            return
          case 'reviewBack':
            enterReviews()
            return
          case 'reviewExit':
            leaveReviews()
            return
          case 'reviewAdd':
            if (!reviewing) {
              const action = document.querySelector<HTMLButtonElement>(
                '.ink-tools .remember-selection',
              )
              if (action) {
                action.click()
                return
              }
            }
            close()
            addPrompt(reviewing ? '' : selectedPrompt())
            return
          case 'reviewReminder':
            close()
            reviews.setDialog({ kind: 'reminder' })
            return
          case 'reviewLinked': {
            const path = visibleLink(book, reviews.current?.link)
            if (!path) return
            if (beforeReview.current) beforeReview.current.lookedUp = true
            close()
            reviews.openLinked()
            follow({ path })
            return
          }
          case 'reviewLookup': {
            if (!reviews.current) return
            if (beforeReview.current) beforeReview.current.lookedUp = true
            close()
            const path = visibleLink(book, reviews.current.link)
            if (value && path && !isHTML(path)) {
              reviews.openLinked()
              follow({ path })
              setFindText(value)
              setMenu('find')
              return
            }
            reviews.browse(value)
            setHidden(false)
            return
          }
        }
        if (reviewing) {
          if (
            [
              'back',
              'forward',
              'favorite',
              'trust',
              'reveal',
              'typora',
              'typesetting',
              'navigate',
            ].includes(command)
          )
            return
          if (command === 'find' || command === 'searchText') command = 'search'
        }
      }
      if (command === 'share' && window.paperSharing && !reviewing && data && page.path) {
        close()
        setSharing(data.id + '/' + page.path)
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
        case 'copyPath': {
          const vault = library.current
          if (!vault?.idx.byPath.has(value)) break
          const full = vault.data.root.replace(/\/$/, '') + '/' + value
          const copied = await native('copy', { text: windows ? full.replaceAll('/', '\\') : full })
          notify(copied ? '已复制文件路径' : '无法复制文件路径')
          break
        }
        case 'copyDemo':
          if (window.paperInlineDemos) {
            const copied = await native('copy', { text: '\n' + demoTemplate.trimEnd() + '\n\n' })
            notify(copied ? '已复制演示模板，可粘贴到 Typora 源代码模式' : '无法复制演示模板')
          }
          break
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
          } else if (layout.sidebarWidth) {
            afterLayout.current = keepReadingPosition()
            changeLayout({ sidebarWidth: 0 })
          }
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
    else if (reviewing && reviews.view !== 'cards') reviews.setView('cards')
    else if (reviewing) leaveReviews()
    else if (reviews.inspecting || reviews.mode === 'linked') enterReviews()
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
      if (e.isComposing || e.keyCode === 229 || document.querySelector('dialog:modal')) return
      if (e.key === 'Escape') {
        if (
          !e.defaultPrevented &&
          !e.repeat &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey
        )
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
      if (
        reviewing &&
        reviews.undo &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'z' &&
        !(e.target as Element)?.closest('input,textarea,[contenteditable=true]')
      ) {
        e.preventDefault()
        if (!e.repeat) void reviews.revert()
        return
      }
      const commands: Record<string, string> = {
        f: e.shiftKey ? 'searchText' : 'find',
        d: 'favorite',
        k: 'search',
        ...(e.shiftKey ? { t: 'pinTitle' } : {}),
        b: 'sidebar',
        o: 'choose',
        r: hasReviews && e.shiftKey ? 'reviewToggle' : 'reload',
        ...(hasReviews && e.shiftKey ? { n: 'reviewAdd' } : {}),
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
    '--outline-width': layout.outlineWidth ? layout.outlineWidth + 'px' : undefined,
    '--sidebar': layout.sidebarWidth ? layout.sidebarWidth + 'px' : undefined,
    '--spacing': style.spacing + 'em',
    ...(style.size ? { '--size': style.size + 'px' } : {}),
  }
  return (
    <div
      className={'app ' + theme}
      data-annotations={supportsAnnotations || undefined}
      style={variables as CSSProperties}
    >
      {!hidden && (data || hasReviews) && (
        <button className="scrim" onClick={() => setHidden(true)} aria-label="关闭侧边栏" />
      )}
      {(vault || hasReviews) && (
        <Sidebar
          key={vault?.data.id || 'waiting'}
          idx={vault?.idx || waitingIndex}
          id={vault?.data.id || ''}
          reviews={reviews}
          reading={reading}
          revision={searchRevision}
          active={page.path}
          name={vault?.data.name || '笔记库'}
          expanded={expanded}
          setExpanded={setExpanded}
          refreshing={!!refresh}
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
        data-inset={(!data && !hasReviews) || hidden}
        data-review={reviewing || undefined}
        data-outline-space={docked}
      >
        <div className="reveal-strip" aria-hidden="true" />
        {reviewing ? (
          <ReviewBar reviews={reviews} hidden={hidden} act={act} />
        ) : (
          <Toolbar
            key={studyRevision + ':' + data?.id}
            revision={revision}
            returning={reviews.inspecting || reviews.mode === 'linked'}
            hidden={(!data && !hasReviews) || hidden}
            library={data?.name || '纸页'}
            favorite={reading.favorites.includes(page.path)}
            heading={outline[0]}
            hasHeadings={hasPanel}
            fixed={layout.fixedTitle}
            fullScreen={fullScreen}
            barHeight={chrome.height}
            docked={docked}
            pinned={pinned}
            page={page.path}
            back={canGoBack}
            forward={canGoForward}
            localBack={trail.current.pages[trail.current.at - 1]?.path === page.path}
            localForward={trail.current.pages[trail.current.at + 1]?.path === page.path}
            act={act}
            toggle={toggle}
            menu={menu}
            trusted={trusted}
          />
        )}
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
            pinned={pinned}
            stylePanel={<StylePanel style={style} update={update} close={close} />}
            outlinePanel={
              hasPanel && (
                <Outline
                  items={outline}
                  annotations={canAnnotate ? annotations : undefined}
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
            key={studyRevision + ':' + data.id + page.path}
            id={data.id}
            root={data.root}
            page={page}
            trusted={trusted}
            setOutline={setOutline}
            version={version}
            force={force}
            onRead={onRead}
            setRevision={setRevision}
            theme={theme}
            resolveLink={resolveLink}
            follow={follow}
            notify={notify}
            rememberScroll={rememberScroll}
          >
            {docked && (
              <Outline
                key={page.path}
                items={outline}
                annotations={canAnnotate ? annotations : undefined}
                close={togglePinnedPanel}
                notify={notify}
                resize={(outlineWidth) => changeLayout({ outlineWidth })}
                docked={docked}
                canDock={room}
                setDocked={dock}
              />
            )}
          </Reader>
        ) : data || failure ? (
          <NoNotes
            error={failure}
            choose={() => act('choose')}
            filters={() => toggle('filters')}
            pick={data?.files.length ? () => act('search') : undefined}
          />
        ) : null}
        {busy && !refresh && !reviewing && <div className="loading" aria-label="正在读取目录" />}
        {reviewing && <ReviewPane reviews={reviews} book={book} act={act} />}
      </main>
      {canAnnotate && data && (
        <Annotations
          key={studyRevision + ':' + data.id + page.path}
          id={data.id}
          path={page.path}
          paused={reviewing || !!reviews.dialog || !!sharing}
          panel={setAnnotations}
          notify={notify}
          dismiss={close}
          refresh={refreshNote}
          remember={hasReviews ? addPrompt : undefined}
        />
      )}
      {hasReviews && !reviewing && !reviews.dialog && (
        <ReviewSelection add={addPrompt} dismiss={close} notify={notify} />
      )}
      {sharing && data && !reviewing && sharing === data.id + '/' + page.path && (
        <SharePanel
          source={{ id: data.id, path: page.path, root: data.root }}
          close={() => setSharing('')}
        />
      )}
      {reviews.dialog && (
        <ReviewDialog
          key={reviews.dialog.kind}
          reviews={reviews}
          book={book}
          chooseLibrary={async () => {
            try {
              if (await native('choose')) await scan('change')
            } catch (error) {
              notify(message(error))
            }
          }}
        />
      )}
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
            trail.current = page.path
              ? { pages: [{ path: page.path }], at: 0 }
              : { pages: [], at: -1 }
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
          review={
            hasReviews && book.key
              ? (path) => {
                  close()
                  if (book.key && book.index.byPath.has(path))
                    reviews.remember('', { library: book.key, path })
                }
              : undefined
          }
          hideFolder={(name) => {
            setExtraRule(name)
            setMenu('filters')
          }}
          act={act}
        />
      )}
      {hasReviews && !progress && !notice && !reviewing && !reviews.dialog && (
        <ReviewReadingFeedback reviews={reviews} />
      )}
      {(progress || notice) && !reviews.dialog && (
        <div
          className="toast"
          role="status"
          data-progress={!!progress || undefined}
          data-review={reviewing || undefined}
        >
          {progress || notice}
        </div>
      )}
    </div>
  )
}
// An occluded WKWebView may defer the first animation frame indefinitely.
// Never restore a window in the middle of an old theme or panel transition.
if (!windows) {
  function visibility() {
    document.documentElement.toggleAttribute('data-paused', document.hidden)
    if (document.hidden)
      for (const effect of document.getAnimations()) if (effect.id === 'align-page') effect.cancel()
  }
  document.addEventListener('visibilitychange', visibility)
  visibility()
}
createRoot(document.getElementById('root')!).render(<Paper />)
