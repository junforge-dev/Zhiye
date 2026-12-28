import { matchingPaths, visibleRows, toggleFolder } from '../src/noteTree.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays,
  pastedQuestions,
  prepareQuestions,
  daysBetween,
  editTopic,
  addDrafts,
  keepBatchLinks,
  parseBatch,
  previewBatch,
  switchBatchFormat,
  groupReviews,
  interval,
  gradeOptions,
  monthGrid,
  moveMonth,
  indexReviewDays,
  reviewHistory,
  reviewPath,
  shortDate,
  localDay,
  emptyReviews,
  rationale,
} from '../src/review.ts'

const today = '2026-12-18'
const first = addDrafts([], [{ title: '如何区分两种噪声？' }], '2026-12-17').added[0]
function change(item, action, day = today) {
  const before = structuredClone(item)
  const result = editTopic([item], item, action, day).items[0]
  assert.deepEqual(item, before)
  return result
}

test('a new prompt needs no library, carries no note metadata and starts tomorrow', () => {
  assert.equal(first.due, today)
  assert.deepEqual(Object.keys(first).sort(), ['created', 'due', 'id', 'paused', 'step', 'title'])
  assert.deepEqual(emptyReviews().reminder, { enabled: false, time: '20:30' })
  assert.deepEqual(groupReviews([first], '2026-12-17').due, [])
  assert.equal(groupReviews([first], today).due[0], first)
  assert.throws(
    () => change(first, { kind: 'grade', rating: 'clear' }, '2026-12-17'),
    /已安排在之后复习/,
  )
})
test('monthly grid is Monday-first across year, leap day and daylight saving boundaries', () => {
  for (const day of ['2027-01-01', '2028-02-29', '2026-03-08', '2026-11-01']) {
    const cells = monthGrid(day)
    assert.equal(cells.length, 42)
    assert.equal(new Date(cells[0]).getUTCDay(), 1)
    assert.equal(new Date(cells.at(-1)).getUTCDay(), 0)
    assert.ok(cells.includes(day))
    cells.forEach((value, index) => assert.equal(daysBetween(cells[0], value), index))
  }
  assert.equal(moveMonth('2028-01-31', 1), '2028-02-29')
  assert.equal(moveMonth('2027-03-31', -1), '2027-02-28')
  assert.equal(moveMonth('2026-12-31', 1), '2027-01-31')
  assert.equal(moveMonth('2027-01-02', -1), '2026-12-02')
})

test('calendar and review queue agree on overdue, paused, deferred and finished topics', () => {
  const overdue = { ...first, id: 'late', due: addDays(today, -4) }
  const paused = { ...first, id: 'paused', paused: true }
  const deferred = change({ ...first, id: 'snooze' }, { kind: 'defer' })
  const reviewed = change({ ...first, id: 'rated' }, { kind: 'grade', rating: 'clear' })
  const items = [first, overdue, paused, deferred, reviewed]
  const before = structuredClone(items)
  const groups = groupReviews(items, today)
  const days = indexReviewDays(groups, today)
  assert.equal(days.has(overdue.due), false)
  assert.deepEqual(days.get(today).pending, groups.due)
  assert.equal(days.get(today).completed.length, groups.done)
  assert.deepEqual(days.get(today).completed, [{ topic: reviewed, rating: 'clear' }])
  assert.deepEqual(days.get(deferred.due).pending, [deferred])
  assert.deepEqual(days.get(reviewed.due).pending, [reviewed])
  assert.equal(days.size, 3)
  assert.deepEqual(items, before)
  const back = change(reviewed, { kind: 'today' })
  const again = indexReviewDays(groupReviews([back], today), today)
  assert.deepEqual(again.get(today), { pending: [back], completed: [] })
  assert.deepEqual([...indexReviewDays(groupReviews([], today), today)], [])
})

