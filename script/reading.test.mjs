import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkpoint, fingerprint, loadReading, markVisit } from '../src/reading.ts'
import { textMatches } from '../src/textMatches.ts'

test('a checkpoint contains neither raw text, links, search strings nor HTML authorization', () => {
  const place = { index: 2, top: -90.1, fingerprint: fingerprint('私密段落'), prefix: '私密段落' }
  const mark = {
    path: '随笔/读书.md',
    anchor: '私密标题',
    position: 213.2,
    place,
    trusted: true,
    query: '书',
  }
  assert.deepEqual(checkpoint(mark), {
    path: mark.path,
    position: 213,
    place: { index: 2, top: -90, fingerprint: place.fingerprint },
  })
  assert.deepEqual(checkpoint({ ...mark, path: '一.HTML' }), { path: '一.HTML' })
  assert.notEqual(fingerprint('私密段落'), fingerprint('另外的段落'))
})

test('invalid preferences, unexpected types and invalid locations cannot replace working pages', () => {
  assert.deepEqual(loadReading('broken'), loadReading())
  const data = loadReading(
    JSON.stringify({
      favorites: [false, null, '', 'a.md', '../a.md', 'a.md'],
      recent: [
        { path: '/outside' },
        null,
        { path: 'x.md', position: -10 },
        { path: 'x.md' },
        { path: 'a.md', place: 5 },
      ],
    }),
  )
  assert.deepEqual(data, { favorites: ['a.md'], recent: [{ path: 'x.md' }, { path: 'a.md' }] })
})

test('recent entries are bounded, scoped by full path and ordered by the latest visit', () => {
  let state = loadReading()
  for (let i = 0; i < 125; i++) state = markVisit(state, { path: i + '/同名.md' })
  state = markVisit(state, { path: '60/同名.md', position: 500 })
  assert.equal(state.recent.length, 100)
  assert.equal(state.recent[0].position, 500)
  assert.equal(state.recent[1].path, '124/同名.md')
  assert.equal(state.recent.at(-1).path, '25/同名.md')
  assert.deepEqual(loadReading(JSON.stringify(state)), state)
})

test('literal and Unicode matches keep exact code-unit offsets across sparse blocks', () => {
  const text = '🔖书A.[0]'.repeat(12000)
  const hits = textMatches(text, 'a.[0]')
  assert.equal(hits.count, 12000)
  for (const i of [11999, 512, 513, 639, 640, 511, 0, 255, 6091]) {
    const hit = hits.at(i)
    assert.equal(hit.start, i * 8 + 3)
    assert.equal(text.slice(hit.start, hit.end + 1), 'A.[0]')
  }
  assert.equal(textMatches(text, '').count, 0)
  assert.equal(textMatches('`${...}`', '${').count, 1)
  assert.deepEqual(textMatches(text, '🔖').at(999), { start: 7992, end: 7993 })
  assert.throws(() => hits.at(hits.count), RangeError)
})
