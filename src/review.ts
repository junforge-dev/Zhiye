// A review is a standalone prompt. A whole-note shortcut is optional and
// never affects the schedule. All due dates are local civil days.
export type Rating = 'again' | 'uncertain' | 'clear'
export type ReviewResult = { day: string; rating: Rating }
export type NoteLink = { library: string; path: string }
export type Topic = {
  link?: NoteLink
  questions?: string[]
  id: string
  title: string
  created: number
  due: string
  step: number
  // The 6th clear rating starts maintenance. step itself stays capped at 5
  // so older desktop versions can read the same file.
  maintenance?: boolean
  last?: string
  rating?: Rating
  // Most recent first. The latest result stays in last/rating for older versions.
  past?: ReviewResult[]
  deferred?: string
  paused: boolean
}
export type Reminder = { enabled: boolean; time: string }
export type ReviewList = {
  version: 1
  revision: string
  items: Topic[]
  reminder: Reminder
}
export const emptyReviews = (): ReviewList => ({
  version: 1,
  revision: '',
  items: [],
  reminder: { enabled: false, time: '20:30' },
})
export const labels: Record<Rating, string> = {
  again: '没想起',
  uncertain: '有点模糊',
  clear: '能讲清',
}
export const grades = Object.keys(labels) as Rating[]
export const intervals = [3, 7, 14, 30, 60, 90] as const
const historyLimit = 90
const pad = (n: number) => String(n).padStart(2, '0')

export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
export function addDays(day: string, offset: number) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}
export function daysBetween(a: string, b: string) {
  return (Date.parse(b) - Date.parse(a)) / 86400000
}
export function stamp(day: string, today: string) {
  const [year, month, date] = day.split('-')
  return (
    (year !== today.slice(0, 4) ? year + '年' : '') + Number(month) + '月' + Number(date) + '日'
  )
}
export function shortDate(day: string, today: string) {
  const gap = daysBetween(today, day)
  return gap <= 0
    ? '今天'
    : gap === 1
      ? '明天'
      : gap === 2
        ? '后天'
        : `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`
}
export function interval(topic: Pick<Topic, 'step'>, rating: Rating) {
  if (rating === 'again') return 1
  if (rating === 'uncertain') return 2
  return intervals[Math.min(topic.step, intervals.length - 1)]
}

export function gradeOptions(topic: Pick<Topic, 'step'>, on: string) {
  return grades.map((rating) => {
    const gap = interval(topic, rating)
    return { rating, gap, date: addDays(on, gap) }
  })
}

export function reviewHistory(topic: Topic): ReviewResult[] {
  if (!topic.last || !topic.rating) return []
  return [{ day: topic.last, rating: topic.rating }, ...(topic.past ?? [])]
}

function inMaintenance(topic: Topic) {
  if (topic.step !== intervals.length - 1 || topic.rating !== 'clear' || !topic.last) return false
  if (topic.maintenance !== undefined) return topic.maintenance
  // A legacy topic may have no detailed history. A 90-day interval or six
  // consecutive saved successes are enough to identify the long-term phase.
  const recent = reviewHistory(topic).slice(0, intervals.length)
  return (
    daysBetween(topic.last, topic.due) === intervals.at(-1) ||
    (recent.length === intervals.length && recent.every(({ rating }) => rating === 'clear'))
  )
}

export function reviewPath(topic: Topic | undefined, today: string) {
  const completed = topic && inMaintenance(topic) ? intervals.length : (topic?.step ?? 0)
  const on = topic && !topic.paused ? (topic.due <= today ? today : topic.due) : undefined
  let forecast = on
  const rounds = intervals.map((gap, index) => {
    const done = index < completed
    const current = !!on && index === completed
    // Only "on" is a confirmed appointment. Following dates are hypothetical
    // if every future answer is clear, and are never indexed by the calendar.
    const date = done ? undefined : forecast
    if (date) forecast = addDays(date, gap)
    return { round: index + 1, done, current, date, gap }
  })
  return { completed, on, rounds, remaining: rounds.length - completed }
}