test('past dates show only recorded ratings. Rescheduling, edits and pause never invent events', () => {
  const legacy = { ...first, last: '2026-12-15', rating: 'clear', step: 1 }
  assert.deepEqual(reviewHistory(legacy), [{ day: '2026-12-15', rating: 'clear' }])
  const rated = change(legacy, { kind: 'grade', rating: 'again' })
  const repeated = change(change(rated, { kind: 'today' }), { kind: 'grade', rating: 'uncertain' })
  const renamed = change(repeated, { kind: 'update', title: '改名' })
  const paused = change(renamed, { kind: 'pause' })
  const after = change(paused, { kind: 'resume' })
  assert.deepEqual(reviewHistory(after), [
    { day: today, rating: 'uncertain' },
    { day: '2026-12-15', rating: 'clear' },
  ])
  const days = indexReviewDays(groupReviews([paused], today), today)
  assert.equal(days.get(today).completed[0].rating, 'uncertain')
  assert.equal(days.get(legacy.last).completed[0].topic.title, '改名')
  assert.equal(days.size, 2)
  assert.deepEqual(reviewHistory(first), [])
  assert.equal(legacy.past, undefined)
})

test('history is bounded and groups each topic by local day even after a time zone change', () => {
  let prompt = first
  for (let i = 0; i < 110; i++) {
    prompt = change(prompt, { kind: 'grade', rating: 'again' }, prompt.due)
  }
  const recent = reviewHistory(prompt)
  assert.equal(recent.length, 90)
  assert.equal(recent[0].day, prompt.last)
  const earlier = recent[4].day
  const moved = change(prompt, { kind: 'today' }, earlier)
  const regraded = change(moved, { kind: 'grade', rating: 'clear' }, earlier)
  assert.equal(reviewHistory(regraded).filter((entry) => entry.day === earlier).length, 1)
  assert.equal(reviewHistory(regraded)[0].rating, 'clear')
  assert.equal(
    indexReviewDays(groupReviews([moved], earlier), earlier).get(earlier).completed.length,
    0,
  )
})

test('rhythm previews always agree with actual self-assessment and never schedule a speculative day', () => {
  for (const step of [0, 1, 2, 3, 4, 5]) {
    for (const day of ['2027-12-30', '2028-02-28', today]) {
      const item = { ...first, step }
      const before = structuredClone(item)
      const previews = gradeOptions(item, day)
      assert.deepEqual(
        previews.map((v) => v.gap),
        [1, 2, [3, 7, 14, 30, 60, 90][step]],
      )
      for (const { rating, date } of previews) {
        assert.equal(change(item, { kind: 'grade', rating }, day).due, date)
      }
      assert.deepEqual(item, before)
    }
  }
})

