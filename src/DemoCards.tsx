import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Activity, Expand, Minimize2, Play, RotateCcw, ShieldCheck, Square } from 'lucide-react'
import type { DemoSlot } from './demoSlots'
import { demoDocument, demoTheme, type DemoTheme } from './demoDocument'
import { native, normalized } from './model'
import { windows } from './platform'
import './demo.css'

type Reader = {
  id: string
  path: string
  theme: DemoTheme
  remember: () => () => void
}

function DemoFrame({
  slot,
  id,
  path,
  theme,
  remember,
  shrink,
  body,
}: Reader & {
  slot: DemoSlot
  body: string
  shrink: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [failure, setFailure] = useState<{ text: string; missing: boolean }>()
  const [ready, setReady] = useState(false)
  const currentTheme = useRef(theme)
  const onEscape = useRef(shrink)
  currentTheme.current = theme
  onEscape.current = shrink

  useEffect(() => {
    const el = frame.current!
    let active = true
    let scheduled = 0
    let height = 0
    let error = false
    const fail = (text: string, missing = false) => {
      if (!active || error) return
      error = true
      setFailure({ text, missing })
      setReady(true)
    }
    const timeout = window.setTimeout(() => fail('加载超时，请重新运行。', true), 12000)
    function fit() {
      if (scheduled) cancelAnimationFrame(scheduled)
      scheduled = 0
      if (!active || !el.isConnected || !height || el.height === String(height)) return
      const restore = remember()
      el.height = String(height)
      restore()
    }
    function receive(e: MessageEvent) {
      // A sandbox without allow-same-origin has an opaque origin. Authorize
      // only this live contentWindow, and accept no native commands or HTML.
      if (!active || e.source !== el.contentWindow || !e.source || e.data?.channel !== 'paper-demo')
        return
      const { event, value } = e.data
      if (event === 'height' && Number.isFinite(value) && value > 0) {
        const first = !height
        height = Math.min(1600, Math.max(30, Math.ceil(value)))
        if (first || document.hidden) fit()
        else if (!scheduled) scheduled = requestAnimationFrame(fit)
      } else if (event === 'ready') {
        clearTimeout(timeout)
        setReady(true)
      } else if (event === 'escape') onEscape.current()
      else if (event === 'error') {
        fail(
          value === 'blocked'
            ? '已拦截外部资源或不支持的操作。请将图形、样式和脚本写在演示块里。'
            : '演示运行出错，显示结果可能不完整。请检查演示内容后重新运行。',
        )
      }
    }
    document.addEventListener('visibilitychange', fit)
    window.addEventListener('message', receive)
    const html = demoDocument(
      body,
      demoTheme(currentTheme.current, slot.host),
      slot.attachment !== undefined,
    )
    native<string>('inlineDemo', { id, path, document: html })
      .then((url) => {
        if (!active) return
        const valid = windows
          ? /^https:\/\/[0-9a-f]{32}\.demo\.zhiye\.invalid\/index\.html$/
          : /^paperdemo:\/\/[0-9a-f-]+\/index\.html$/
        if (!valid.test(url)) {
          fail('无法载入演示，请重新运行。', true)
          return
        }
        el.src = url
      })
      .catch(() => fail('演示未能载入，请重新运行。', true))
    return () => {
      active = false
      clearTimeout(timeout)
      cancelAnimationFrame(scheduled)
      document.removeEventListener('visibilitychange', fit)
      window.removeEventListener('message', receive)
    }
  }, [slot, id, path, remember, body])

  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(demoTheme(theme, slot.host), '*')
  }, [theme, slot, ready])
  return (
    <div
      className="demo-stage"
      data-standalone={slot.attachment !== undefined || undefined}
      data-skip-find=""
    >
      {!ready && (
        <div className="demo-loading" role="status">
          正在加载演示…
        </div>
      )}
      {failure && (
        <div className="demo-error" role="status">
          {failure.text}
        </div>
      )}
      {!failure?.missing && (
        <iframe
          title={slot.title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          allow="camera 'none'; microphone 'none'; geolocation 'none'; fullscreen 'none'"
          ref={frame}
          height={slot.height || 150}
        />
      )}
    </div>
  )
}