// Calendar arithmetic uses the civil date string, never a converted local midnight.
export function monthGrid(day: string) {
  const first = day.slice(0, 8) + '01'
  const start = (new Date(first).getUTCDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - start))
}

export function moveMonth(day: string, offset: number) {
  const start = new Date(day.slice(0, 8) + '01')
  start.setUTCMonth(start.getUTCMonth() + offset + 1, 0)
  start.setUTCDate(Math.min(start.getUTCDate(), Number(day.slice(8))))
  return start.toISOString().slice(0, 10)
}

function priority(item: Topic) {
  return item.rating === 'again' ? 0 : item.rating === 'uncertain' ? 1 : !item.rating ? 2 : 3
}
export function groupReviews(items: Topic[], today: string) {
  const due: Topic[] = [],
    future: Topic[] = [],
    paused: Topic[] = []
  let done = 0,
    deferred = 0
  for (const item of items) {
    if (item.paused) paused.push(item)
    else if (item.due <= today) due.push(item)
    else future.push(item)
    if (item.last === today && (item.paused || item.due > today)) done++
    else if (item.deferred === today && !item.paused && item.due > today) deferred++
  }
  // A stable sort keeps original entry order when multiple items tie.
  due.sort((a, b) => a.due.localeCompare(b.due) || priority(a) - priority(b))
  future.sort((a, b) => a.due.localeCompare(b.due))
  return { due, future, paused, done, deferred, total: done + due.length + deferred }
}
export type ReviewDay = {
  pending: Topic[]
  completed: { topic: Topic; rating: Rating }[]
}

// Only the next scheduled review is certain. Older missed dates belong to today's
// queue, never to the completed log. Same-day reopens follow groupReviews' count.
export function indexReviewDays(groups: ReturnType<typeof groupReviews>, today: string) {
  const days = new Map<string, ReviewDay>()
  function bucket(day: string) {
    let entry = days.get(day)
    if (!entry) {
      entry = { pending: [], completed: [] }
      days.set(day, entry)
    }
    return entry
  }
  for (const group of [groups.due, groups.future, groups.paused]) {
    for (const topic of group) {
      const ready = !topic.paused && topic.due <= today
      if (!topic.paused) bucket(ready ? today : topic.due).pending.push(topic)
      if (!topic.last) continue
      for (const { day, rating } of reviewHistory(topic)) {
        if (day > today || (day === today && ready)) continue
        bucket(day).completed.push({ topic, rating })
      }
    }
  }
  return days
}

export function rationale(topic: Topic, today: string) {
  if (topic.paused) return '已暂停复习'
  if (topic.due > today)
    return (
      '下次复习 · ' + stamp(topic.due, today) + '（' + daysBetween(today, topic.due) + ' 天后）'
    )
  const age = topic.last && daysBetween(topic.last, today)
  const when = !age || age < 0 ? '上次' : age === 1 ? '昨天' : age + ' 天前'
  const reason = !topic.rating
    ? '第一次复习'
    : topic.rating === 'clear'
      ? when + '已能讲清'
      : when + labels[topic.rating]
  return reason
}

export const maxTitle = 240
export const maxQuestions = 50
export const maxQuestionLength = 500
const lineBreaks = /\r\n?|\n|\u2028|\u2029/u
const normalize = (s: string) => s.trim().replace(/\s+/gu, ' ').normalize('NFC')
// Case matters for units such as mHz and MHz. Newlines are unambiguous
// separators because saved titles and individual questions are single lines.
function promptKey({ title, questions = [] }: NewTopic) {
  return [normalize(title), ...questions.map(normalize).filter(Boolean)].join('\n')
}
function validateTitle(title: string) {
  if (!title) throw new Error('请填写复习标题')
  if (Array.from(title).length > maxTitle)
    throw new Error(`标题最多 ${maxTitle} 个字，请精简后再试`)
}
const questionMarker = /^(?:[-*+•]\s+|[0-9]{1,3}(?:[.)]\s+|[、）]\s*)|[（(][0-9]{1,3}[）)]\s*)/u