test('batch entry trims blank lines and skips duplicate text without changing progress', () => {
  const { added, items } = addDrafts(
    [first],
    parseBatch('\n\n如何区分两种噪声？\r\n  PET   信号 \rpet 信号\n深度\n   深度\t \n', 'titles'),
    today,
  )
  assert.equal(added.length, 3)
  assert.equal(items[0], first)
  assert.deepEqual(
    added.map((i) => i.title),
    ['PET 信号', 'pet 信号', '深度'],
  )
  assert.throws(() => addDrafts([], parseBatch(' \t ', 'titles'), today), /填写/)
  assert.throws(() => addDrafts([first], [{ title: first.title }], today), /保留/)
  assert.throws(
    () => addDrafts([], parseBatch('好问题\n' + '甲'.repeat(241), 'titles'), today),
    /240/,
  )
  assert.throws(
    () => editTopic(items, first, { kind: 'update', title: 'pet   信号' }, today),
    /同名/,
  )
  assert.throws(() => editTopic([], first, { kind: 'remove' }, today), /重新选择/)
})
test('date arithmetic uses the local day, across year boundaries, leap days and DST', () => {
  assert.equal(localDay(new Date(2026, 11, 31, 23, 59, 59)), '2026-12-31')
  assert.equal(addDays('2024-02-28', 2), '2024-03-01')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(daysBetween('2026-03-08', addDays('2026-03-08', 3)), 3)
  assert.equal(daysBetween('2026-11-01', addDays('2026-11-01', 30)), 30)
})
test('priority is oldest first, then missed, uncertain, new, clear and entry order', () => {
  const items = ['clear', 'new', 'uncertain', 'again', 'overdue', 'again2'].map((title, i) => ({
    ...first,
    id: String(i),
    title,
    rating: title.startsWith('again')
      ? 'again'
      : title === 'new'
        ? undefined
        : title === 'overdue'
          ? 'clear'
          : title,
    due: title === 'overdue' ? '2026-01-01' : today,
  }))
  assert.deepEqual(
    groupReviews(items, today).due.map((t) => t.title),
    ['overdue', 'again', 'again2', 'uncertain', 'new', 'clear'],
  )
  const ready = items.find((item) => item.title === 'overdue')
  assert.equal(rationale(ready, today), rationale({ ...ready, due: today }, today))
  assert.equal(shortDate(ready.due, today), '今天')
  assert.equal(reviewPath(ready, today).on, today)
  assert.equal(ready.due, '2026-01-01')
})
test('six clear rounds lead to maintenance, including after a pause or reschedule', () => {
  let item = first
  const dates = [0, 3, 10, 24, 54, 114].map((n) => addDays(today, n))
  for (let i = 0; i < 6; i++) {
    const before = structuredClone(item)
    const path = reviewPath(item, item.due)
    assert.equal(path.completed, i)
    assert.equal(path.remaining, 6 - i)
    assert.equal(path.rounds.filter((r) => r.current).length, 1)
    assert.equal(path.rounds[i].current, true)
    assert.equal(path.rounds.filter((r) => r.done).length, i)
    assert.deepEqual(
      path.rounds.slice(i).map((r) => r.date),
      dates.slice(i),
    )
    assert.deepEqual(item, before)
    item = change(item, { kind: 'grade', rating: 'clear' }, item.due)
  }
  assert.equal(item.step, 5)
  assert.equal(item.maintenance, true)
  assert.equal(reviewPath(item, item.due).completed, 6)
  assert.equal(
    reviewPath(item, item.due).rounds.some((r) => r.current),
    false,
  )
  const legacy = { ...item, maintenance: undefined, past: undefined }
  assert.equal(reviewPath(legacy, legacy.due).completed, 6)
  const five = { ...legacy, due: addDays(legacy.last, 60) }
  assert.equal(reviewPath(five, today).completed, 5)
  const paused = change(legacy, { kind: 'pause' }, legacy.due)
  const resumed = change(paused, { kind: 'resume' }, legacy.due)
  assert.equal(reviewPath(resumed, legacy.due).completed, 6)
  const later = change(resumed, { kind: 'defer' }, resumed.due)
  assert.equal(reviewPath(later, later.due).completed, 6)
  for (const rating of ['again', 'uncertain']) {
    const reset = change(later, { kind: 'grade', rating }, later.due)
    assert.equal(reviewPath(reset, later.due).completed, 0)
    assert.equal(reset.maintenance, undefined)
    assert.equal(reviewHistory(reset)[1].rating, 'clear')
  }
})
test('browsing a map cannot invent scheduled days or list dates for a paused or sample topic', () => {
  for (const item of [undefined, { ...first, paused: true }]) {
    const path = reviewPath(item, today)
    assert.equal(path.on, undefined)
    assert.equal(
      path.rounds.some((r) => r.date || r.current),
      false,
    )
    assert.equal(path.remaining, 6)
  }
  const before = { ...first, due: '2026-12-02' }
  const path = reviewPath(before, today)
  assert.equal(path.rounds[1].date, addDays(today, 3))
  assert.deepEqual([...indexReviewDays(groupReviews([before], today), today).keys()], [today])
})
test('successful recalls lengthen gaps from actual review date and saturate at 90 days', () => {
  let t = first,
    day = '2027-01-01'
  for (const n of [3, 7, 14, 30, 60, 90, 90, 90]) {
    assert.equal(interval(t, 'clear'), n)
    t = change(t, { kind: 'grade', rating: 'clear' }, day)
    assert.equal(daysBetween(day, t.due), n)
    assert.equal(groupReviews([t], day).done, 1)
    day = t.due
  }
  for (const [rating, n] of [
    ['again', 1],
    ['uncertain', 2],
  ]) {
    const difficult = change(t, { kind: 'grade', rating }, day)
    assert.equal(daysBetween(day, difficult.due), n)
    assert.equal(interval(difficult, 'clear'), 3)
  }
})
test('defer does not count as completion, pause is silent, resume starts tomorrow, rename keeps progress', () => {
  const t = { ...first, last: '2026-12-04', rating: 'clear', step: 3 }
  const tomorrow = change(t, { kind: 'defer' })
  assert.equal(tomorrow.step, 3)
  assert.equal(tomorrow.last, t.last)
  const summary = groupReviews([tomorrow], today)
  assert.equal(summary.deferred, 1)
  assert.equal(summary.done, 0)
  assert.equal(groupReviews([tomorrow], tomorrow.due).due.length, 1)
  const back = change(tomorrow, { kind: 'today' })
  assert.equal(back.deferred, undefined)
  const paused = change(back, { kind: 'pause' })
  assert.equal(groupReviews([paused], '2027-01-01').due.length, 0)
  assert.throws(() => change(paused, { kind: 'grade', rating: 'again' }))
  const resumed = change(paused, { kind: 'resume' })
  assert.equal(resumed.due, addDays(today, 1))
  assert.deepEqual(change(resumed, { kind: 'update', title: '新名字' }), {
    ...resumed,
    title: '新名字',
  })
  assert.equal(change(t, { kind: 'remove' }), undefined)
})

