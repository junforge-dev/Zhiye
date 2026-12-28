import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  FileText,
  Link2Off,
  Bell,
  BellRing,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  Coffee,
  Ellipsis,
  History,
  ListRestart,
  PanelLeft,
  Pause,
  Plus,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import { baseName, isHTML, normalized } from './model'
import { shortcut, shiftShortcut } from './platform'
import { gradeOptions, labels, rationale, shortDate, stamp, type Topic } from './review'
import type { Reviews } from './useReviews'
import { ReviewSchedule, ReviewRhythm } from './ReviewPlan'
import { visibleLink, type Notebook } from './NotePicker'

function UndoButton({ reviews: r }: { reviews: Reviews }) {
  return (
    <button
      className="review-undo"
      title={r.reviewing ? '撤销  ' + shortcut('Z') : '撤销'}
      disabled={r.busy}
      onClick={() => void r.revert()}
    >
      <Undo2 />
      撤销
    </button>
  )
}

export function ReviewReadingFeedback({ reviews: r }: { reviews: Reviews }) {
  if (!r.undo?.expires) return null
  return (
    <div className="toast reading-review-feedback" role="status">
      <span>{r.undo.message}</span>
      <UndoButton reviews={r} />
    </div>
  )
}

const reviewViews = [
  ['cards', '复习卡片', '卡片'],
  ['schedule', '日程总览', '日程'],
  ['rhythm', '复习节奏', '节奏'],
] as const

export function ReviewBar({
  reviews: r,
  hidden,
  act,
}: {
  reviews: Reviews
  hidden: boolean
  act: (key: string) => void
}) {
  const enabled = r.list.reminder.enabled
  return (
    <header className="review-header">
      {hidden && (
        <button
          title={'显示侧边栏  ' + shortcut('B')}
          aria-label="显示侧边栏"
          onClick={() => act('sidebar')}
        >
          <PanelLeft />
        </button>
      )}
      <button
        className="review-return"
        aria-label="返回阅读"
        onClick={() => act('reviewExit')}
        title={'返回阅读  ' + shiftShortcut('R')}
      >
        <ArrowLeft />
        <span>返回阅读</span>
      </button>
      <div className="breadcrumb" />
      <div className="review-tabs" role="group" aria-label="复习视图">
        {reviewViews.map(([key, label, short]) => (
          <button
            key={key}
            data-view={key}
            aria-label={label}
            title={label}
            aria-pressed={r.view === key}
            onClick={() => r.setView(key)}
          >
            <span>{label}</span>
            <span>{short}</span>
          </button>
        ))}
      </div>
      <div className="breadcrumb" />
      <button
        className="review-alerts"
        aria-label="复习提醒"
        aria-pressed={enabled}
        title={r.alertIssue || (enabled ? '复习提醒 · ' + r.list.reminder.time : '复习提醒')}
        data-issue={(!!r.alertIssue && enabled) || undefined}
        onClick={() => act('reviewReminder')}
      >
        {enabled ? <BellRing /> : <Bell />}
      </button>
      <button
        className="review-new"
        aria-label="添加复习"
        disabled={!r.loaded || !!r.issue}
        onClick={() => r.remember()}
        title={'添加复习  ' + shiftShortcut('N')}
      >
        <Plus />
        <span>添加复习</span>
      </button>
    </header>
  )
}