// Quick paste accepts simple numbered or bulleted lists from a note or an AI reply.
export function pastedQuestions(raw: string) {
  return raw
    .split(lineBreaks)
    .map((text) => text.trim().replace(questionMarker, '').trim())
    .filter(Boolean)
}
export function prepareQuestions(values: string[]) {
  const questions = values.map(normalize).filter(Boolean)
  if (questions.length > maxQuestions) throw new Error(`每条复习最多可添加 ${maxQuestions} 个问题`)
  const tooLong = questions.findIndex((q) => Array.from(q).length > maxQuestionLength)
  if (tooLong !== -1)
    throw new Error(`第 ${tooLong + 1} 个问题超过 ${maxQuestionLength} 个字，请精简后再试`)
  return questions
}

export type Edit =
  | { kind: 'grade'; rating: Rating }
  | {
      kind: 'update'
      title: string
      questions?: string[]
      link?: NoteLink | null
      progress?: 'pause' | 'resume'
    }
  | { kind: 'defer' | 'today' | 'pause' | 'resume' | 'remove' }

export function editTopic(
  items: Topic[],
  item: Topic,
  action: Edit,
  today: string,
): { items: Topic[]; message: string } {
  const index = items.indexOf(item)
  if (index === -1) throw new Error('清单已更新，请重新选择')
  const next: Topic = { ...item }
  if (inMaintenance(item)) next.maintenance = true
  let message: string
  const ready = !item.paused && item.due <= today
  switch (action.kind) {
    case 'grade':
      if (!ready) throw new Error('这条重点已安排在之后复习')
      // Only a real self-assessment creates a record. If today's topic is
      // reviewed again, keep the final result for this date, even after travel.
      if (item.last && item.last !== today) {
        const past = reviewHistory(item).filter((entry) => entry.day !== today)
        next.past = past.slice(0, historyLimit - 1)
      }
      next.last = today
      next.rating = action.rating
      next.due = addDays(today, interval(item, action.rating))
      next.step = action.rating === 'clear' ? Math.min(item.step + 1, intervals.length - 1) : 0
      if (action.rating === 'clear' && item.step === intervals.length - 1) next.maintenance = true
      else delete next.maintenance
      delete next.deferred
      message = labels[action.rating] + ' · ' + stamp(next.due, today) + ' 再复习'
      break
    case 'defer':
      if (!ready) throw new Error('这条重点已安排在之后复习')
      next.due = addDays(today, 1)
      next.deferred = today
      message = '已推迟到明天，保留复习进度'
      break
    case 'today':
      if (item.paused) throw new Error('请先恢复复习')
      next.due = today
      delete next.deferred
      message = '已移到今天'
      break
    case 'pause':
      next.paused = true
      delete next.deferred
      message = '已暂停复习'
      break
    case 'resume':
      next.paused = false
      next.due = addDays(today, 1)
      delete next.deferred
      message = '已恢复，明天复习'
      break
    case 'update': {
      const title = normalize(action.title)
      validateTitle(title)
      next.title = title
      if (action.questions !== undefined) {
        const questions = prepareQuestions(action.questions)
        if (questions.length) next.questions = questions
        else delete next.questions
      }
      const key = promptKey(next)
      if (
        key !== promptKey(item) &&
        items.some(
          (other) =>
            other.id !== item.id && normalize(other.title) === title && promptKey(other) === key,
        )
      )
        throw new Error('清单中已有同名且问题相同的复习')
      if (action.link === null) delete next.link
      else if (action.link) next.link = action.link
      if (action.progress) {
        const updated = items.slice()
        updated[index] = next
        return editTopic(updated, next, { kind: action.progress }, today)
      }
      message = '已保存，复习进度已保留'
      break
    }
    case 'remove':
      message = '已移除这条重点'
      break
  }
  const updated = items.slice()
  if (action.kind === 'remove') updated.splice(index, 1)
  else updated[index] = next
  return { items: updated, message }
}

export type NewTopic = {
  title: string
  questions?: string[]
  link?: NoteLink
  skip?: boolean
  appendTo?: string
}
export type BatchFormat = 'groups' | 'titles'
export type BatchPreview = {
  entries: {
    title: string
    questions: string[]
    duplicate: boolean
    sameTitle: boolean
    skip: boolean
    append?: { id: string; questions: string[]; link?: NoteLink }
    appending?: boolean
    error?: string
    link?: NoteLink
  }[]
  count: number
  appended: number
  questions: number
  skipped: number
  invalid: number
}
const heading = /^#{1,6}\s+/u
const divider = /^(?:---+|\*\*\*+)$/u