test('a topic keeps ordered questions, one optional note and a single schedule', () => {
  const link = { library: 'a'.repeat(64), path: '影像基础/CT 图像显示.md' }
  const questions = ['窗宽和窗位分别控制什么？', '如何计算显示范围？']
  const draft = addDrafts(
    [],
    [
      {
        title: ' CT 窗宽\n与窗位 ',
        link,
        questions: ['', ' 窗宽和窗位分别控制什么？  ', '\t', questions[1]],
      },
    ],
    '2026-12-17',
  )
  assert.equal(draft.added.length, 1)
  const t = draft.items[0]
  assert.equal(t.title, 'CT 窗宽 与窗位')
  assert.deepEqual(t.questions, questions)
  assert.deepEqual(t.link, link)
  assert.equal(groupReviews(draft.items, today).due.length, 1)
  const graded = change(t, { kind: 'grade', rating: 'clear' })
  const renamed = change(graded, { kind: 'update', title: 'CT 成像' })
  assert.deepEqual(renamed, { ...graded, title: 'CT 成像' })
  const relink = { ...link, path: '图像重建/讲解.html' }
  const revised = change(renamed, {
    kind: 'update',
    title: renamed.title,
    link: relink,
    questions: ['修改后的问题？'],
  })
  assert.deepEqual(revised, { ...renamed, link: relink, questions: ['修改后的问题？'] })
  const { link: _, questions: q, ...rest } = revised
  assert.deepEqual(
    change(revised, { kind: 'update', title: revised.title, link: null, questions: [' '] }),
    rest,
  )
  const paused = change(rest, {
    kind: 'update',
    title: rest.title,
    questions,
    progress: 'pause',
  })
  assert.deepEqual(paused, { ...rest, questions, paused: true })
  assert.equal(
    change(paused, { kind: 'update', title: rest.title, progress: 'resume' }).due,
    '2026-12-19',
  )
  assert.throws(() => addDrafts([t], [{ title: t.title, link, questions }], today), /原进度已保留/)
  assert.deepEqual(change(first, { kind: 'update', title: first.title, questions, link }), {
    ...first,
    questions,
    link,
  })
})
test('numbered paste respects decimals and medical notation; invalid questions fail without truncation', () => {
  assert.deepEqual(
    pastedQuestions(
      '1. 窗宽？\r\n2、窗位？\n\n- 对比度？\n（4）显示范围？\n1.5 T 与 3 T\n-900 HU\n• 511 keV\n3) 再想一想',
    ),
    [
      '窗宽？',
      '窗位？',
      '对比度？',
      '显示范围？',
      '1.5 T 与 3 T',
      '-900 HU',
      '511 keV',
      '再想一想',
    ],
  )
  assert.deepEqual(prepareQuestions(['', ' \t  ', '  一个\n  问题  ']), ['一个 问题'])
  assert.deepEqual(prepareQuestions(['🧠'.repeat(500)]), ['🧠'.repeat(500)])
  assert.throws(() => prepareQuestions(['一', '测'.repeat(501)]), /第 2 个问题/)
  assert.throws(() => prepareQuestions(Array(51).fill('x')), /50/)
  assert.throws(
    () => change(first, { kind: 'update', title: '测试', questions: ['x'.repeat(501)] }),
    /500/,
  )
  assert.equal(
    addDrafts([], [{ title: '独立标题', questions: [] }], today).items[0].questions,
    undefined,
  )
})

