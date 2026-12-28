import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  Bell,
  CalendarDays,
  ChevronDown,
  Copy,
  ListPlus,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { native } from './model'
import { formulaSelection } from './annotationDom'
import { BatchReview, useReviewBatch } from './BatchReview'
import { NoteChoice, NotePicker, noteTitle, type Notebook } from './NotePicker'
import { pastedQuestions, type NoteLink } from './review'
import { RecallQuestions, type QuestionEditor } from './RecallQuestions'
import { reviewPermissionHint, type Reviews } from './useReviews'
import { shortcut, shiftShortcut } from './platform'

export function selectedPrompt() {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return ''
  const range = selection.getRangeAt(0)
  const el = range.commonAncestorContainer
  const parent = el instanceof Element ? el : el.parentElement
  const article = parent?.closest<HTMLElement>('article.article')
  if (!article || parent?.closest('.demo-slot')) return ''
  return (formulaSelection(article, range) ?? selection.toString()).trim()
}

type Selection = { x: number; y: number; text: string }

export function ReviewSelection({
  add,
  dismiss,
  notify,
}: {
  add: (text: string) => void
  dismiss: () => void
  notify: (s: string) => void
}) {
  const [target, open] = useState<Selection>()
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const context = (event: globalThis.MouseEvent) => {
      const el = event.target as Element
      if (
        !el.closest('article.article') ||
        el.closest('.demo-slot') ||
        document.querySelector('dialog:modal')
      )
        return
      const text = selectedPrompt()
      if (!text) return
      event.preventDefault()
      dismiss()
      open({ text, x: event.clientX, y: event.clientY })
    }
    document.addEventListener('contextmenu', context)
    return () => document.removeEventListener('contextmenu', context)
  }, [dismiss])
  useLayoutEffect(() => {
    if (!target || !panel.current) return
    const el = panel.current
    el.style.left = Math.max(8, Math.min(target.x + 1, innerWidth - el.offsetWidth - 8)) + 'px'
    el.style.top = Math.max(8, Math.min(target.y + 1, innerHeight - el.offsetHeight - 8)) + 'px'
    const close = () => open(undefined)
    const key = (e: globalThis.KeyboardEvent) => {
      if (['Escape', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape' || e.key === 'Tab') close()
        else {
          const items = el.querySelectorAll('button')
          const index = Array.from(items).findIndex((x) => x === document.activeElement)
          items[
            index < 0
              ? e.key === 'ArrowUp'
                ? items.length - 1
                : 0
              : (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
          ].focus()
        }
      } else if (e.metaKey || e.ctrlKey) close()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [target])
  if (!target) return null
  return (
    <div
      data-popup
      className="context-layer"
      onContextMenu={(e) => {
        e.preventDefault()
        open(undefined)
      }}
      onClickCapture={(e) => {
        if (e.ctrlKey || e.button !== 0) {
          e.preventDefault()
          e.stopPropagation()
        } else if (e.target === e.currentTarget) open(undefined)
      }}
    >
      <section
        ref={panel}
        className="popover context review-selection"
        role="menu"
        aria-label="选中文字"
      >
        <button
          role="menuitem"
          onClick={() => {
            open(undefined)
            void native('copy', { text: target.text })
              .then((ok) => {
                if (!ok) notify('复制失败')
              })
              .catch(() => notify('复制失败'))
          }}
        >
          <Copy />
          复制<kbd>{shortcut('C')}</kbd>
        </button>
        <button
          role="menuitem"
          className="remember-selection"
          onClick={() => {
            open(undefined)
            add(target.text)
          }}
        >
          <ListPlus />
          添加到复习<kbd>{shiftShortcut('N')}</kbd>
        </button>
      </section>
    </div>
  )
}

export function ReviewDialog({
  reviews: r,
  book,
  chooseLibrary,
}: {
  reviews: Reviews
  book: Notebook
  chooseLibrary: () => void
}) {
  const dialog = r.dialog!
  const modal = useRef<HTMLDialogElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const [below, setBelow] = useState(0)
  const multiple = useReviewBatch(r.list.items)
  const name = useRef<HTMLInputElement>(null)
  const questions = useRef<QuestionEditor>(null)
  const item = dialog.kind === 'manage' ? dialog.item : undefined
  const originalLink = dialog.kind === 'add' ? dialog.link : item?.link
  const initialTitle =
    dialog.kind === 'add'
      ? dialog.text || (originalLink ? noteTitle(originalLink.path) : '')
      : item?.title
  const suggested = useRef(dialog.kind === 'add' && !dialog.text ? initialTitle : '')
  const [link, setLink] = useState(originalLink)
  const [picking, picker] = useState(dialog.kind === 'manage' && !!dialog.choose)
  const [batch, setBatch] = useState(false)
  const appending = batch && multiple.plan.appended > 0
  const [removing, confirm] = useState(false)
  const [error, fail] = useState('')
  const [pending, setPending] = useState(false)
  const [permission, status] = useState('')
  const [remind, setReminder] = useState(r.list.reminder)
  const composing = useRef(false)
  const justCommitted = useRef(-Infinity)
  const title = removing
    ? '移除这条复习？'
    : dialog.kind === 'add'
      ? batch
        ? '批量添加复习'
        : '添加复习'
      : item
        ? '编辑复习'
        : '复习提醒'
  const busy = r.busy || pending
  const composer = dialog.kind !== 'reminder'
  const single = composer && !batch && !picking && !removing
  useLayoutEffect(() => {
    if (!single) return
    const viewport = scroll.current!
    const rows = viewport.querySelector('.question-list')!
    const update = () => {
      const edge = viewport.getBoundingClientRect().bottom
      setBelow(
        rows.children.length < 2
          ? 0
          : Array.from(rows.children).filter((row) => row.getBoundingClientRect().bottom > edge + 1)
              .length,
      )
    }
    const observer = new ResizeObserver(update)
    observer.observe(viewport)
    observer.observe(rows)
    viewport.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      viewport.removeEventListener('scroll', update)
    }
  }, [single])
  useLayoutEffect(() => {
    const d = modal.current!
    // Give the neutral heading initial focus so Return cannot dismiss a reminder.
    const heading = d.querySelector<HTMLElement>('.reminder-title')
    heading?.setAttribute('autofocus', '')
    d.showModal()
    if (heading && document.activeElement !== heading) heading.focus({ preventScroll: true })
    document.dispatchEvent(new Event('paper-layout'))
    return () => {
      d.close()
      document.dispatchEvent(new Event('paper-layout'))
    }
  }, [])
  useLayoutEffect(() => {
    if (!picking && batch && multiple.origin.current?.isConnected) {
      const source = multiple.origin.current
      multiple.origin.current = null
      source.focus({ preventScroll: true })
      source.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return
    }
    const input = picking
      ? modal.current?.querySelector<HTMLInputElement>('.note-picker input')
      : removing
        ? modal.current?.querySelector<HTMLButtonElement>('.cancel-removal')
        : batch
          ? multiple.field.current
          : name.current
    input?.focus({ preventScroll: true })
    if (input === name.current && name.current) {
      const el = name.current
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [batch, picking, removing])
  useEffect(() => {
    if (dialog.kind !== 'reminder') return
    let live = true
    const check = () =>
      void native<string>('reviewStatus')
        .then((v) => {
          if (live) status(v)
        })
        .catch(() => {})
    check()
    window.addEventListener('focus', check)
    return () => {
      live = false
      window.removeEventListener('focus', check)
    }
  }, [dialog.kind])

  function close() {
    if (busy) return
    fail('')
    if (picking) {
      multiple.setTarget(undefined)
      picker(false)
    } else if (removing) confirm(false)
    else r.close()
  }
  function choose(value?: NoteLink) {
    if (batch && multiple.target !== undefined) {
      multiple.attach(multiple.target, value)
      multiple.setTarget(undefined)
      picker(false)
      fail('')
      return
    }
    const field = name.current
    if (value && field && !item && (!field.value.trim() || field.value === suggested.current)) {
      suggested.current = field.value = noteTitle(value.path)
    }
    setLink(value)
    picker(false)
    fail('')
  }
  function submit(progress?: 'pause' | 'resume') {
    if (busy || picking) return
    fail('')
    setPending(true)
    async function save() {
      if (dialog.kind === 'reminder') {
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(remind.time))
          throw new Error('请选择有效的提醒时间')
        return r.reminder(remind)
      }
      if (removing && item) return r.edit(item, { kind: 'remove' })
      if (batch) return r.add(multiple.content.drafts)
      const title = name.current!.value.trim() || (link ? noteTitle(link.path) : '')
      const prompts = questions.current!.values()
      if (item)
        return r.edit(item, {
          kind: 'update',
          title,
          link: link || null,
          questions: prompts,
          progress,
        })
      return r.add([{ title, link, questions: prompts }])
    }
    void save()
      .catch((e) => {
        fail(e instanceof Error ? e.message : String(e))
      })
      .finally(() => setPending(false))
  }
  function key(e: KeyboardEvent) {
    const event = e.nativeEvent
    if (composing.current || event.isComposing || event.keyCode === 229) {
      e.stopPropagation()
      return
    }
    if (performance.now() - justCommitted.current < 75 && ['Enter', 'Escape'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (picking || removing || !composer || e.key !== 'Enter') return
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) submit()
    } else if (e.target === name.current) {
      e.preventDefault()
      if (!e.repeat) questions.current?.focus()
    }
  }

  return (
    <dialog
      className="modal review-dialog"
      data-popup
      ref={modal}
      aria-labelledby="review-title"
      data-composer={(composer && !removing) || undefined}
      data-batch={(batch && !picking) || undefined}
      onCancel={(e) => {
        e.preventDefault()
        if (!composing.current && performance.now() - justCommitted.current >= 75) close()
      }}
      onKeyDownCapture={key}
      onKeyUp={() => {
        justCommitted.current = -Infinity
      }}
      onCompositionStart={() => {
        composing.current = true
      }}
      onCompositionEnd={() => {
        composing.current = false
        justCommitted.current = performance.now()
      }}
      onInput={() => fail('')}
    >
      {picking && (
        <NotePicker
          key={book.key}
          book={book}
          selected={
            batch && multiple.target !== undefined
              ? multiple.content.drafts[multiple.target]?.link
              : link
          }
          pick={choose}
          cancel={close}
          chooseLibrary={chooseLibrary}
        />
      )}
      <div hidden={picking} className="review-editor">
        <div className="panel-head" id={picking ? undefined : 'review-title'}>
          {dialog.kind === 'add' ? <ListPlus /> : dialog.kind === 'reminder' ? <Bell /> : null}
          {composer ? (
            title
          ) : (
            <span className="reminder-title" tabIndex={-1}>
              {title}
            </span>
          )}
          <span className="stretch" />
          {single && below > 0 && (
            <button
              className="questions-below"
              title={`下方还有 ${below} 题，点击查看`}
              onClick={() => scroll.current?.scrollBy({ top: scroll.current.clientHeight * 0.85 })}
            >
              <ChevronDown />
              还有 {below} 题
            </button>
          )}
          {dialog.kind === 'add' && (
            <button
              className="batch-mode"
              disabled={busy}
              onClick={() => {
                if (!batch) {
                  const title = name.current?.value.trim()
                  multiple.begin(
                    title
                      ? {
                          title,
                          questions: questions.current?.values().filter((q) => q.trim()),
                          link,
                        }
                      : undefined,
                  )
                }
                setBatch(!batch)
                fail('')
              }}
            >
              {batch ? '单条添加' : '批量添加'}
            </button>
          )}
          <button aria-label="关闭" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        {composer ? (
          <div className="composer-body" hidden={removing}>
            <div className="composer-scroll" ref={scroll}>
              <div hidden={batch}>
                <label className="review-label" htmlFor="review-name">
                  标题
                </label>
                <input
                  id="review-name"
                  type="text"
                  ref={name}
                  defaultValue={initialTitle}
                  spellCheck={false}
                  onPaste={(e) => {
                    const el = e.currentTarget
                    if (item || el.value.trim()) return
                    const lines = e.clipboardData
                      .getData('text/plain')
                      .split(/\r\n?|\n|\u2028|\u2029/u)
                      .map((value) => value.trim())
                      .filter(Boolean)
                    if (lines.length < 2) return
                    const [heading, ...rest] = lines
                    if (questions.current?.replaceEmpty(pastedQuestions(rest.join('\n')))) {
                      e.preventDefault()
                      el.value = heading.replace(/^#{1,6}\s+/u, '')
                    }
                  }}
                  placeholder={link ? noteTitle(link.path) : '例如，CT 窗宽与窗位'}
                />
                <RecallQuestions
                  ref={questions}
                  initial={item?.questions}
                  comment={dialog.kind === 'add' ? dialog.comment : undefined}
                  fail={fail}
                  active={!picking && !batch && !removing}
                />
                <p className="question-hint">按回车添加下一题，也可粘贴多行问题。</p>
              </div>
              {dialog.kind === 'add' && (
                <div hidden={!batch}>
                  <BatchReview
                    batch={multiple}
                    disabled={busy}
                    select={(index) => {
                      multiple.setTarget(index)
                      picker(true)
                    }}
                  />
                </div>
              )}
            </div>
            {!batch && (
              <NoteChoice
                book={book}
                link={link}
                choose={() => picker(true)}
                clear={() => choose()}
              />
            )}
          </div>
        ) : (
          <>
            <label className="review-setting">
              有可复习的重点时，每天提醒一次
              <input
                type="checkbox"
                role="switch"
                aria-label="开启系统通知"
                checked={remind.enabled}
                onChange={(e) => setReminder({ ...remind, enabled: e.target.checked })}
              />
            </label>
            <label className="review-setting">
              提醒时间
              <input
                aria-label="提醒时间"
                type="time"
                value={remind.time}
                disabled={!remind.enabled}
                onChange={(e) => setReminder({ ...remind, time: e.target.value })}
              />
            </label>
            <p className="hint">
              {permission === 'running'
                ? '当前仅在纸页运行时提醒。通知只显示数量。'
                : '侧栏显示今天可复习的数量。通知中不会出现笔记内容。'}
            </p>
            {!error &&
              remind.enabled &&
              (permission === 'denied' ||
                (r.alertIssue && permission !== 'allowed' && permission !== 'running')) && (
                <p className="invalid">{reviewPermissionHint}</p>
              )}
          </>
        )}
        {removing && item && (
          <>
            <p className="review-delete-title">{item.title}</p>
            <p>移除后会清除这条复习的问题和进度，笔记原文不受影响。</p>
          </>
        )}
        {(error || r.issue) && (
          <p className="invalid" role="alert">
            {error || r.issue}
          </p>
        )}
        <div className="row">
          {item && !removing ? (
            <>
              <button
                className="review-delete"
                aria-label="移除复习"
                title="移除复习"
                disabled={busy}
                onClick={() => {
                  fail('')
                  confirm(true)
                }}
              >
                <Trash2 />
              </button>
              <button
                className="review-pause"
                disabled={busy}
                onClick={() => submit(item.paused ? 'resume' : 'pause')}
              >
                {item.paused ? (
                  <>
                    <Play />
                    恢复复习
                  </>
                ) : (
                  <>
                    <Pause />
                    暂停复习
                  </>
                )}
              </button>
              <span className="stretch" />
            </>
          ) : (
            <>
              {dialog.kind === 'add' && (
                <span className="first-due">
                  <CalendarDays />
                  {appending
                    ? multiple.plan.count
                      ? '新条目明天复习'
                      : '保留原复习日期'
                    : '明天首次复习'}
                </span>
              )}
              <span className="stretch" />
              <button className={removing ? 'cancel-removal' : ''} disabled={busy} onClick={close}>
                取消
              </button>
            </>
          )}
          <button
            className={removing ? 'review-confirm-delete' : 'default'}
            disabled={
              busy ||
              !r.loaded ||
              !!r.issue ||
              (batch && ((!multiple.plan.count && !appending) || !!multiple.plan.invalid))
            }
            title={composer && !removing ? shortcut('↵') : undefined}
            onClick={() => submit()}
          >
            {appending ? (
              multiple.plan.count ? (
                '保存'
              ) : (
                '追加 ' + multiple.plan.appended + ' 题'
              )
            ) : dialog.kind === 'add' ? (
              <>
                <Plus />
                {batch
                  ? multiple.plan.count
                    ? '添加 ' + multiple.plan.count + ' 条'
                    : '批量添加'
                  : '添加'}
              </>
            ) : removing ? (
              '确认移除'
            ) : (
              '保存'
            )}
          </button>
        </div>
      </div>
    </dialog>
  )
}
