import { AnnotationTabs, AnnotationList, type AnnotationPanel } from './AnnotationPanel'
import { shortcut, shiftShortcut, revealLabel, windows } from './platform'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchInput } from './useSearchInput'
import { SidebarGrip } from './Layout'
import { outlineRows } from './outline'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  Folder,
  Pin,
  ExternalLink,
  FolderSearch,
  X,
  Minus,
  Plus,
  RotateCcw,
  Maximize,
  Minimize,
  ShieldCheck,
  ShieldAlert,
  ListFilter,
  Search,
  Share,
  Star,
  History,
} from 'lucide-react'
import {
  type Heading,
  type Menu,
  type ReadingStyle,
  isHTML,
  defaults,
  initialStyle,
  normalized,
} from './model'
import { jump } from './Reader'
import { ChangeNavigator } from './ChangeNavigator'
import type { Revision } from './changes'

// A transform avoids relayout and keeps long articles out of React's scroll path.
function ReadingProgress() {
  const line = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = line.current
    const pane = document.querySelector<HTMLElement>('.scroller')
    const article = pane?.querySelector('article')
    if (!node || !pane || !article) return
    let frame = 0
    let last = -1
    function schedule() {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const range = pane!.scrollHeight - pane!.clientHeight
        const ratio = range < 2 ? 0 : Math.max(0, Math.min(1, pane!.scrollTop / range))
        node!.style.transform = 'scaleX(' + ratio + ')'
        const percent = Math.round(100 * ratio)
        if (last !== percent) node!.setAttribute('aria-valuenow', String(percent))
        last = percent
        node!.hidden = range < 2
      })
    }
    const size = new ResizeObserver(schedule)
    size.observe(pane)
    size.observe(article)
    pane.addEventListener('scroll', schedule, { passive: true })
    schedule()
    return () => {
      size.disconnect()
      pane.removeEventListener('scroll', schedule)
      cancelAnimationFrame(frame)
    }
  }, [])
  return <div ref={line} role="progressbar" aria-label="阅读进度" className="reading-progress" />
}