test('batch format is explicit and questions stay under their title', () => {
  const raw = 'CT 窗宽与窗位\r\n1. 窗宽控制什么？\r\n- 窗位呢？\r\n\r\n部分容积效应\r\n如何形成？'
  const groups = parseBatch(raw, 'groups')
  assert.deepEqual(groups, [
    { title: 'CT 窗宽与窗位', questions: ['窗宽控制什么？', '窗位呢？'] },
    { title: '部分容积效应', questions: ['如何形成？'] },
  ])
  assert.deepEqual(
    parseBatch(raw, 'titles').map((t) => t.title),
    ['CT 窗宽与窗位', '窗宽控制什么？', '窗位呢？', '部分容积效应', '如何形成？'],
  )
  assert.deepEqual(
    parseBatch(
      '## CT 窗宽与窗位\n\n1. 窗宽控制什么？\n\n2、窗位呢？\n## 部分容积效应\n\n- 如何形成？',
      'groups',
    ),
    groups,
  )
  assert.deepEqual(
    parseBatch('1.5 T\n3 T\n-900 HU', 'titles').map((x) => x.title),
    ['1.5 T', '3 T', '-900 HU'],
  )
  assert.deepEqual(parseBatch('A\nq\n---\nB\n\n\n', 'groups'), [
    { title: 'A', questions: ['q'] },
    { title: 'B', questions: [] },
  ])
})
test('preview and atomic batch agree on deduplication, links and empty questions', () => {
  const a = { library: 'a'.repeat(64), path: 'CT/信号.md' },
    b = { ...a, path: 'MR/信号.md' }
  const groups = [
    { title: 'CT', questions: ['对比度？', '噪声？'], link: a },
    { title: 'MR', questions: ['信号？'], link: b },
    { title: 'pet' },
    { title: ' CT ', questions: ['对比度？', '  噪声？ '] },
    first,
  ]
  const summary = previewBatch(groups, [first])
  assert.deepEqual(
    [summary.count, summary.questions, summary.skipped, summary.invalid],
    [3, 3, 2, 0],
  )
  const { items, added } = addDrafts([first], groups, today)
  assert.equal(items[0], first)
  assert.deepEqual(
    added.map((t) => t.link),
    [a, b, undefined],
  )
  assert.deepEqual(
    added.map((t) => t.questions),
    [['对比度？', '噪声？'], ['信号？'], undefined],
  )
  assert.equal(new Set(added.map((t) => t.id)).size, 3)
  assert.ok(added.every((t) => t.due === '2026-12-19'))
  const invalid = groups.concat({ title: 'too long', questions: ['问'.repeat(501)] })
  assert.equal(previewBatch(invalid, [first]).invalid, 1)
  assert.throws(() => addDrafts([first], invalid, today), /500/)
  assert.equal(items.length, 4)
})