function TopicGroup({
  title,
  topics,
  repeated,
  r,
  pick,
  searching,
}: {
  title: string
  topics: Topic[]
  repeated: ReadonlySet<string>
  r: Reviews
  pick: (id: string) => void
  searching: boolean
}) {
  const [folded, fold] = useState(false)
  const [limit, extend] = useState(100)
  const collapsed = folded && !searching
  const activeIndex = topics.findIndex((t) => t.id === r.highlighted?.id)
  const count = Math.max(limit, activeIndex + 1)
  if (!topics.length) return null
  return (
    <section className="topic-group">
      <button
        className="topic-heading"
        aria-expanded={!collapsed}
        onClick={() => fold(!folded)}
        disabled={searching}
      >
        {collapsed ? <ChevronRight /> : <ChevronDown />}
        {title}
        <small>{topics.length}</small>
      </button>
      {!collapsed &&
        topics.slice(0, count).map((t) => {
          const active = t.id === r.highlighted?.id
          const when = t.paused ? '已暂停' : t.due <= r.today ? '今天' : stamp(t.due, r.today)
          const detail = repeated.has(t.title) ? t.questions?.join(' · ') || '仅标题' : ''
          return (
            <button
              key={t.id}
              className="topic-row"
              title={t.title + ' · ' + when + (detail && '\n' + detail)}
              aria-current={active}
              onClick={() => pick(t.id)}
            >
              <span>
                {t.title}
                {detail && <small className="topic-detail truncate">{detail}</small>}
              </span>
              {!t.paused && t.due > r.today && <small>{shortDate(t.due, r.today)}</small>}
            </button>
          )
        })}
      {!collapsed && count < topics.length && (
        <button className="topic-more" onClick={() => extend(count + 100)}>
          显示更多
        </button>
      )}
    </section>
  )
}

export function ReviewQueue({
  reviews: r,
  query,
  pick,
}: {
  reviews: Reviews
  query: string
  pick: (id: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const repeated = useMemo(() => {
    const seen = new Set<string>()
    const duplicate = new Set<string>()
    for (const item of r.list.items) {
      if (seen.has(item.title)) duplicate.add(item.title)
      else seen.add(item.title)
    }
    return duplicate
  }, [r.list.items])
  const groups = useMemo(() => {
    const words = normalized(query.trim()).split(/\s+/)
    function result(items: Topic[]) {
      return query.trim()
        ? items.filter((t) => {
            const text = normalized([t.title, ...(t.questions || []), t.link?.path].join(' '))
            return words.every((w) => text.includes(w))
          })
        : items
    }
    return [
      ['今天', result(r.groups.due)],
      ['接下来', result(r.groups.future)],
      ['已暂停', result(r.groups.paused)],
    ] as const
  }, [r.groups, query])
  useLayoutEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('.topic-row[aria-current=true]')
    if (current && list.current) {
      const box = current.getBoundingClientRect(),
        bounds = list.current.getBoundingClientRect()
      if (box.top < bounds.top || box.bottom > bounds.bottom)
        current.scrollIntoView({ block: 'nearest' })
    }
  }, [r.highlighted?.id, query])
  return (
    <div className="review-queue" ref={list} aria-label="复习清单" id="review-queue">
      {groups.map(([title, items]) => (
        <TopicGroup
          key={title}
          title={title}
          topics={items}
          repeated={repeated}
          r={r}
          pick={pick}
          searching={!!query.trim()}
        />
      ))}
      {r.loaded && !groups.some((g) => g[1].length) && (
        <p className="tree-empty">
          {query.trim() ? '没有匹配的复习记录' : '添加后会按复习日期排列'}
        </p>
      )}
    </div>
  )
}

type ReviewAction = (key: string, value?: string) => void

function Browse({ act, linked }: { act: ReviewAction; linked?: string }) {
  const [text, setText] = useState('')
  useEffect(() => {
    function selection() {
      const selected = window.getSelection()
      const node =
        selected?.rangeCount && !selected.isCollapsed
          ? selected.getRangeAt(0).commonAncestorContainer
          : null
      const parent = node instanceof Element ? node : node?.parentElement
      setText(
        parent?.closest('.recall-list p, .review-question h2') ? selected!.toString().trim() : '',
      )
    }
    document.addEventListener('selectionchange', selection)
    return () => document.removeEventListener('selectionchange', selection)
  }, [])
  const scope = linked && !isHTML(linked) ? '关联笔记' : '笔记库'
  return (
    <button
      className="review-browse"
      title={text ? `在${scope}中查找「${text}」` : '按标题查笔记，也可以先选中问题中的关键词'}
      onMouseDown={(e) => {
        if (text) e.preventDefault()
      }}
      onClick={() => act('reviewLookup', text || undefined)}
    >
      <Search />
      {text ? '查所选' : '查笔记'}
    </button>
  )
}