export function Toolbar({
  revision,
  returning,
  hidden,
  library,
  heading,
  hasHeadings,
  fixed,
  fullScreen,
  barHeight,
  docked,
  pinned,
  page,
  favorite,
  back,
  forward,
  localBack,
  localForward,
  act,
  toggle,
  menu,
  trusted,
}: {
  revision?: Revision
  returning: boolean
  hidden: boolean
  library: string
  heading?: Heading
  hasHeadings: boolean
  fixed: boolean
  fullScreen: boolean
  barHeight: number
  docked: boolean
  pinned: boolean
  page: string
  favorite: boolean
  back: boolean
  forward: boolean
  localBack: boolean
  localForward: boolean
  act: (action: string) => void
  toggle: (menu: Menu) => void
  menu: Menu
  trusted: boolean
}) {
  const html = isHTML(page)
  const parts = page.split('/')
  const file = parts.pop() || ''
  const same =
    heading?.level === 1 &&
    [file, file.replace(/\.[^.]+$/, '')].some(
      (name) => normalized(name.trim()) === normalized(heading.title.trim()),
    )
  const [visible, setVisible] = useState(true)
  useLayoutEffect(() => {
    const pane = document.querySelector<HTMLElement>('.scroller')
    const h1 = pane?.querySelector('article h1')
    if (!same || !h1 || !pane) {
      setVisible(true)
      return
    }
    // Replace a duplicate file name with its folder while the title is on screen.
    const check = () => {
      const rect = h1.getBoundingClientRect()
      setVisible(rect.bottom > barHeight && rect.top < innerHeight)
    }
    check()
    const observer = new IntersectionObserver(check, {
      root: pane,
      rootMargin: fixed ? '0px' : '-' + barHeight + 'px 0px 0px',
    })
    observer.observe(h1)
    return () => observer.disconnect()
  }, [same, heading, page, fixed, barHeight])
  const folderOnly = same && visible
  const leaf = folderOnly ? parts.pop() || library : file
  const parents = folderOnly ? [library, ...parts] : parts
  return (
    <header>
      {hidden && (
        <button
          onClick={() => act('sidebar')}
          title={`显示侧边栏  ${shortcut('B')}`}
          aria-label="显示侧边栏"
        >
          <PanelLeft />
        </button>
      )}
      {returning ? (
        <button
          className="review-return"
          title={'返回复习  ' + shiftShortcut('R')}
          onClick={() => act('reviewBack')}
        >
          <ArrowLeft />
          返回复习
        </button>
      ) : (
        <>
          <button
            className="history history-back"
            onClick={() => act('back')}
            title={`${localBack ? '回到原处' : '后退'}  ${shortcut('[')}`}
            aria-label="后退"
            disabled={!back}
          >
            <ChevronLeft />
          </button>
          <button
            className="history history-forward"
            onClick={() => act('forward')}
            title={`${localForward ? '回到跳转处' : '前进'}  ${shortcut(']')}`}
            aria-label="前进"
            disabled={!forward}
          >
            <ChevronRight />
          </button>
          <span className="divider history" />
        </>
      )}
      <div className="breadcrumb" title={page} aria-label={page}>
        {folderOnly && <Folder className="folder-symbol" />}
        {parents.length > 0 && (!folderOnly || page.includes('/')) && (
          <span className="trail">
            <span className="truncate path-end">
              <bdi>{parents.join('  /  ')}</bdi>
            </span>
            <ChevronRight />
          </span>
        )}
        <span className="truncate crumb-current">{leaf || library}</span>
      </div>
      {revision && <ChangeNavigator revision={revision} />}
      {page && (
        <button
          className="favorite-note"
          aria-pressed={favorite}
          aria-label={favorite ? '取消收藏' : '加入收藏'}
          title={`${favorite ? '取消收藏' : '加入收藏'}  ${shortcut('D')}`}
          onClick={() => act('favorite')}
        >
          <Star fill={favorite ? 'currentColor' : 'none'} />
        </button>
      )}
      {page && window.paperSharing && (
        <button
          className="share-note"
          aria-label="分享为网页"
          title="分享为网页"
          aria-haspopup="dialog"
          onClick={() => act('share')}
        >
          <Share />
        </button>
      )}
      {page &&
        (html ? (
          <>
            <button
              className="external"
              onClick={() => act('reveal')}
              title={revealLabel}
              aria-label={revealLabel}
            >
              <FolderSearch />
              <span>{revealLabel}</span>
            </button>
            <span className="divider" />
            <button
              className={'interactive' + (trusted ? ' confirmed' : '')}
              onClick={() => act('trust')}
              data-popup
              title={trusted ? '关闭交互' : '启用交互'}
            >
              {trusted ? <ShieldCheck /> : <ShieldAlert />}
              <span>{trusted ? '关闭交互' : '启用交互'}</span>
            </button>
          </>
        ) : (
          <>
            <button
              className="external"
              onClick={() => act('typora')}
              title="用 Typora 打开原文件"
              aria-label="用 Typora 打开"
            >
              <ExternalLink />
              <span>用 Typora 打开</span>
            </button>
            <span className="divider" />
          </>
        ))}
      {page && !html && (
        <>
          <button
            className="aa"
            title={`阅读排版  ${shortcut(',')}`}
            data-popup
            aria-label="阅读排版"
            aria-expanded={menu === 'style'}
            onClick={() => toggle('style')}
          >
            Aa
          </button>
          <button
            className="outline-btn"
            title={
              !hasHeadings
                ? '本页没有可跳转的标题'
                : pinned
                  ? docked
                    ? '收起右栏，展开正文'
                    : '展开已固定的右栏'
                  : window.paperAnnotations
                    ? '本页目录与批注'
                    : '本页目录'
            }
            aria-controls="article-outline"
            data-popup
            aria-label="本页目录"
            aria-expanded={docked || menu === 'outline'}
            onClick={() => toggle('outline')}
            disabled={!page || !hasHeadings}
          >
            <svg
              className="lucide"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <circle cx="4" cy="5" r="1.42" />
              <circle cx="4" cy="12" r="1.42" />
              <circle cx="4" cy="19" r="1.42" />
              <path d="M9 5h12M9 12h12M9 19h12" />
            </svg>
          </button>
        </>
      )}
      {windows && (
        <button
          className="pin-title"
          onClick={() => act('pinTitle')}
          aria-pressed={fixed}
          title={(fixed ? '允许标题栏自动收起' : '固定标题栏') + '  Ctrl+Shift+T'}
          aria-label={fixed ? '取消固定标题栏' : '固定标题栏'}
        >
          <Pin fill={fixed ? 'currentColor' : 'none'} />
        </button>
      )}
      {windows && (
        <button
          className="full-screen"
          aria-pressed={fullScreen}
          aria-label={fullScreen ? '退出全屏' : '进入全屏'}
          aria-keyshortcuts="F11"
          title={fullScreen ? '退出全屏  Esc / F11' : '进入全屏  F11'}
          onClick={() => act('fullScreen')}
        >
          {fullScreen ? <Minimize /> : <Maximize />}
        </button>
      )}
      {page && !html && <ReadingProgress key={page} />}
    </header>
  )
}