test('links follow titles through reorder, rename and duplicate edits without bleeding into a replacement paste', () => {
  const a = { library: 'a'.repeat(64), path: 'CT/图像质量.md' },
    b = { ...a, path: 'MR/图像质量.md' }
  const old = [
    { title: 'CT', questions: ['如何？'], link: a },
    { title: 'MR', link: b },
  ]
  const next = (text, inline = false) =>
    keepBatchLinks(old, parseBatch(text, 'groups'), inline).map((d) => d.link)
  assert.deepEqual(next('MR\n\nPET\n\nCT\n如何？'), [b, undefined, a])
  assert.deepEqual(next('MR\n\nPET\n\nct\n问题？'), [b, undefined, undefined])
  assert.deepEqual(next('CT1\n如何？\n\nMR', true), [a, b])
  assert.deepEqual(next('CT1\n如何？\n\nMR'), [undefined, b])
  assert.deepEqual(next('CT1\n新问题？\n\nMR', true), [undefined, b])
  assert.deepEqual(next('CT\n如何？\n\nct\n\nMR'), [a, undefined, b])
  assert.deepEqual(next('CT\n如何？\n\nCT\n如何？', true), [a, undefined])
  assert.deepEqual(next('PET\n\nMR'), [undefined, b])
  assert.deepEqual(
    old.map((d) => d.link),
    [a, b],
  )
})
test('unit case and question text distinguish prompts, including after a replacement paste', () => {
  const link = { library: 'a'.repeat(64), path: '低频/示例.md' }
  const low = { title: '信号 1 mHz', questions: ['周期是多少？'], link }
  const high = { title: '信号 1 MHz', questions: low.questions }
  const different = { title: low.title, questions: ['如何采样？'] }
  const old = change({ ...first, ...low }, { kind: 'grade', rating: 'clear' })
  const drafts = [low, high, different, { ...different, questions: [' 如何采样？ '] }]
  const plan = previewBatch(drafts, [old])
  assert.deepEqual([plan.count, plan.questions, plan.skipped], [2, 2, 2])
  assert.deepEqual(
    plan.entries.map((entry) => entry.sameTitle),
    [false, false, true, false],
  )
  const { items, added } = addDrafts([old], drafts, today)
  assert.equal(items[0], old)
  assert.deepEqual(
    added.map((t) => t.title),
    [high.title, different.title],
  )
  assert.ok(added.every((t) => !t.link && t.step === 0 && t.due === '2026-12-19'))
  assert.deepEqual(keepBatchLinks([low], [high, different]), [high, different])
  const revised = editTopic(items, added[1], { kind: 'update', ...different }, today)
  assert.equal(revised.items[0], old)
  assert.throws(() => editTopic(items, added[1], { kind: 'update', ...low }, today), /问题相同/)
})