function Grade({
  topic,
  r,
  act,
  linked,
}: {
  topic: Topic
  r: Reviews
  act: ReviewAction
  linked?: string
}) {
  return (
    <>
      <div className="review-grades" role="group" aria-label="这次回想得怎么样">
        {gradeOptions(topic, r.today).map(({ rating: grade, gap, date: next }) => {
          return (
            <button
              key={grade}
              className={'review-grade ' + grade}
              disabled={r.busy}
              data-grade={grade}
              onClick={() => r.quick(topic, { kind: 'grade', rating: grade })}
            >
              <strong>{labels[grade]}</strong>
              <span>
                {gap === 1 ? '明天' : gap + ' 天后'}
                <i> · </i>
                <time dateTime={next}>{stamp(next, r.today)}</time>
              </span>
            </button>
          )
        })}
      </div>
      <div className="review-secondary">
        <Browse key={topic.id} act={act} linked={linked} />
        <button
          className="review-defer"
          disabled={r.busy}
          title="只改日期，保留原来的进度"
          onClick={() => r.quick(topic, { kind: 'defer' })}
        >
          <Clock3 />
          明天再看
        </button>
      </div>
    </>
  )
}

function EmptyReview({ r }: { r: Reviews }) {
  const next = r.groups.future[0]
  const count = next ? r.groups.future.filter((t) => t.due === next.due).length : 0
  const fresh = !r.list.items.length
  const allPaused = !fresh && !next
  const complete = r.groups.done > 0 && !r.groups.deferred
  return (
    <div className="review-empty">
      <div className="review-empty-symbol" aria-hidden="true">
        {fresh ? <ListRestart /> : allPaused ? <Pause /> : complete ? <CircleCheck /> : <Coffee />}
      </div>
      <h2>
        {fresh
          ? '想复习什么？'
          : allPaused
            ? '所有重点都已暂停'
            : complete
              ? '今天的复习已完成'
              : '今天没有待复习的重点'}
      </h2>
      <p>
        {fresh
          ? '写下标题和想考自己的问题，明天开始复习。'
          : next
            ? '下次复习 · ' + stamp(next.due, r.today) + '，共 ' + count + ' 条'
            : '恢复后，从明天继续。'}
      </p>
      {fresh ? (
        <button className="review-solid" onClick={() => r.remember()}>
          <Plus />
          添加第一条复习
        </button>
      ) : (
        <button className="review-link" onClick={() => r.select((next || r.groups.paused[0]).id)}>
          {next ? '查看下一条' : '查看已暂停的重点'}
          <ChevronRight />
        </button>
      )}
    </div>
  )
}