// These are deliberately separate formats. A question must never become a
// second scheduled topic simply because it was pasted on its own line.
export function parseBatch(raw: string, format: BatchFormat): NewTopic[] {
  const lines = raw.split(lineBreaks)
  if (format === 'titles') {
    return lines
      .map((text) => normalize(text).replace(heading, '').replace(questionMarker, ''))
      .filter(Boolean)
      .map((title) => ({ title }))
  }
  const result: NewTopic[] = []
  let pending: string[] = []
  function finish() {
    if (!pending.length) return
    const [title, ...questions] = pending
    result.push({
      title: normalize(title.replace(heading, '')),
      questions: pastedQuestions(questions.join('\n')),
    })
    pending = []
  }
  let gap = false
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      gap = true
      continue
    }
    if (divider.test(line)) {
      finish()
      gap = false
      continue
    }
    // Markdown may put a blank line before a numbered list under a heading.
    if (
      heading.test(line) ||
      (gap && !(heading.test(pending[0] || '') && questionMarker.test(line)))
    )
      finish()
    pending.push(line)
    gap = false
  }
  finish()
  return result
}

// A paste or reorder can only carry choices across an exact match. For a
// single inline edit we can identify the row while the user is still typing.
export function keepBatchLinks(
  previous: NewTopic[],
  drafts: NewTopic[],
  inlineEdit = false,
): NewTopic[] {
  const choices = new Map<string, NewTopic>()
  for (const row of previous) {
    if (row.link || row.skip !== undefined || row.appendTo) choices.set(promptKey(row), row)
  }
  if (!choices.size) return drafts
  const keys = drafts.map(promptKey)
  const edited =
    inlineEdit &&
    previous.length === drafts.length &&
    keys.filter((key, index) => key !== promptKey(previous[index])).length === 1
  const remaining = new Set(keys)
  const seen = new Set<string>()
  return drafts.map((entry, i) => {
    const key = keys[i]
    if (seen.has(key)) return entry
    seen.add(key)
    const original = previous[i]
    const matched = choices.get(key)
    if (matched)
      return {
        ...entry,
        ...(matched.link && { link: matched.link }),
        ...(matched.skip !== undefined && { skip: matched.skip }),
        ...(matched.appendTo && { appendTo: matched.appendTo }),
      }
    if (
      edited &&
      original.link &&
      !remaining.has(promptKey(original)) &&
      keys.indexOf(key) === keys.lastIndexOf(key) &&
      (original.title === entry.title ||
        (original.title.toLowerCase() !== entry.title.toLowerCase() &&
          (original.questions || []).join('\n') === (entry.questions || []).join('\n')))
    )
      return { ...entry, link: original.link }
    return entry
  })
}

// The same text can represent fewer titles in grouped mode. Retain the
// other shortcuts only while switching formats without editing the text.
export function switchBatchFormat(
  current: NewTopic[],
  next: NewTopic[],
  inactive: NewTopic[] = [],
) {
  // Changing the format can intentionally add/remove question lines. Only
  // match by title when exactly one row on each side has that title.
  const previous = current.concat(inactive)
  const count = (rows: NewTopic[]) => {
    const titles = new Map<string, number>()
    for (const row of rows) titles.set(row.title, (titles.get(row.title) || 0) + 1)
    return titles
  }
  const before = count(previous)
  const after = count(next)
  const original = new Map(previous.map((row) => [row.title, row]))
  const transferred = new Set(next.map(promptKey))
  const drafts = keepBatchLinks(previous, next).map((row) => {
    if (before.get(row.title) !== 1 || after.get(row.title) !== 1) return row
    const source = original.get(row.title)!
    transferred.add(promptKey(source))
    return source.link ? { ...row, link: source.link } : row
  })
  return {
    drafts,
    inactive: previous.filter((row) => row.link && !transferred.has(promptKey(row))),
  }
}