test('explicit batch append only copies new questions and preserves the original schedule and shortcut', () => {
  const link = { library: 'a'.repeat(64), path: 'CT/观察.md' }
  const old = { ...first, title: '窗位', link, questions: ['怎样调整？'], step: 4, paused: true }
  const before = structuredClone(old)
  const row = { title: '窗位', questions: ['怎样调整？', '怎样观察？', ' 怎样观察？ '] }
  const plan = previewBatch([row], [old])
  assert.equal(plan.entries[0].append?.id, old.id)
  assert.deepEqual(plan.entries[0].append?.questions, ['怎样观察？'])
  assert.equal(plan.appended, 0)
  const selected = { ...row, appendTo: old.id }
  const result = previewBatch([selected], [old])
  assert.deepEqual([result.count, result.appended, result.invalid], [0, 1, 0])
  const only = addDrafts([old], [selected], today)
  assert.equal(only.added.length, 0)
  assert.deepEqual(only.items, [{ ...old, questions: ['怎样调整？', '怎样观察？'] }])
  assert.doesNotMatch(only.message, /明天/)
  const mixed = addDrafts([old], [selected, { title: '窗宽' }, row], today)
  assert.equal(mixed.added.length, 1)
  assert.equal(mixed.added[0].due, '2026-12-19')
  assert.deepEqual(mixed.items[0], only.items[0])
  assert.deepEqual(old, before)
  assert.deepEqual(keepBatchLinks([selected], [row]), [selected])
  assert.deepEqual(keepBatchLinks([selected], [{ title: '窗位', questions: ['变更'] }]), [
    { title: '窗位', questions: ['变更'] },
  ])
})
test('append never guesses between names, conflicts, replaced records or full question lists', () => {
  const old = { ...first, questions: ['A'] }
  const row = { title: old.title, questions: ['B'] }
  const reject = (rows, items) => {
    assert.equal(previewBatch(rows, items).entries[0].append, undefined)
    const stale = [{ ...rows[0], appendTo: old.id }, ...rows.slice(1)]
    assert.throws(() => addDrafts(items, stale, today), /追加/)
  }
  reject([row], [old, { ...old, id: 'other', questions: ['C'] }])
  reject([row], [])
  reject([row, { ...row, questions: ['C'] }], [old])
  reject([{ ...row, link: { library: 'b'.repeat(64), path: 'B.md' } }], [old])
  reject([row], [{ ...old, questions: Array.from({ length: 50 }, (_, i) => 'A' + i) }])
  const stale = { ...row, appendTo: old.id }
  assert.throws(() => addDrafts([{ ...old, id: 'replaced' }], [stale], today), /追加/)
  assert.equal(
    previewBatch([row], [{ ...old, questions: ['A', 'B'] }]).entries[0].append,
    undefined,
  )
})

test('independent records restored from a second device can still be relinked or paused', () => {
  const question = { title: '窗宽与窗位', questions: ['怎样调整？'] }
  const earlier = addDrafts([], [question], today).added[0]
  const later = addDrafts([], [question], today).added[0]
  const link = { library: 'b'.repeat(64), path: '新笔记.md' }
  const linked = editTopic([earlier, later], later, { kind: 'update', ...question, link }, today)
  assert.deepEqual(linked.items[1].link, link)
  assert.equal(linked.items[0], earlier)
  const paused = editTopic(
    linked.items,
    linked.items[1],
    { kind: 'update', ...question, link: null, progress: 'pause' },
    today,
  )
  assert.equal(paused.items[1].paused, true)
  assert.ok(!paused.items[1].link)
})