export function ReviewPane({
  reviews: r,
  book,
  act,
}: {
  reviews: Reviews
  book: Notebook
  act: ReviewAction
}) {
  const topic = r.current
  const { done, deferred, total, due } = r.groups
  const ready = topic && !topic.paused && topic.due <= r.today
  const ref = useRef<HTMLElement>(null)
  const cardScroll = useRef<{ id?: string; top: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane) return
    const saved = r.position.current ?? cardScroll.current
    pane.scrollTop = r.view === 'cards' && saved?.id === topic?.id ? saved?.top || 0 : 0
    r.position.current = undefined
    // The outgoing view can already have shrunk by the time an effect is
    // cleaned up. Track the last card scroll while its content is still live.
    if (r.view === 'cards') cardScroll.current = { id: topic?.id, top: pane.scrollTop }
  }, [r.view, topic?.id, ready])
  function checkNote(action: string, value?: string) {
    if (topic && ref.current) r.position.current = { id: topic.id, top: ref.current.scrollTop }
    act(action, value)
  }
  const reason = topic ? rationale(topic, r.today) : ''
  const linked = visibleLink(book, topic?.link)
  const absent = topic?.link?.library !== book.key ? '来自其他笔记库' : '笔记已移动、隐藏或删除'
  return (
    <section
      ref={ref}
      className="review-pane"
      data-view={r.view}
      onScroll={(event) => {
        if (r.view === 'cards')
          cardScroll.current = { id: topic?.id, top: event.currentTarget.scrollTop }
      }}
      aria-label="复习"
      aria-busy={r.busy}
    >
      <div className="review-stage">
        <div className="review-content">
          {r.issue ? (
            <div className="review-empty" role="alert">
              <p>{r.issue}</p>
              <button className="review-link" onClick={() => void r.refresh()}>
                重新载入
              </button>
            </div>
          ) : !r.loaded ? (
            <p className="review-status">正在读取复习清单…</p>
          ) : r.view === 'schedule' ? (
            <ReviewSchedule r={r} />
          ) : r.view === 'rhythm' ? (
            <ReviewRhythm r={r} />
          ) : topic ? (
            <>
              <div className="review-progress">
                <strong>{ready ? '今日复习' : topic.paused ? '已暂停' : '接下来'}</strong>
                {ready && (
                  <>
                    <span>
                      已完成 {done} / {total}
                    </span>
                    {!!deferred && <span>推迟 {deferred}</span>}
                  </>
                )}
                <span className="stretch" />
                <button
                  className="review-manage"
                  aria-label="编辑复习"
                  title="编辑标题、问题和关联笔记，暂停或移除复习"
                  onClick={() => r.setDialog({ kind: 'manage', item: topic })}
                >
                  <Ellipsis />
                </button>
              </div>
              {ready ? (
                <div
                  className="review-track"
                  role="progressbar"
                  aria-label="今日已完成"
                  aria-valuenow={done}
                  aria-valuemin={0}
                  aria-valuemax={total}
                >
                  <div style={{ width: (100 * done) / total + '%' }} />
                </div>
              ) : (
                <div className="review-separator" />
              )}
              <div className="review-question" aria-live="polite" aria-atomic="true">
                <h2>{topic.title}</h2>
                <div className="review-reason">
                  {topic.paused ? <Pause /> : ready ? <History /> : <CalendarDays />}
                  {reason}
                </div>
                {!!topic.questions?.length && (
                  <ol className="recall-list" aria-label="回忆问题">
                    {topic.questions.map((q, i) => (
                      <li key={i}>
                        <span aria-hidden="true">{i + 1}</span>
                        <p>{q}</p>
                      </li>
                    ))}
                  </ol>
                )}
                {topic.link &&
                  (linked ? (
                    <button
                      className="linked-note"
                      title={'打开关联笔记 · ' + linked}
                      onClick={() => checkNote('reviewLinked')}
                    >
                      <FileText />
                      <span className="truncate">{baseName(linked)}</span>
                      <ArrowUpRight />
                    </button>
                  ) : (
                    <button
                      className="linked-note missing"
                      title={topic.link.path + ' · ' + absent}
                      onClick={() => r.setDialog({ kind: 'manage', item: topic, choose: true })}
                    >
                      <Link2Off />
                      <span className="truncate">
                        {baseName(topic.link.path)} · {absent}
                      </span>
                      <b>重新选择</b>
                    </button>
                  ))}
              </div>
              {ready ? (
                <Grade topic={topic} r={r} act={checkNote} linked={linked} />
              ) : (
                <div className="review-actions">
                  <button onClick={() => r.select(undefined)}>
                    <ArrowLeft />
                    {due.length ? '回到今日复习' : '回到今天'}
                  </button>
                  <button
                    className="review-solid"
                    disabled={r.busy}
                    onClick={() => r.quick(topic, { kind: topic.paused ? 'resume' : 'today' })}
                  >
                    {topic.paused ? '恢复复习' : '移到今天'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <EmptyReview r={r} />
          )}
        </div>
      </div>
      <div className="review-feedback" role="status">
        {(r.undo || r.hint) && (
          <div>
            <Check />
            <span>{r.undo?.message || r.hint}</span>
            {r.undo ? (
              <UndoButton reviews={r} />
            ) : (
              <button aria-label="关闭提示" onClick={r.dismiss}>
                <X />
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