function DemoCard({
  slot,
  count,
  group,
  runAll,
  ...reader
}: Reader & {
  slot: DemoSlot
  count: number
  group: number
  runAll: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  const [running, setRunning] = useState(false)
  const [stopped, setStopped] = useState(0)
  const [revision, setRevision] = useState(0)
  const [large, setLarge] = useState(false)
  const [html, setHtml] = useState<string | undefined>(
    slot.attachment === undefined ? slot.source : undefined,
  )
  const [message, setMessage] = useState('')
  const queued = !running && group > stopped
  const { remember } = reader
  const afterLayout = useRef<(() => void) | null>(null)

  // A lazy card immediately above the viewport can change height twice:
  // when inserting the loading frame, and when the frame reports its size.
  // Restore the same reading edge before the browser paints either change.
  useLayoutEffect(() => {
    afterLayout.current?.()
    afterLayout.current = null
  })

  useEffect(() => {
    if (!queued) return
    let active = true
    const io = new IntersectionObserver(
      (entries) => {
        if (active && entries.some((entry) => entry.isIntersecting)) {
          io.disconnect()
          afterLayout.current = remember()
          setRunning(true)
        }
      },
      { root: slot.host.closest('.scroller'), rootMargin: '200px 0px' },
    )
    io.observe(slot.host)
    return () => {
      active = false
      io.disconnect()
    }
  }, [queued, slot, remember])

  useLayoutEffect(
    () => () => {
      // An external edit may have removed an expanded card.
      if (slot.host.style.height) {
        slot.host.style.height = ''
        document.dispatchEvent(new Event('paper-layout'))
      }
    },
    [slot],
  )

  function resize(expand: boolean) {
    const d = dialog.current
    if (!d || !d.isConnected || d.matches(':modal') === expand) return
    const pane = slot.host.closest('.scroller')
    const y = pane?.scrollTop
    const restore = reader.remember()
    // Promote the *same* dialog to the top layer. Reparenting or cloning an
    // iframe would reload the page and lose slider values and canvas state.
    if (expand) {
      slot.host.style.height = slot.host.getBoundingClientRect().height + 'px'
      d.open = false
      d.showModal()
    } else {
      d.close()
      d.open = true
      slot.host.style.height = ''
    }
    setLarge(expand)
    expandButton.current?.focus({ preventScroll: true })
    if (pane && y !== undefined) pane.scrollTop = y
    restore()
    document.dispatchEvent(new Event('paper-layout'))
  }
  const expand = useEffectEvent(() => resize(true))
  useLayoutEffect(() => {
    const open = () => expand()
    slot.host.addEventListener('paper-expand-demo', open)
    return () => slot.host.removeEventListener('paper-expand-demo', open)
  }, [slot])

  // Load a snapshot only on demand. Any change revokes the current approval.
  const loaded = useEffectEvent((text?: string) => {
    if (text && html === text) return
    if (!text || html !== undefined) {
      afterLayout.current = remember()
      setStopped(group)
      setRunning(false)
      setMessage(
        text
          ? '附件已更新，请确认后重新运行'
          : '无法读取 HTML 附件，请检查路径并打开同时包含笔记与附件的文件夹',
      )
    } else setMessage('')
    setHtml(text)
  })
  const requested = running || html !== undefined || !!message
  useEffect(() => {
    if (slot.attachment === undefined || !requested) return
    const attachment = slot.attachment
    let request = 0
    async function check(event?: Event) {
      const changes = (event as CustomEvent<Set<string>> | undefined)?.detail
      if (changes && !changes.has(normalized(attachment))) return
      const serial = ++request
      try {
        const text = await native<string>('readEmbedded', {
          id: reader.id,
          path: reader.path,
          attachment,
        })
        if (serial === request) loaded(text.trim() ? text : undefined)
      } catch {
        if (serial === request) loaded()
      }
    }
    if (html === undefined && !message) void check()
    document.addEventListener('paper-check-attachments', check)
    return () => {
      ++request
      document.removeEventListener('paper-check-attachments', check)
    }
  }, [slot, reader.id, reader.path, requested, html, message])

  function play() {
    afterLayout.current = remember()
    setMessage('')
    setRunning(true)
    setRevision((r) => r + 1)
  }
  function stop() {
    resize(false)
    afterLayout.current = remember()
    setStopped(group)
    setRunning(false)
  }
  const label = large ? '还原演示' : '放大演示'
  const pageTitle =
    slot.attachment && /\.html?$/i.test(slot.title) && html
      ? /<title(?:\s[^>]*)?>([^<]{1,180})<\/title>/i
          .exec(html.slice(0, 8192))?.[1]
          .trim()
          .replaceAll('&amp;', '&')
      : ''
  const title = pageTitle || slot.title
  return (
    <dialog
      className="demo-window"
      data-running={running || undefined}
      ref={dialog}
      open
      aria-label={title}
      role={large ? 'dialog' : 'group'}
      onCancel={(e) => {
        e.preventDefault()
        resize(false)
      }}
      onClick={(event) => {
        if (!large || event.target !== dialog.current) return
        const rect = dialog.current.getBoundingClientRect()
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          resize(false)
      }}
    >
      <div className="demo-cap">
        <Activity className="demo-icon" aria-hidden />
        <span className="demo-name" title={slot.attachment || title}>
          {title}
        </span>
        <div className="demo-actions" data-skip-find="">
          {running ? (
            <>
              <button type="button" title="重新运行" aria-label="重新运行" onClick={play}>
                <RotateCcw />
              </button>
              <button
                ref={expandButton}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => resize(!large)}
              >
                {large ? <Minimize2 /> : <Expand />}
              </button>
              <button
                type="button"
                className="demo-stop"
                title="停止演示"
                aria-label="停止演示"
                onClick={stop}
              >
                <Square />
              </button>
            </>
          ) : (
            <>
              {large && (
                <button
                  type="button"
                  title={label}
                  aria-label={label}
                  ref={expandButton}
                  onClick={() => resize(false)}
                >
                  <Minimize2 />
                </button>
              )}
              <button type="button" className="demo-play" aria-label="运行演示" onClick={play}>
                <Play />
                运行
              </button>
            </>
          )}
        </div>
        {!running && (
          <div className="demo-consent" data-skip-find="">
            <span>
              <ShieldCheck />
              {message ||
                (queued
                  ? '即将加载'
                  : slot.attachment !== undefined
                    ? '仅运行你信任的本地附件'
                    : '仅运行你信任的代码')}
            </span>
            {count > 1 && !group && (
              <button
                type="button"
                onClick={() => {
                  afterLayout.current = remember()
                  runAll()
                }}
              >
                运行本篇全部 {count} 段
              </button>
            )}
            {queued && (
              <button type="button" onClick={stop}>
                取消
              </button>
            )}
          </div>
        )}
      </div>
      {running && html === undefined && (
        <div className="demo-error" role="status">
          正在读取本地附件…
        </div>
      )}
      {running && html !== undefined && (
        <DemoFrame
          {...reader}
          slot={slot}
          body={html}
          key={revision}
          shrink={() => resize(false)}
        />
      )}
    </dialog>
  )
}

export function DemoCards({ slots, ...reader }: Reader & { slots: DemoSlot[] }) {
  const [group, setGroup] = useState(0)
  return slots.map((slot, i) =>
    createPortal(
      <DemoCard
        {...reader}
        slot={slot}
        count={slots.length}
        group={group}
        runAll={() => setGroup(1)}
      />,
      slot.host,
      String(i),
    ),
  )
}