test('same-title question groups can be skipped explicitly and keep distinct links on reorder', () => {
  const firstLink = { library: 'a'.repeat(64), path: 'CT/信号.md' }
  const secondLink = { ...firstLink, path: 'MR/信号.md' }
  const a = { title: '信号', questions: ['CT 的表现？'] }
  const b = { title: '信号', questions: ['MR 的表现？'] }
  const previous = [
    { ...a, link: firstLink },
    { ...b, link: secondLink },
  ]
  const reversed = keepBatchLinks(previous, [b, a])
  assert.deepEqual(
    reversed.map((row) => row.link),
    [secondLink, firstLink],
  )
  const skipped = [previous[0], { ...previous[1], skip: true }, b]
  const plan = previewBatch(skipped, [])
  assert.deepEqual([plan.count, plan.skipped], [1, 2])
  const { items } = addDrafts([], skipped, today)
  assert.equal(items.length, 1)
  assert.deepEqual(items[0].link, firstLink)
  assert.ok(!('skip' in items[0]))
  const [title] = parseBatch('信号', 'titles')
  assert.equal(previewBatch([title], items).skipped, 1)
  const kept = keepBatchLinks([{ ...title, skip: false }], [title])
  assert.equal(previewBatch(kept, items).count, 1)
  assert.deepEqual(
    addDrafts(items, kept, today).added.map((row) => row.questions),
    [undefined],
  )
  const titles = switchBatchFormat(previous, [{ title: a.title }, { title: b.title }])
  assert.ok(titles.drafts.every((row) => !row.link))
  const back = switchBatchFormat(titles.drafts, [a, b], titles.inactive)
  assert.deepEqual(back.drafts, previous)
})
test('note picker retains folder order and matching ancestors without touching the sidebar', () => {
  const note = (path, children) => ({ path, key: path.toLowerCase(), children })
  const paths = (rows) => rows.map((r) => r.path)
  const tree = [
    note('影像', [
      note('影像/CT', [note('影像/CT/图像质量.md'), note('影像/CT/成像.html')]),
      note('影像/MR', [note('影像/MR/图像质量.md')]),
    ]),
    note('其他.md'),
  ]
  const original = new Set(['影像'])
  const local = toggleFolder(original, '影像/CT')
  assert.deepEqual(paths(visibleRows(tree, original)), ['影像', '影像/CT', '影像/MR', '其他.md'])
  assert.deepEqual(paths(visibleRows(tree, local)), [
    '影像',
    '影像/CT',
    '影像/CT/图像质量.md',
    '影像/CT/成像.html',
    '影像/MR',
    '其他.md',
  ])
  const both = matchingPaths(tree, '图像质量')
  assert.equal(both.count, 2)
  assert.deepEqual(paths(visibleRows(tree, both.paths, both.paths)), [
    '影像',
    '影像/CT',
    '影像/CT/图像质量.md',
    '影像/MR',
    '影像/MR/图像质量.md',
  ])
  const unique = matchingPaths(tree, 'ct 图像质量')
  assert.equal(unique.count, 1)
  assert.deepEqual(paths(visibleRows(tree, unique.paths, unique.paths)), [
    '影像',
    '影像/CT',
    '影像/CT/图像质量.md',
  ])
  assert.equal(matchingPaths(tree, '   '), undefined)
  assert.equal(matchingPaths(tree, 'missing').count, 0)
  assert.deepEqual(toggleFolder(local, '影像/CT'), original)
  assert.deepEqual([...original], ['影像'])
})

test('round-tripping the format keeps links to hidden titles but respects an explicit unlink', () => {
  const a = { library: 'a'.repeat(64), path: 'CT/图像质量.md' }
  const b = { ...a, path: 'MR/图像质量.md' }
  const text = 'CT\nMR'
  const titles = [
    { title: 'CT', link: a },
    { title: 'MR', link: b },
  ]
  const groups = switchBatchFormat(titles, parseBatch(text, 'groups'))
  assert.deepEqual(groups.drafts, [{ title: 'CT', questions: ['MR'], link: a }])
  assert.deepEqual(groups.inactive, [titles[1]])
  assert.deepEqual(
    addDrafts([], groups.drafts, today).added.map((t) => t.link),
    [a],
  )
  const back = switchBatchFormat(groups.drafts, parseBatch(text, 'titles'), groups.inactive)
  assert.deepEqual(back.drafts, titles)
  assert.deepEqual(back.inactive, [])
  const unlinked = switchBatchFormat(
    [{ title: 'CT', questions: ['MR'] }],
    parseBatch(text, 'titles'),
    groups.inactive,
  )
  assert.deepEqual(unlinked.drafts, [{ title: 'CT' }, titles[1]])
})