export function previewBatch(drafts: NewTopic[], items: Topic[]): BatchPreview {
  // Only compare question text for titles in this paste. Most of a large
  // collection will be unrelated as the user types into the preview.
  const wanted = new Set(drafts.map((draft) => normalize(draft.title)))
  const known = new Set<string>()
  const titles = new Set<string>()
  const unique = new Map<string, Topic>()
  for (const item of items) {
    const title = normalize(item.title)
    if (!wanted.has(title)) continue
    if (titles.has(title)) unique.delete(title)
    else unique.set(title, item)
    titles.add(title)
    known.add(promptKey(item))
  }
  const plan: BatchPreview = {
    entries: [],
    count: 0,
    appended: 0,
    questions: 0,
    skipped: 0,
    invalid: 0,
  }
  const incoming = new Set<string>()
  for (const draft of drafts) {
    const title = normalize(draft.title)
    const key = promptKey(draft)
    const duplicate = known.has(key)
    const sameTitle = !duplicate && titles.has(title)
    let questions = draft.questions || []
    const skip = duplicate || (sameTitle && (draft.skip ?? !questions.some((q) => q.trim())))
    let error: string | undefined
    if (skip) {
      plan.skipped++
      known.add(key)
    } else {
      if (incoming.has(title)) unique.delete(title)
      incoming.add(title)
      try {
        validateTitle(title)
        questions = prepareQuestions(questions)
        known.add(key)
        titles.add(title)
        plan.count++
        plan.questions += questions.length
      } catch (problem) {
        error = problem instanceof Error ? problem.message : String(problem)
        plan.invalid++
      }
    }
    plan.entries.push({ title, questions, duplicate, sameTitle, skip, error, link: draft.link })
  }
  // Offer an append only for one existing topic and one incoming group.
  // A choice belongs to a specific record, never just to its title.
  plan.entries.forEach((row, index) => {
    if (row.error || row.skip) return
    const target = unique.get(row.title)
    const { link, appendTo } = drafts[index]
    if (
      target &&
      (!link || (link.library === target.link?.library && link.path === target.link.path))
    ) {
      const prior = target.questions || []
      const known = new Set(prior.map(normalize))
      const questions = [...new Set(row.questions)].filter((q) => !known.has(q))
      if (questions.length && prior.length + questions.length <= maxQuestions)
        row.append = { id: target.id, questions, link: target.link }
    }
    if (!appendTo) return
    row.appending = true
    plan.count--
    plan.questions -= row.questions.length
    if (row.append?.id === appendTo) plan.appended += row.append.questions.length
    else {
      row.error = '无法确定追加位置，请另建或跳过'
      plan.invalid++
    }
  })
  return plan
}

export function addDrafts(items: Topic[], drafts: NewTopic[], today: string) {
  const plan = previewBatch(drafts, items)
  if (plan.invalid) throw new Error(plan.entries.find((row) => row.error)!.error)
  if (!plan.count && !plan.appended)
    throw new Error(plan.skipped ? '已有这条复习，原进度已保留' : '请填写复习标题')
  const extra = new Map<string, string[]>()
  for (const row of plan.entries)
    if (row.appending && row.append) extra.set(row.append.id, row.append.questions)
  const added: Topic[] = plan.entries
    .filter((row) => !row.skip && !row.appending)
    .map(({ title, questions, link }) => ({
      title,
      id: crypto.randomUUID(),
      created: Date.now(),
      ...(link && { link }),
      ...(questions.length && { questions }),
      step: 0,
      due: addDays(today, 1),
      paused: false,
    }))
  const next = extra.size
    ? items.map((item) => {
        const questions = extra.get(item.id)
        return questions ? { ...item, questions: [...(item.questions || []), ...questions] } : item
      })
    : items
  return {
    items: next.concat(added),
    added,
    first: added[0]?.id ?? extra.keys().next().value,
    message: [
      added.length && `已记下 ${added.length} 条，明天复习`,
      plan.appended && `已追加 ${plan.appended} 题`,
      plan.skipped && `跳过 ${plan.skipped} 条`,
    ]
      .filter(Boolean)
      .join(' · '),
  }
}
