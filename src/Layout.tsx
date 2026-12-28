import { useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { isHTML, native, type Menu, type WindowChrome } from './model'
import { keepReadingPosition } from './Reader'

interface Drag {
  target: HTMLElement
  limit: number
  pointer: number
  start: number
  width: number
  current: number
  frame: number
  guide: boolean
  restore: () => void
}

// Use the divider's own pointer capture so a drag can cross an iframe and end
// anywhere. Do not rerender the tree, article or bridge preferences on each move.
export function SidebarGrip({
  resize,
  side = 'left',
}: {
  resize: (width: number) => void
  side?: 'left' | 'right'
}) {
  const right = side === 'right'
  const direction = right ? -1 : 1
  const preview = right ? '--outline-preview' : '--preview'
  const minWidth = right ? 232 : 210
  function maxWidth(panel: HTMLElement) {
    // Match the CSS limit and leave at least 500px for the reading sheet.
    const available = right
      ? panel.closest('main')!.clientWidth - 500 - parseFloat(getComputedStyle(panel).right)
      : innerWidth <= 840
        ? innerWidth * 0.87
        : innerWidth - 500
    return Math.max(minWidth, Math.floor(Math.min(540, available)))
  }
  const fit = (width: number, limit: number) =>
    Math.max(minWidth, Math.min(limit, Math.round(width)))

  const grip = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  function sync() {
    const gripEl = grip.current
    if (!gripEl?.parentElement || drag.current) return
    gripEl.setAttribute('aria-valuenow', String(gripEl.parentElement.offsetWidth))
    gripEl.setAttribute('aria-valuemax', String(maxWidth(gripEl.parentElement)))
  }
  function finish(commit: boolean) {
    const d = drag.current
    const handle = grip.current
    if (!handle || !d) return
    drag.current = null
    cancelAnimationFrame(d.frame)
    if (handle.hasPointerCapture(d.pointer)) handle.releasePointerCapture(d.pointer)
    delete handle.dataset.dragging
    document.body.classList.remove('resizing')
    handle.style.removeProperty('--guide')
    d.target.style.removeProperty(preview)
    if (commit && d.current !== d.width) resize(d.current)
    requestAnimationFrame(() => {
      d.restore()
      sync()
      document.dispatchEvent(new Event('paper-layout'))
    })
  }
  useLayoutEffect(() => {
    const ro = new ResizeObserver(sync)
    const panel = grip.current!.parentElement!
    ro.observe(panel)
    if (right) ro.observe(panel.closest('main')!)
    sync()
    const cancel = () => finish(false)
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      }
    }
    const onResize = () => {
      cancel()
      sync()
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
    return () => {
      cancel()
      ro.disconnect()
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', escape, true)
    }
  }, [])
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return
    const handle = e.currentTarget
    const panel = handle.parentElement!
    const width = panel.offsetWidth
    handle.dataset.dragging = 'true'
    handle.setPointerCapture(e.pointerId)
    drag.current = {
      target: right ? panel.closest('main')! : panel,
      limit: maxWidth(panel),
      pointer: e.pointerId,
      start: e.clientX,
      width,
      current: width,
      frame: 0,
      guide: (document.querySelector('.article')?.childElementCount || 0) > 450,
      restore: keepReadingPosition(),
    }
    document.body.classList.add('resizing')
  }
  function update(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    d.current = fit(d.width + direction * (e.clientX - d.start), d.limit)
    if (d.frame) return
    d.frame = requestAnimationFrame(() => {
      d.frame = 0
      const handle = grip.current
      if (!handle || d !== drag.current) return
      if (d.guide) {
        handle.style.setProperty('--guide', direction * (d.current - d.width) + 'px')
      } else {
        d.target.style.setProperty(preview, d.current + 'px')
        d.restore()
      }
    })
  }
  function change(width: number) {
    const restore = keepReadingPosition()
    resize(width)
    requestAnimationFrame(restore)
  }
  function keydown(e: KeyboardEvent<HTMLDivElement>) {
    if (drag.current) return
    const delta = direction * (e.shiftKey ? 40 : 10)
    const limit = maxWidth(e.currentTarget.parentElement!)
    const x = e.currentTarget.parentElement!.offsetWidth
    const targets: Record<string, number> = {
      ArrowLeft: fit(x - delta, limit),
      ArrowRight: fit(x + delta, limit),
      Home: minWidth,
      End: limit,
      Enter: 0,
    }
    if (Object.hasOwn(targets, e.key)) {
      e.preventDefault()
      change(targets[e.key])
    }
  }
  return (
    <div
      className={right ? 'outline-grip' : 'sidebar-grip'}
      ref={grip}
      tabIndex={0}
      role="separator"
      aria-label={right ? '右栏宽度' : '侧栏宽度'}
      aria-orientation="vertical"
      aria-controls={right ? 'article-outline' : 'files'}
      aria-valuemin={minWidth}
      title={right ? '拖动调整右栏宽度，双击恢复默认' : '拖动调整侧栏宽度，双击恢复默认'}
      onPointerDown={begin}
      onPointerMove={update}
      onKeyDown={keydown}
      onPointerUp={(e) => {
        if (e.pointerId === drag.current?.pointer) {
          update(e)
          finish(true)
        }
      }}
      onLostPointerCapture={() => finish(false)}
      onPointerCancel={() => finish(false)}
      onDoubleClick={() => change(0)}
    />
  )
}

