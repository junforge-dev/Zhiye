import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { native } from './model'
import { windows } from './platform'
import {
  addDrafts,
  type NewTopic,
  editTopic,
  emptyReviews,
  groupReviews,
  localDay,
  type Edit,
  type NoteLink,
  type Reminder,
  type ReviewList,
  type Topic,
} from './review'

export type ReviewView = 'cards' | 'schedule' | 'rhythm'
type Overlay =
  | { kind: 'add'; text: string; link?: NoteLink; comment?: string }
  | { kind: 'manage'; item: Topic; choose?: boolean }
  | { kind: 'reminder' }
type Change = { message: string; items: Topic[]; next?: string; from?: string }
type Undo = { items: Topic[]; focus?: string; message: string; day: string; expires?: number }

export const hasReviews = window.paperReviews === true
export const reviewPermissionHint = windows
  ? '请在「设置 → 系统 → 通知」中允许纸页发送通知。'
  : '请在「系统设置 → 通知 → 纸页」中允许通知。'
export type Reviews = ReturnType<typeof useReviews>
const stringify = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function useReviews(notify: (s: string) => void) {
  const [mode, setMode] = useState<'reading' | 'review' | 'lookup' | 'linked'>('reading')
  const [lookup, setLookup] = useState('')
  const [view, setView] = useState<ReviewView>('cards')
  const [calendarDate, setCalendarDate] = useState<string>()
  const [selected, select] = useState<string>()
  const [dialog, setDialog] = useState<Overlay>()
  const [today, setToday] = useState(() => localDay())
  const [list, setList] = useState(emptyReviews)
  const [loaded, setLoaded] = useState(false)
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(false)
  const [previous, setPrevious] = useState<Undo>()
  const [hint, setHint] = useState('')
  const [alertIssue, setAlertIssue] = useState('')
  const reading = useRef(0)
  const position = useRef<{ id: string; top: number } | undefined>(undefined)
  const lock = useRef(false)
  const latest = useRef(list)
  const groups = useMemo(() => groupReviews(list.items, today), [list.items, today])
  const chosen = useMemo(
    () => (selected ? list.items.find((t) => t.id === selected) : undefined),
    [selected, list.items],
  )
  const current = chosen || groups.due[0]
  const rhythmTopic = current || groups.future[0] || groups.paused[0]
  const highlighted = view === 'schedule' ? undefined : view === 'rhythm' ? rhythmTopic : current
  const reviewing = mode === 'review'
  const inspecting = mode === 'lookup'
  const undo = previous?.day === today ? previous : undefined

  // Keep native Undo with the first responder while editing a question or
  // searching the queue. Only a visible review can claim this menu command.
  const canUndoReview = reviewing && !!undo && !busy && !dialog
  useEffect(() => {
    if (!hasReviews || windows || !canUndoReview) return
    const report = (undo: boolean) => void native('reviewControls', { undo }).catch(() => {})
    const sync = () =>
      report(!document.activeElement?.closest('input,textarea,[contenteditable=true]'))
    document.addEventListener('focusin', sync, true)
    document.addEventListener('focusout', sync, true)
    sync()
    return () => {
      document.removeEventListener('focusin', sync, true)
      document.removeEventListener('focusout', sync, true)
      report(false)
    }
  }, [canUndoReview])

  // The reading confirmation follows the user into review without starting
  // its timer over. A later edit replaces this one-step undo.
  useEffect(() => {
    if (!previous?.expires) return
    const timer = window.setTimeout(
      () => setPrevious((value) => (value === previous ? undefined : value)),
      Math.max(0, previous.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [previous])

  const refresh = useCallback(async () => {
    if (!hasReviews) return
    const day = localDay()
    setToday(day)
    if (lock.current) return
    const ticket = ++reading.current
    try {
      const raw = await native<string>('reviewLoad')
      if (ticket !== reading.current) return
      const next = JSON.parse(raw) as ReviewList
      if (next.revision !== latest.current.revision) {
        latest.current = next
        setList(next)
        setPrevious(undefined)
        setHint('')
      }
      setIssue('')
      setLoaded(true)
    } catch (error) {
      if (ticket === reading.current) setIssue('无法载入复习清单。' + stringify(error))
    }
  }, [])
  useEffect(() => {
    if (!hasReviews) return
    void refresh()
    let timer = 0
    function tick() {
      clearTimeout(timer)
      const now = new Date()
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = window.setTimeout(
        () => {
          void refresh()
          tick()
        },
        midnight.getTime() - now.getTime() + 150,
      )
    }
    tick()
    const onVisible = () => {
      if (!document.hidden) {
        void refresh()
        tick()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    document.addEventListener('paper-review-refresh', onVisible)
    if (windows) window.addEventListener('focus', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      document.removeEventListener('paper-review-refresh', onVisible)
      if (windows) window.removeEventListener('focus', onVisible)
    }
  }, [refresh])

  function show(reset = false) {
    setToday(localDay())
    setMode('review')
    setLookup('')
    if (reset) {
      setView('cards')
      setCalendarDate(undefined)
      position.current = undefined
      select(undefined)
    }
  }
  function openCard(id: string) {
    select(id)
    setView('cards')
  }
  function openDate(day: string) {
    // A selection of "today" follows the local clock across midnight.
    setCalendarDate(day === today ? undefined : day)
    setView('schedule')
  }
  function read() {
    setMode('reading')
    setLookup('')
  }
  function browse(text?: string) {
    if (!current) return
    select(current.id)
    setLookup(
      Array.from(text?.trim() || current.title)
        .slice(0, 128)
        .join('')
        .replace(/[？?。！!]+$/u, '')
        .trim(),
    )
    setMode('lookup')
  }
  function openLinked() {
    if (current) select(current.id)
    setMode('linked')
  }
  function remember(text = '', link?: NoteLink, comment?: string) {
    setDialog({
      kind: 'add',
      text: text.trim().replace(/\s+/gu, ' '),
      link,
      comment: comment?.trim(),
    })
  }
  function close() {
    if (!lock.current) setDialog(undefined)
  }

  // Publish an edit and advance only after the native host confirms its atomic save.
  async function persist(items: Topic[], reminder = list.reminder) {
    if (lock.current) throw new Error('正在保存，请稍候')
    if (!loaded || issue) throw new Error(issue || '正在读取清单，请稍候')
    if (latest.current.revision !== list.revision) throw new Error('复习清单已更新，请重新操作')
    lock.current = true
    setBusy(true)
    ++reading.current
    try {
      const next: ReviewList = { version: 1, revision: crypto.randomUUID(), items, reminder }
      const ok = await native('reviewSave', {
        state: JSON.stringify(next),
        revision: list.revision,
      })
      if (!ok) throw new Error('请检查可用空间与权限')
      latest.current = next
      setList(next)
    } catch (error) {
      if (stringify(error).includes('reviewConflict')) {
        lock.current = false
        await refresh()
        throw new Error('另一窗口已更新清单，已重新载入，请重试')
      }
      throw new Error('保存失败。' + stringify(error))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function commit(change: Change) {
    await persist(change.items)
    setDialog(undefined)
    select(change.next)
    setHint('')
    if (!reviewing) notify('')
    setPrevious({
      message: change.message,
      items: list.items,
      focus: change.from,
      day: localDay(),
      expires: reviewing ? undefined : Date.now() + 8000,
    })
  }
  async function add(drafts: NewTopic[]) {
    const day = localDay()
    setToday(day)
    const change = addDrafts(list.items, drafts, day)
    await commit({
      ...change,
      from: current?.id,
      next: reviewing && !current ? change.first : current?.id,
    })
  }
  async function edit(item: Topic, action: Edit) {
    const day = localDay()
    setToday(day)
    const change = editTopic(list.items, item, action, day)
    const keep =
      (action.kind === 'update' && action.progress !== 'pause') ||
      action.kind === 'today' ||
      action.kind === 'resume'
    await commit({ ...change, from: item.id, next: keep ? item.id : undefined })
  }
  function quick(item: Topic, action: Edit) {
    if (!lock.current) void edit(item, action).catch((e) => notify(stringify(e)))
  }
  async function revert() {
    if (!undo || lock.current) return
    if (undo.day !== localDay() || (undo.expires && Date.now() >= undo.expires)) {
      setPrevious(undefined)
      return
    }
    try {
      await persist(undo.items)
      setPrevious(undefined)
      select(undo.focus)
      if (reviewing) setHint('已撤销')
      else notify('已撤销')
    } catch (error) {
      notify(stringify(error))
    }
  }
  async function reminder(value: Reminder) {
    const status = value.enabled ? await native<string>('reviewRequest') : ''
    if (value.enabled) {
      if (status !== 'allowed' && status !== 'running') {
        const message = reviewPermissionHint + '仍可在侧栏查看复习数量。'
        setAlertIssue(message)
        throw new Error(message)
      }
    }
    setAlertIssue('')
    await persist(list.items, value)
    setDialog(undefined)
    notify(
      !value.enabled
        ? '已关闭系统提醒'
        : status === 'running'
          ? '纸页运行时，将在 ' + value.time + ' 提醒'
          : '有可复习的重点时，将在 ' + value.time + ' 提醒',
    )
  }
  return {
    mode,
    view,
    setView,
    highlighted,
    rhythmTopic,
    openCard,
    calendarDate: calendarDate ?? today,
    openDate,
    reviewing,
    inspecting,
    lookup,
    position,
    show,
    read,
    browse,
    openLinked,
    dialog,
    setDialog,
    close,
    remember,
    today,
    current,
    select,
    groups,
    list,
    loaded,
    issue,
    busy,
    refresh,
    undo,
    revert,
    add,
    edit,
    quick,
    reminder,
    alertIssue,
    setAlertIssue,
    hint,
    dismiss: () => {
      setPrevious(undefined)
      setHint('')
    },
  }
}
