import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkpoint, fingerprint, loadReading, markVisit, newPathForNote } from '../src/reading.ts'
import MarkdownIt from 'markdown-it'
import { installLocalLinks, localImageSource } from '../src/localLinks.ts'
import { textMatches } from '../src/textMatches.ts'
import { outlineRows } from '../src/outline.ts'

test('a file re-created elsewhere is followed only when both filename matches are unique', () => {
  const path = '分类一/说明.md'
  const other = '分类二/说明.md'
  const unrelated = '00/其他.md'
  assert.equal(newPathForNote(path, [path, unrelated], [unrelated, other]), other)
  assert.equal(newPathForNote(path, [path, other], [unrelated, other]), undefined)
  assert.equal(newPathForNote(path, [path], [other, '分类三/说明.md']), undefined)
  assert.equal(newPathForNote(path, [path], [path, other]), undefined)
  assert.equal(newPathForNote(path, [path], [unrelated]), undefined)
  assert.equal(newPathForNote(path, [], [other]), undefined)
})

test('outline filter can find a folded heading without changing the tree', () => {
  const headings = ['总览', 'A', '采样原理', 'CT 伪影', 'B', 'ct 伪影'].map((title, index) => ({
    title,
    id: String(index),
    level: [1, 2, 4, 4, 2, 3][index],
  }))
  const folded = new Set(['1'])
  const tree = outlineRows(headings, folded, '')
  assert.deepEqual(
    tree.rows.map((row) => row.heading.title),
    ['总览', 'A', 'B', 'ct 伪影'],
  )
  assert.equal(tree.owners.get('3'), '1')
  assert.equal(tree.rows[1].branch, true)
  assert.equal(tree.rows[3].depth, 2)
  const filtered = outlineRows(headings, folded, ' CT ')
  assert.deepEqual(
    filtered.rows.map((r) => r.parent),
    ['A', 'B'],
  )
  assert.deepEqual(
    filtered.rows.map((r) => r.heading.id),
    ['3', '5'],
  )
  assert.equal(outlineRows(headings, folded, '无匹配').rows.length, 0)
  assert.deepEqual(outlineRows(headings, folded, ''), tree)
})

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

test('local image filenames distinguish # from a real fragment', () => {
  assert.equal(localImageSource('../.assets/图 #2 (3).png'), '../.assets/图 %232 (3).png')
  assert.equal(localImageSource('fig#1#2.svg#label'), 'fig%231%232.svg#label')
  assert.equal(localImageSource('photo%23cover.png?v=2'), 'photo%23cover.png?v=2')
  assert.equal(localImageSource('diagram.svg#view'), 'diagram.svg#view')
  assert.equal(localImageSource('figure.png?v=1#target'), 'figure.png?v=1#target')
  assert.equal(localImageSource('..\\.assets\\截图.svg'), '../.assets/截图.svg')
  assert.equal(localImageSource('.assets%5c图.png'), '.assets/图.png')
  assert.equal(
    localImageSource('https://example.org/map#test.png'),
    'https://example.org/map#test.png',
  )
})

test('Typora destinations can include spaces, balanced parentheses and optional titles', () => {
  const md = new MarkdownIt()
  installLocalLinks(md)
  for (const [raw, expected, title] of [
    ['../.assets/插图/图 #2 (3).svg "标题"', '../.assets/插图/图 #2 (3).svg', '标题'],
    ['../.assets/相册 (1)/图 (3).png', '../.assets/相册 (1)/图 (3).png'],
    ['assets/有(空 格).png', 'assets/有(空 格).png'],
    ['assets/a (b (c)).png', 'assets/a (b (c)).png'],
    ['assets/2026-01-01 09.28.36.svg "插图 (1)"', 'assets/2026-01-01 09.28.36.svg', '插图 (1)'],
    ["assets/foo bar.png 'hello'", 'assets/foo bar.png', 'hello'],
    ['assets\\_截图.png', 'assets/_截图.png'],
    ['..\\.assets\\图片 1.png', '../.assets/图片 1.png'],
    ['<C:\\笔记\\_图 片.png>', 'C:/笔记/_图 片.png'],
  ]) {
    const token = md.parseInline('![图](' + raw + ')', {})[0].children[0]
    assert.equal(token.type, 'image', raw)
    assert.equal(decodeURIComponent(token.attrGet('src')), expected, raw)
    assert.equal(token.attrGet('title'), title ?? null, raw)
  }
})

test('local path extension preserves CommonMark titles, escapes and unrelated links', () => {
  const plain = new MarkdownIt()
  const md = new MarkdownIt()
  installLocalLinks(md)
  for (const line of [
    '![图](a.png "图例 (1)")',
    '![图](a.png (图例))',
    '![图](a\\(b\\).png)',
    '![图](<foo bar.png>)',
    '![图](asset%20one.svg#id)',
    '[x](https://example.org/hello world.png)',
    '[x](bad link) ![图](file.png)',
    '![图](bad link)\n![图](good.png)',
    '[x](javascript:alert(1))',
    '[x](#标题)',
    '![a](ab (cd.png)',
    '![a](dir/image.svg) ![b](dir/image.png)',
    '![x](data:image/png;base64,YQ==)',
    '![x](http://example.org/a(b).png)',
  ])
    assert.equal(md.render(line), plain.render(line), line)
})
