import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  CalendarDays,
  CalendarCheck2,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Pause,
  Plus,
} from 'lucide-react'
import {
  addDays,
  gradeOptions,
  indexReviewDays,
  intervals,
  labels,
  monthGrid,
  moveMonth,
  reviewHistory,
  reviewPath,
  stamp,
  type Rating,
  type ReviewDay,
  type Topic,
} from './review'
import type { Reviews } from './useReviews'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
function weekday(day: string) {
  return '周' + weekdays[(new Date(day).getUTCDay() + 6) % 7]
}
function heading(day: string) {
  return Number(day.slice(0, 4)) + ' 年 ' + Number(day.slice(5, 7)) + ' 月'
}
function dayLabel(day: string, today: string) {
  const label = stamp(day, today)
  return day === today ? '今天' : day === addDays(today, 1) ? '明天' : label
}

function Month({
  days,
  date,
  today,
  choose,
}: {
  days: Map<string, ReviewDay>
  date: string
  today: string
  choose: (day: string) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const month = date.slice(0, 7)
  const cells = useMemo(() => monthGrid(month + '-01'), [month])
  let pending = 0,
    completed = 0
  for (const day of cells) {
    if (!day.startsWith(month)) continue
    const group = days.get(day)
    pending += group?.pending.length ?? 0
    completed += group?.completed.length ?? 0
  }

  // Keep the keyboard on the chosen day, including jumps to an adjacent month.
  const focusDay = useRef(false)
  useLayoutEffect(() => {
    if (!focusDay.current) return
    focusDay.current = false
    grid.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
  }, [date])
  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return
    const delta: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: 7,
      ArrowUp: -7,
    }
    let target: string
    if (delta[e.key]) target = addDays(date, delta[e.key])
    else if (e.key === 'PageDown' || e.key === 'PageUp')
      target = moveMonth(date, e.key === 'PageDown' ? 1 : -1)
    else if (e.key === 'Home') target = today
    else return
    e.preventDefault()
    focusDay.current = target !== date
    choose(target)
  }

  return (
    <section className="plan-month" aria-label="复习日历">
      <div className="plan-top">
        <h2 aria-live="polite">{heading(date)}</h2>
        <div className="stretch" />
        <button className="plan-today" title="回到今天" onClick={() => choose(today)}>
          今天
        </button>
        <button aria-label="上个月" title="上个月" onClick={() => choose(moveMonth(date, -1))}>
          <ChevronLeft />
        </button>
        <button aria-label="下个月" title="下个月" onClick={() => choose(moveMonth(date, 1))}>
          <ChevronRight />
        </button>
      </div>
      <div className="month-totals" aria-label="本月合计">
        <span>
          <i />
          待复习 <b>{pending}</b>
        </span>
        <span>
          <i />
          已完成 <b>{completed}</b>
        </span>
      </div>
      <div className="month-week" aria-hidden="true">
        {weekdays.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div
        className="month-grid"
        ref={grid}
        role="group"
        aria-label="选择日期，方向键切换日期，翻页键切换月份"
        onKeyDown={keyDown}
      >
        {cells.map((day) => {
          const entry = days.get(day)
          const due = entry?.pending.length ?? 0
          const done = entry?.completed.length ?? 0
          const label = [
            stamp(day, today),
            weekday(day),
            day === today && '今天',
            due && due + ' 条待复习',
            done && done + ' 条已完成',
            !due && !done && '无记录',
          ]
            .filter(Boolean)
            .join('，')
          return (
            <button
              key={day}
              className="month-day"
              data-date={day}
              data-other={!day.startsWith(month) || undefined}
              aria-label={label}
              title={label}
              aria-current={day === today ? 'date' : undefined}
              aria-pressed={day === date}
              tabIndex={day === date ? 0 : -1}
              onClick={() => choose(day)}
            >
              <time dateTime={day}>{Number(day.slice(8))}</time>
              <span
                className="month-count"
                data-long={(due > 0 && done > 0 && due + done >= 100) || undefined}
                aria-hidden="true"
              >
                {due > 0 && <b>{due > 99 ? '99+' : due}</b>}
                {done > 0 && (
                  <b className="month-done">
                    <Check />
                    {done > 99 ? '99+' : done}
                  </b>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function DayRow({ topic, r, result }: { topic: Topic; r: Reviews; result?: Rating }) {
  const detail = result ? labels[result] : topic.last ? '上次' + labels[topic.rating!] : '首次复习'
  return (
    <button
      className="plan-topic"
      onClick={() => r.openCard(topic.id)}
      title={[topic.title, ...(topic.questions?.slice(0, 1) ?? [])].join('\n')}
    >
      <span className="plan-topic-text">
        <strong>{topic.title}</strong>
        <small className={result ? 'is-done' : ''}>
          {detail}
          {!!topic.questions?.length && <span> · {topic.questions.length} 个问题</span>}
        </small>
      </span>
      <ChevronRight />
    </button>
  )
}

function Agenda({ r, entry, next }: { r: Reviews; entry?: ReviewDay; next?: string }) {
  const [limit, setLimit] = useState(40)
  const pending = entry?.pending ?? []
  const completed = entry?.completed ?? []
  const date = r.calendarDate
  const first = !r.list.items.length
  const paused = !first && !r.groups.due.length && !r.groups.future.length
  const remaining = pending.length + completed.length - limit
  const today = date === r.today
  return (
    <section className="plan-agenda" aria-label="当日清单">
      <div className="plan-top">
        <h3 aria-live="polite">
          <time dateTime={date}>{stamp(date, r.today)}</time>
          <span>{weekday(date)}</span>
        </h3>
        <div className="stretch" />
        {today && <span className="today-badge">今天</span>}
      </div>
      <div className="plan-list">
        {pending.length > 0 && (
          <>
            <h4>
              待复习 <b>{pending.length}</b>
            </h4>
            {pending.slice(0, limit).map((topic) => (
              <DayRow key={topic.id} topic={topic} r={r} />
            ))}
          </>
        )}
        {completed.length > 0 && limit > pending.length && (
          <>
            <h4>
              已完成 <b>{completed.length}</b>
            </h4>
            {completed.slice(0, limit - pending.length).map(({ topic, rating }) => (
              <DayRow key={topic.id} topic={topic} result={rating} r={r} />
            ))}
          </>
        )}
        {remaining > 0 && (
          <button className="plan-more" onClick={() => setLimit(limit + 40)}>
            显示更多（余 {remaining} 条）
          </button>
        )}
        {!entry && (
          <div className="plan-empty">
            <CalendarCheck2 />
            <p>
              {first
                ? '还没有复习安排'
                : date < r.today
                  ? '这天没有保留的复习记录'
                  : paused
                    ? '所有重点都已暂停'
                    : today
                      ? '今天没有待复习的重点'
                      : '这天没有安排'}
            </p>
            {first ? (
              <button onClick={() => r.remember()}>
                <Plus />
                添加第一条复习
              </button>
            ) : paused ? (
              <button onClick={() => r.openCard(r.groups.paused[0].id)}>
                查看已暂停的重点
                <ArrowRight />
              </button>
            ) : (
              !next &&
              !today && (
                <button onClick={() => r.openDate(r.today)}>
                  回到今天
                  <ArrowRight />
                </button>
              )
            )}
          </div>
        )}
      </div>
      {next && (
        <button className="next-planned" onClick={() => r.openDate(next)}>
          <span>下次安排</span>
          <strong>{stamp(next, r.today)}</strong>
          <ChevronRight />
        </button>
      )}
    </section>
  )
}

export function ReviewSchedule({ r }: { r: Reviews }) {
  const days = useMemo(() => indexReviewDays(r.groups, r.today), [r.groups, r.today])
  const date = r.calendarDate
  const next =
    date < r.today && r.groups.due.length
      ? r.today
      : r.groups.future.find((topic) => topic.due > date)?.due
  return (
    <div className="review-schedule">
      <Month days={days} date={date} today={r.today} choose={r.openDate} />
      <Agenda key={date} r={r} entry={days.get(date)} next={next} />
    </div>
  )
}

function RhythmLog({ topic, r }: { topic: Topic; r: Reviews }) {
  const [more, setMore] = useState(false)
  const log = reviewHistory(topic)
  if (!log.length) return null
  return (
    <section className="rhythm-log">
      <div className="rhythm-section-head">
        <h3>自评记录</h3>
        {log.length > 4 && (
          <button onClick={() => setMore(!more)} aria-expanded={more}>
            {more ? '收起' : '查看全部 ' + log.length + ' 条'}
            {more ? <ChevronUp /> : <ChevronDown />}
          </button>
        )}
      </div>
      <ol>
        {log.slice(0, more ? log.length : 4).map(({ day, rating }) => (
          <li key={day}>
            <button
              onClick={() => r.openDate(day)}
              title={'查看 ' + stamp(day, r.today) + ' 的日程'}
            >
              <time dateTime={day}>{stamp(day, r.today)}</time>
              <span className={'result-dot ' + rating}>{labels[rating]}</span>
              <ChevronRight />
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

// The three branches pair related rounds. The path uses the scheduler's
// own intervals. Only a confirmed appointment is actionable in the map.
const stages = ['建立印象', '加深记忆', '拉长间隔']

function RhythmMap({ r, path }: { r: Reviews; path: ReturnType<typeof reviewPath> }) {
  const { on, rounds, completed, remaining } = path
  const topic = r.rhythmTopic
  const longTerm = !remaining
  return (
    <section className="rhythm-map" aria-label="复习节奏脑图">
      <div className="rhythm-section-head">
        <h3>连续讲清 {rounds.length} 轮</h3>
        <span>之后每 {intervals.at(-1)} 天回顾一次</span>
      </div>
      <div className="recall-tree">
        <div className="recall-root">
          <span className="recall-count" aria-hidden>
            <svg viewBox="0 0 100 100" fill="none">
              {rounds.map(({ round, done, current }) => (
                <circle
                  key={round}
                  cx="50"
                  cy="50"
                  r="45"
                  className={done ? 'passed' : current ? 'up-next' : ''}
                  pathLength="120"
                  strokeDasharray="16 104"
                  transform={'rotate(' + (60 * (round - 1) - 84) + ' 50 50)'}
                />
              ))}
            </svg>
            <span>
              <b>{completed}</b> / {rounds.length}
            </span>
          </span>
          <strong aria-live="polite">
            {longTerm ? '长期复习' : completed ? '已讲清 ' + completed + ' 轮' : '开始回想'}
          </strong>
          <small>{longTerm ? '已完成 6 轮' : '再讲清 ' + remaining + ' 轮'}</small>
        </div>
        <svg className="recall-trunk" aria-hidden viewBox="0 0 100 300" preserveAspectRatio="none">
          <path d="M0 150 C50 150 28 50 100 50 M0 150 H100 M0 150 C50 150 28 250 100 250" />
        </svg>
        <ol className="recall-branches">
          {stages.map((stage, group) => {
            const pair = rounds.slice(group * 2, group * 2 + 2)
            return (
              <li
                className="recall-branch"
                key={stage}
                data-active={pair.some((v) => v.current) || undefined}
                data-done={pair.every((v) => v.done) || undefined}
              >
                <strong>{stage}</strong>
                <svg
                  className="recall-fork"
                  aria-hidden
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <path d="M0 50 C50 50 35 25 100 25 M0 50 C50 50 35 75 100 75" />
                </svg>
                <ol>
                  {pair.map(({ round, date, done, current }) => {
                    const gap = intervals[round - 2]
                    const when = date && stamp(date, r.today)
                    const label = done
                      ? '已讲清'
                      : current && date
                        ? dayLabel(date, r.today)
                        : round === 1
                          ? topic?.paused
                            ? '恢复后'
                            : '添加次日'
                          : '隔 ' + gap + ' 天'
                    return (
                      <li
                        key={round}
                        className="recall-round"
                        aria-current={current ? 'step' : undefined}
                        data-done={done || undefined}
                      >
                        <span className="recall-ordinal">
                          {done ? <Check aria-hidden /> : <i aria-hidden />}第 {round} 轮
                        </span>
                        {current && topic ? (
                          <button
                            title={'打开复习卡片 · ' + when}
                            onClick={() => r.openCard(topic.id)}
                          >
                            {label}
                            <ChevronRight />
                          </button>
                        ) : (
                          <>
                            <span>
                              {!date && !done && topic?.paused && round === completed + 1
                                ? '恢复后'
                                : label}
                            </span>
                            {date && (
                              <time dateTime={date} title={'预计 ' + when}>
                                预计 {Number(date.slice(5, 7))}/{Number(date.slice(8))}
                              </time>
                            )}
                          </>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </li>
            )
          })}
        </ol>
      </div>
      <p className="recall-note">
        {longTerm
          ? topic?.paused
            ? '恢复后继续长期复习。'
            : '已进入长期复习，继续讲清就保持当前间隔。'
          : !on
            ? topic?.paused
              ? '已暂停，恢复后从明天继续。'
              : '每轮按实际回忆情况调整下一次复习。'
            : '图中按每轮都能讲清估算，只有下一次复习会列入日程。'}
      </p>
    </section>
  )
}

export function ReviewRhythm({ r }: { r: Reviews }) {
  const topic = r.rhythmTopic
  const all = useMemo(() => [...r.groups.due, ...r.groups.future, ...r.groups.paused], [r.groups])
  const index = topic ? all.indexOf(topic) : -1
  const step = topic?.step ?? 0
  const path = reviewPath(topic, r.today)
  const { on } = path
  const options = gradeOptions({ step }, on ?? r.today)
  return (
    <div className="review-rhythm">
      {topic ? (
        <div className="rhythm-topic">
          <div className="rhythm-section-head">
            <button
              className="rhythm-open"
              title={'打开复习卡片 · ' + topic.title}
              onClick={() => r.openCard(topic.id)}
            >
              <h2>{topic.title}</h2>
              <ChevronRight />
            </button>
            {all.length > 1 && (
              <div className="rhythm-steps">
                <button
                  aria-label="上一条复习"
                  disabled={index <= 0}
                  onClick={() => r.select(all[index - 1].id)}
                >
                  <ChevronLeft />
                </button>
                <span>
                  {index + 1} / {all.length}
                </span>
                <button
                  aria-label="下一条复习"
                  disabled={index >= all.length - 1}
                  onClick={() => r.select(all[index + 1].id)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
          <div className="rhythm-info">
            {on ? (
              <button onClick={() => r.openDate(on)} title="在日程总览中查看">
                <CalendarDays />
                {dayLabel(on, r.today)}复习
              </button>
            ) : (
              <span>
                <Pause />
                已暂停
              </span>
            )}
            {!topic.last && <span>首次复习</span>}
            {topic.last && (
              <span>
                上次 · {stamp(topic.last, r.today)} {labels[topic.rating!]}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="rhythm-intro">
          <h2>从明天开始复习</h2>
          <p>添加重点后，第二天首次复习。每次按回忆情况自评，纸页会安排下一次。</p>
        </div>
      )}
      <RhythmMap r={r} path={path} />
      <section className="rhythm-preview">
        <div className="rhythm-section-head">
          <h3>自评后的安排</h3>
          {on && <span>按{dayLabel(on, r.today)}自评计算</span>}
        </div>
        {options.map(({ rating, gap, date }) => (
          <div className="rhythm-result" key={rating}>
            <strong className={'result-dot ' + rating}>{labels[rating]}</strong>
            <span>
              {rating === 'clear'
                ? step === intervals.length - 1
                  ? '进入或保持长期复习'
                  : '下次也讲清，再隔 ' + intervals[step + 1] + ' 天'
                : '从第 1 轮重新回想'}
            </span>
            <b>{gap} 天后</b>
            {on && <time dateTime={date}>{stamp(date, r.today)}</time>}
          </div>
        ))}
      </section>
      {topic ? (
        <RhythmLog key={topic.id} topic={topic} r={r} />
      ) : (
        <button className="review-solid" onClick={() => r.remember()}>
          <Plus />
          添加复习
        </button>
      )}
    </div>
  )
}