export function useRoomForOutline() {
  const [room, setRoom] = useState(false)
  useLayoutEffect(() => {
    const main = document.querySelector('main')!
    const resize = () => setRoom(main.clientWidth >= 800)
    const ro = new ResizeObserver(resize)
    ro.observe(main)
    resize()
    return () => ro.disconnect()
  }, [])
  return room
}

export function useTitlebar(
  libraryId: string | undefined,
  page: string,
  menu: Menu,
  fixed: boolean,
  hidden: boolean,
  chrome: WindowChrome,
  canGoBack: boolean,
  canGoForward: boolean,
  reviewing: boolean,
  dialogOpen: boolean,
) {
  useLayoutEffect(() => {
    const main = document.querySelector('main')!
    const bar = main.querySelector('header')!
    // Review navigation has a draggable space on either side of the buttons.
    const crumbs = bar.querySelectorAll<HTMLElement>('.breadcrumb')
    const sidebarTop = document.querySelector<HTMLElement>('.sidebar-top')
    const pane = main.querySelector<HTMLElement>('.scroller')
    const strip = main.querySelector<HTMLElement>('.reveal-strip')!
    const sideToggle = sidebarTop?.querySelector('button')
    let previous = ''
    function layout() {
      if (!window.paperChrome || document.body.classList.contains('resizing')) return
      const zones: number[][] = []
      const modal =
        dialogOpen ||
        menu === 'filters' ||
        menu === 'trust' ||
        Boolean(document.querySelector('dialog:not(.demo-window),dialog:modal'))
      const drawer = innerWidth <= 840 && !hidden
      if (!modal && sidebarTop && sideToggle && !hidden) {
        zones.push([
          chrome.leading,
          0,
          sideToggle.getBoundingClientRect().left - chrome.leading - 2,
          chrome.height,
        ])
      }
      if (!modal && !drawer && !main.hasAttribute('data-retracted')) {
        for (const crumb of crumbs) {
          const r = crumb.getBoundingClientRect()
          if (r.width > 0) zones.push([r.left, 0, r.width, chrome.height])
        }
      }
      const config = {
        zones,
        reviewing,
        hasDocument: !!page,
        canGoBack,
        canGoForward,
        markdown: !!page && !isHTML(page),
        hideButtons: hidden && !fixed && main.hasAttribute('data-retracted'),
        trackHTML: !fixed && isHTML(page) && !modal && !drawer && menu === 'none',
        start: main.getBoundingClientRect().left,
      }
      const key = JSON.stringify(config)
      if (key !== previous) {
        previous = key
        void native('titleLayout', config).catch(() => {})
      }
    }
    function retract(on: boolean) {
      if (main.hasAttribute('data-retracted') === on) return
      main.toggleAttribute('data-retracted', on)
      layout()
    }
    function show() {
      retract(false)
    }
    let previousY = Math.max(0, pane?.scrollTop || 0)
    const realign = () => {
      previousY = Math.max(0, pane?.scrollTop || 0)
    }
    function scroll() {
      if (!pane || document.body.classList.contains('resizing')) return
      const y = Math.max(0, pane.scrollTop)
      if (y <= chrome.height) {
        show()
        previousY = y
        return
      }
      if (Math.abs(y - previousY) < 10) return
      retract(y > previousY)
      previousY = y
    }
    function onWheel(e: Event) {
      const down = (e as CustomEvent<string>).detail === 'down'
      retract(down)
    }
    show()
    if (!fixed && menu === 'none') {
      pane?.addEventListener('paper-reflow', realign)
      pane?.addEventListener('paper-edited', show)
      pane?.addEventListener('scroll', scroll, { passive: true })
      document.addEventListener('paper-html-scroll', onWheel)
    }
    strip.addEventListener('pointerenter', show)
    bar.addEventListener('focusin', show)
    document.addEventListener('paper-layout', layout)
    const ro = new ResizeObserver(layout)
    crumbs.forEach((crumb) => ro.observe(crumb))
    ro.observe(main)
    if (sidebarTop) ro.observe(sidebarTop)
    const dialogs = new MutationObserver(layout)
    dialogs.observe(main, { childList: true })
    if (pane) dialogs.observe(pane, { childList: true })
    layout()
    return () => {
      ro.disconnect()
      dialogs.disconnect()
      pane?.removeEventListener('paper-reflow', realign)
      pane?.removeEventListener('paper-edited', show)
      pane?.removeEventListener('scroll', scroll)
      document.removeEventListener('paper-html-scroll', onWheel)
      document.removeEventListener('paper-layout', layout)
      strip.removeEventListener('pointerenter', show)
      bar.removeEventListener('focusin', show)
    }
  }, [libraryId, page, menu, fixed, hidden, chrome, canGoBack, canGoForward, reviewing, dialogOpen])
}