// Keep the same floating surface when switching tools. On dismissal disable
// hit testing immediately and let opacity fade without shifting the reader.
export function ReadingPanel({
  menu,
  pinned,
  stylePanel,
  outlinePanel,
}: {
  menu: Menu
  pinned: boolean
  stylePanel: ReactNode
  outlinePanel: ReactNode
}) {
  const hasOutline = !!outlinePanel
  const active = menu === 'style' || (menu === 'outline' && !pinned && hasOutline) ? menu : null
  const [last, setLast] = useState(active)
  useLayoutEffect(() => {
    if (
      active ||
      (last === 'outline' && (pinned || !hasOutline)) ||
      menu !== 'none' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setLast(active)
      return
    }
    if (last) {
      const timer = window.setTimeout(() => setLast(null), 100)
      return () => clearTimeout(timer)
    }
  }, [menu, active, last, pinned, hasOutline])
  const kind = active || last
  if (!kind || (kind === 'outline' && (pinned || !hasOutline))) return null
  return (
    <div
      className="popover reading-panel"
      data-popup
      data-kind={kind}
      inert={!active}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !active) setLast(null)
      }}
    >
      {kind === 'style' ? stylePanel : outlinePanel}
    </div>
  )
}

function Choices<T extends string | number>({
  title,
  items,
  value,
  onChange,
  font = false,
}: {
  title: string
  items: [T, string][]
  value: T
  onChange: (v: T) => void
  font?: boolean
}) {
  return (
    <div className="option">
      <span>{title}</span>
      <div className="segments">
        {items.map(([key, text]) => (
          <button
            className={font ? String(key) : ''}
            key={key}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

export function StylePanel({
  style,
  update,
  close,
}: {
  style: ReadingStyle
  update: (style: ReadingStyle) => void
  close: () => void
}) {
  const modify = (change: Partial<ReadingStyle>) => update({ ...style, ...change })
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const size = style.size || Math.max(17, Math.min(20, Math.round(width / 76.8)))
  return (
    <section className="style-panel" aria-label="阅读排版" data-popup>
      <div className="panel-head">
        阅读排版
        <span className="stretch" />
        <button title="恢复默认" aria-label="恢复默认" onClick={() => update(initialStyle)}>
          <RotateCcw />
        </button>
        <button title="关闭排版面板" onClick={close}>
          <X />
        </button>
      </div>
      <Choices
        title="字体"
        font
        value={style.font}
        onChange={(font) => modify({ font })}
        items={[
          ['sans', windows ? '雅黑' : '苹方'],
          ['serif', '宋体'],
          ['kai', '楷体'],
        ]}
      />
      <div className="option font-size">
        <span>字号</span>
        <div className="segments">
          <button
            disabled={size <= 14}
            onClick={() => modify({ size: size - 1 })}
            aria-label="减小字号"
          >
            <Minus />
          </button>
          <button title="跟随窗口自动调整" className="numeral" onClick={() => modify({ size: 0 })}>
            {size} {style.size ? 'px' : '自动'}
          </button>
          <button
            disabled={size >= 28}
            onClick={() => modify({ size: size + 1 })}
            aria-label="增大字号"
          >
            <Plus />
          </button>
        </div>
      </div>
      <Choices
        title="行距"
        value={style.height}
        onChange={(height) => modify({ height })}
        items={[
          [1.47, '紧凑'],
          [1.67, '标准'],
          [1.92, '宽松'],
        ]}
      />
      <Choices
        title="字距"
        value={style.spacing}
        onChange={(spacing) => modify({ spacing })}
        items={[
          [0, '默认'],
          [0.035, '适中'],
          [0.085, '宽松'],
        ]}
      />
      <Choices
        title="版心"
        value={style.measure}
        onChange={(measure) => modify({ measure })}
        items={[
          ['narrow', '窄'],
          ['normal', '标准'],
          ['wide', '铺满'],
        ]}
      />
      <hr />
      <div className="option theme">
        <span>外观</span>
        <div className="swatches">
          {(
            [
              ['light', '纯白'],
              ['cream', '暖纸'],
              ['dark', '深色'],
              ['system', '系统'],
            ] as const
          ).map(([theme, label]) => (
            <button
              className={theme}
              key={theme}
              aria-label={label}
              title={label}
              aria-pressed={style.theme === theme}
              onClick={() => modify({ theme })}
            >
              <i>Aa</i>
              <small>{label}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

export function Outline({
  resize,
  annotations,
  docked,
  canDock,
  setDocked,
  items,
  close,
  notify,
}: {
  annotations?: AnnotationPanel
  resize?: (width: number) => void
  docked: boolean
  canDock: boolean
  setDocked: (v: boolean) => void
  items: Heading[]
  close: () => void
  notify: (s: string) => void
}) {
  const [current, setCurrent] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const { field, text, setText, handlers } = useSearchInput()
  const [folds, fold] = useState(() => new Set<string>())
  const long = items.length > 12
  const query = long ? text.trim() : ''
  const { rows, owners } = useMemo(
    () => outlineRows(items, long ? folds : new Set(), query),
    [items, folds, long, query],
  )
  const active = owners.get(current) || current
  const min = items.reduce((m, h) => Math.min(m, h.level), 6)
  useLayoutEffect(() => {
    const pane = document.querySelector<HTMLElement>('.scroller')
    const article = pane?.querySelector<HTMLElement>('article')
    if (!pane || !article || !items.length) return
    const bar = document.querySelector('main > header')!
    let headings: HTMLElement[] = []
    let raf = 0
    function measure() {
      raf = 0
      const edge =
        Math.max(pane!.getBoundingClientRect().top, bar.getBoundingClientRect().bottom) + 72
      let lo = 0,
        hi = headings.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (headings[mid].getBoundingClientRect().top <= edge) lo = mid + 1
        else hi = mid
      }
      const last =
        pane!.scrollTop > 2 && pane!.scrollTop + pane!.clientHeight >= pane!.scrollHeight - 1
      const next = headings[last ? headings.length - 1 : Math.max(0, lo - 1)]?.id || ''
      setCurrent(next)
    }
    function queue() {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    function refresh() {
      headings = Array.from(
        article!.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]'),
      )
      queue()
    }
    refresh()
    cancelAnimationFrame(raf)
    measure()
    const ro = new ResizeObserver(queue)
    ro.observe(article)
    pane.addEventListener('scroll', queue, { passive: true })
    article.addEventListener('paper-ready', refresh)
    return () => {
      ro.disconnect()
      pane.removeEventListener('scroll', queue)
      article.removeEventListener('paper-ready', refresh)
      cancelAnimationFrame(raf)
    }
  }, [items, canDock, docked])
  useLayoutEffect(() => {
    const el = list.current,
      target = el?.querySelector<HTMLElement>('.here')
    if (!el || !target || query) return
    const box = el.getBoundingClientRect(),
      row = target.getBoundingClientRect()
    const margin = Math.min(60, box.height * 0.16)
    if (row.top < box.top + margin || row.bottom > box.bottom - margin) {
      el.scrollTop += row.top + row.height * 0.5 - box.top - box.height * 0.44
    }
  }, [active, canDock, annotations?.showing, query])
  useLayoutEffect(() => {
    if (query && list.current) list.current.scrollTop = 0
  }, [query])
  const label = docked ? '取消固定本页目录' : '固定本页目录'
  function navigate(id: string) {
    const go = () => {
      if (!jump(id)) notify('正在排版，请稍后再试')
    }
    if (docked) go()
    else {
      close()
      requestAnimationFrame(go)
    }
  }
  return (
    <nav
      id="article-outline"
      className={docked ? 'outline inline-outline' : 'outline'}
      aria-label="本页目录"
      data-pinned={docked}
      data-popup
    >
      {docked && resize && <SidebarGrip side="right" resize={resize} />}
      <div className="outline-head">
        {annotations ? <AnnotationTabs panel={annotations} /> : <span>本页目录</span>}
        <span className="stretch" />
        <button
          className="dock-outline"
          aria-label={label}
          aria-pressed={docked}
          title={
            canDock ? (docked ? '取消固定，恢复正文居中' : label) : '加宽阅读区后可固定本页目录'
          }
          aria-disabled={!canDock}
          onClick={() =>
            canDock ? setDocked(!docked) : notify('加宽窗口或收起侧栏后，即可固定本页目录')
          }
        >
          <Pin fill={docked ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
        <button
          onClick={close}
          title={docked ? '收起右栏，展开正文' : '关闭目录'}
          aria-label="关闭目录"
        >
          <X />
        </button>
      </div>
      {annotations?.showing ? (
        <AnnotationList panel={annotations} notify={notify} close={docked ? undefined : close} />
      ) : (
        <>
          {long && (
            <div className="outline-filter">
              <Search aria-hidden="true" />
              <input
                {...handlers}
                ref={field}
                defaultValue={text}
                aria-label="筛选本页标题"
                placeholder="筛选标题"
                autoComplete="off"
                spellCheck={false}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && text) {
                    e.preventDefault()
                    e.stopPropagation()
                    setText('')
                  } else if (e.key === 'Enter' && query && rows.length) {
                    e.preventDefault()
                    navigate(rows[0].heading.id)
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    list.current?.querySelector<HTMLButtonElement>('.outline-jump')?.focus()
                  }
                }}
              />
              {text && (
                <button
                  aria-label="清空标题筛选"
                  onClick={() => {
                    setText('')
                    field.current?.focus()
                  }}
                >
                  <X />
                </button>
              )}
            </div>
          )}
          <div className="outline-list" ref={list} data-tree={long || undefined}>
            {items.length === 0 ? (
              <p>文中没有标题</p>
            ) : !rows.length ? (
              <p role="status">没有匹配的标题</p>
            ) : (
              rows.map(({ heading: h, depth, branch, parent }) => (
                <div key={h.id} className="outline-row">
                  {long && branch && (
                    <button
                      className="outline-fold"
                      style={{ left: Math.min(depth, 4) * 12 + 3 }}
                      aria-expanded={!folds.has(h.id)}
                      aria-label={`${folds.has(h.id) ? '展开' : '收起'}${h.title}`}
                      onClick={() =>
                        fold((previous) => {
                          const next = new Set(previous)
                          if (!next.delete(h.id)) next.add(h.id)
                          return next
                        })
                      }
                    >
                      <ChevronRight />
                    </button>
                  )}
                  <button
                    className={active === h.id ? 'outline-jump here' : 'outline-jump'}
                    aria-current={current === h.id ? 'location' : undefined}
                    title={h.title}
                    style={{
                      paddingInlineStart: long
                        ? query
                          ? 14
                          : Math.min(depth, 4) * 12 + 26
                        : Math.min(h.level - min, 4) * 12 + 14,
                    }}
                    onClick={() => navigate(h.id)}
                  >
                    {parent && <small>{parent}</small>}
                    <span>{h.title}</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </nav>
  )
}

export function FilterPanel({
  initial,
  apply,
  close,
}: {
  initial: string[]
  apply: (f: string[]) => void
  close: () => void
}) {
  const [value, setValue] = useState(initial.join('\n'))
  const rules = [
    ...new Set(
      value
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ]
  const invalid = rules.some((x) => x.includes('/') || x.length > 150)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} data-popup onCancel={close} className="modal">
      <div className="panel-head">
        <ListFilter />
        隐藏目录
        <span className="stretch" />
        <button onClick={close} title="关闭">
          <X />
        </button>
      </div>
      <p>
        每行填写一个目录名，适用于所有层级。支持用 <code>*</code> 匹配任意文字，例如{' '}
        <code>*.assets</code>。
      </p>
      <textarea
        aria-label="隐藏的目录名"
        value={value}
        rows={6}
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
      />
      <p className={invalid ? 'invalid' : 'hint'}>
        {invalid
          ? '请填写目录名，省略路径和斜杠。'
          : '只影响侧栏和搜索，笔记中的本地图片仍会显示。'}
      </p>
      <div className="row">
        <button className="quiet" onClick={() => setValue(defaults.join('\n'))}>
          恢复默认
        </button>
        <span className="stretch" />
        <button onClick={close}>取消</button>
        <button className="default" disabled={invalid} onClick={() => apply(rules)}>
          应用
        </button>
      </div>
    </dialog>
  )
}
export function Trust({ enable, close }: { enable: () => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} data-popup onCancel={close} className="modal">
      <div className="panel-head">
        <ShieldAlert />
        启用此页的交互？
      </div>
      <p>
        仅在你信任这个 HTML 文件时开启。页面将运行本地脚本，网络资源仍受限制。切换笔记后会自动关闭。
      </p>
      <div className="row">
        <span className="stretch" />
        <button onClick={close}>取消</button>
        <button className="default" onClick={enable}>
          仅本次启用
        </button>
      </div>
    </dialog>
  )
}

export function ClearRecent({ clear, close }: { clear: () => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} data-popup onCancel={close} className="modal">
      <div className="panel-head">
        <History />
        清空最近阅读？
      </div>
      <p>将清除这个笔记库中的最近阅读和续读位置，包括已隐藏的笔记。收藏和原文件会保留。</p>
      <div className="row">
        <span className="stretch" />
        <button onClick={close}>取消</button>
        <button className="default" onClick={clear}>
          清空记录
        </button>
      </div>
    </dialog>
  )
}
