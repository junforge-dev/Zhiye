import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkpoint, fingerprint, loadReading, markVisit, moveCandidate } from '../src/reading.ts'
import MarkdownIt from 'markdown-it'
import { installLocalLinks, localImageSource, withinLibrary } from '../src/localLinks.ts'
import { textMatches } from '../src/textMatches.ts'
import { outlineRows } from '../src/outline.ts'
import { blockSignature, changeGroups, renderedSignature } from '../src/changes.ts'

test('local URLs never clamp a missing parent to an unrelated file at the root', () => {
  assert.equal(withinLibrary('A.md', '../B.md'), false)
  for (const path of [
    '../../B.md', '..\\..\\B.md', '../%2e%2E/.assets/wave.png',
    '.././/..//demo.html', '/folder/../../B.md', ' %2e.%2f%2E%2e%2fB.md',
    '..%5c..%5cB.md', 'paperres://notes/../B.md', '../.\t./B.md',
  ]) assert.equal(withinLibrary('目录/A.md', path), false, path)
  for (const path of ['../.assets/波形.png', '../B.md#原理', '/图/../图.html',
    '#../目录', './子目录/../../图.png', './B.md?next=../../../', '文..字/01.md'])
    assert.equal(withinLibrary('目录/A.md', path), true, path)
})

test('a possible copy is considered only when both filename matches are unique', () => {
  const path = '分类一/说明.md'
  const other = '分类二/说明.md'
  const unrelated = '00/其他.md'
  assert.equal(moveCandidate(path, [path, unrelated], [unrelated, other]), other)
  assert.equal(moveCandidate(path, [path, other], [unrelated, other]), undefined)
  assert.equal(moveCandidate(path, [path], [other, '分类三/说明.md']), undefined)
  assert.equal(moveCandidate(path, [path], [path, other]), undefined)
  assert.equal(moveCandidate(path, [path], [unrelated]), undefined)
  assert.equal(moveCandidate(path, [], [other]), undefined)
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

test('native word matching keeps literal operators, subscripts and sparse offsets', () => {
  const body = '写e_axis。 E_axis foo_e_axis e_axis2 + f(x) '.repeat(1000)
  const hit = textMatches(body, 'e_axis', { caseSensitive: true, word: 'whole' })
  assert.equal(hit.count, 1000)
  assert.equal(hit.at(897).start, body.length / 1000 * 897 + 1)
  assert.equal(textMatches(body, 'f(x)', { word: 'whole' }).count, 1000)
  assert.equal(textMatches(body, 'e_axis', { word: 'prefix' }).count, 3000)
  assert.equal(textMatches(body, '', { word: 'whole' }).count, 0)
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

test('new file-reading sessions and image cache versions are not text edits', () => {
  const figure = (base, version, name = 'wave.svg', fragment = '') =>
    renderedSignature({
      outerHTML: `<p><img src="${base}/.assets/${name}?v=${version}${fragment}" data-local=".assets/${name}"></p>`,
    })
  const first = figure('paperres://a11b-0c7e', 2)
  assert.equal(first, figure('paperres://aa04-b749', 31))
  assert.equal(first, figure('https://45e0ad.notes.zhiye.invalid', 1))
  assert.notEqual(first, figure('paperres://a11b-0c7e', 2, 'phase.svg'))
  assert.notEqual(first, figure('paperres://a11b-0c7e', 2, 'wave.svg', '#detail'))
  assert.notEqual(renderedSignature({outerHTML:'<p>v=2</p>'}), renderedSignature({outerHTML:'<p>v=3</p>'}))
})

test('external edits are grouped at new document positions, including removed text', () => {
  const old = ['title', 'a', 'b', 'c', 'd', 'e']
  assert.deepEqual(changeGroups(old, old), [])
  assert.deepEqual(changeGroups(old, ['start', 'title', 'a', 'B', 'B2', 'c', 'e']), [
    { at: 0, added: 1, removed: 0 },
    { at: 3, added: 2, removed: 1 },
    { at: 6, added: 0, removed: 1 },
  ])
  assert.deepEqual(changeGroups(old, ['title', 'a']), [{ at: 2, added: 0, removed: 4 }])
  assert.deepEqual(changeGroups(old, []), [{ at: 0, added: 0, removed: 6 }])
  assert.deepEqual(changeGroups([], ['new']), [{ at: 0, added: 1, removed: 0 }])
  assert.deepEqual(changeGroups(['a','repeat','b','repeat','c'],['a','repeat','B','repeat','c']),
    [{ at: 2, added: 1, removed: 1 }])
})

test('revision comparisons are stable on long and repetitive notes', () => {
  const before = Array.from({length: 30000}, (_, i) => i%2 ? '---' : String(i))
  const after = before.slice()
  after[18] = 'new'
  after.splice(29000,0,'another')
  assert.deepEqual(changeGroups(before,after),[
    {at:18,added:1,removed:1}, {at:29000,added:1,removed:0}
  ])
  const text = '长段落'.repeat(500)
  assert.notEqual(blockSignature(text + '一'), blockSignature(text + '二'))
  assert.ok(blockSignature(text).length <= 20)
})

test('changing order, repetitions and deletions cannot produce invalid jump targets', () => {
  let seed = 17
  const random = (cap) => (seed = (1664525 * seed + 1013904223) >>> 0) % cap
  const blocks = () => Array.from({length:random(48)},()=>String(random(7)))
  for (let n=0;n<500;n++) {
    const left = blocks(),right = blocks()
    const groups=changeGroups(left,right)
    let a=0,b=0
    for (const {at,added,removed} of groups) {
      const same=at-b
      assert.ok(same>=0 && at+added<=right.length && a+same+removed<=left.length)
      assert.deepEqual(left.slice(a,a+same),right.slice(b,at))
      a+=same+removed
      b=at+added
    }
    assert.deepEqual(left.slice(a),right.slice(b))
  }
})

test('rendered find respects block boundaries while keeping inline text and DOM offsets', async () => {
  // Node's TypeScript loader needs the extension that the client bundler infers.
  const { registerHooks } = await import('node:module')
  const entry = new URL('../src/findIndex.ts', import.meta.url)
  const hook = registerHooks({
    resolve(name, context, next) {
      return next(
        (context.parentURL === entry.href && ['./textMatches', './formulaText'].includes(name)) ||
          (context.parentURL === new URL('./formulaText.ts', entry).href && name === './inlineMath')
          ? name + '.ts' : name,
        context,
      )
    },
  })
  const { makeIndex } = await import(entry).finally(() => hook.deregister())

  // Minimal detached tree. Ranges must point to the original UTF-16 text runs,
  // never to a separator or to copies of the article.
  function e(tag, ...content) {
    const children = content.map((node) =>
      typeof node === 'string' ? { nodeType: 3, data: node, length: node.length } : node,
    )
    for (let i = 1; i < children.length; i++) children[i - 1].nextSibling = children[i]
    const [localName, ...attributes] = tag.split(' ')
    return {
      nodeType: 1,
      localName,
      classList: { contains: name => attributes.includes('.' + name) },
      childNodes: children,
      matches: (selector) =>
        selector.split(',').some((s) => s === localName || attributes.includes(s)),
      firstChild: children[0],
    }
  }
  const article = (...items) => ({
    ...e('article', ...items),
    ownerDocument: {
      createRange: () => ({
        setStart(node, offset) {
          this.from = [node, offset]
        },
        setEnd(node, offset) {
          this.to = [node, offset]
        },
        setStartBefore(node) { this.before = node },
        setEndAfter(node) { this.after = node },
      }),
    },
  })

  const fraction = Object.assign(e('span .inline-formula', e('span .katex','视觉顺序')), {
    getAttribute: () => '1 / ‖M⁻¹ · e_axis‖',
    querySelector: () => ({}),
  })
  const math = makeIndex(article(e('p', '距离为 ', fraction, '。')))
  assert.equal(math('视觉顺序').count, 0)
  assert.equal(math('E_AXIS').count, 1)
  assert.equal(math('E_AXIS', { caseSensitive: true }).count, 0)
  assert.equal(math('axis', { word: 'whole' }).count, 0)
  assert.equal(math('e_axis', { word: 'whole' }).count, 1)
  assert.equal(math('e_a', { word: 'prefix' }).count, 1)
  assert.equal(math('‖M⁻¹ · e_axis‖', { caseSensitive: true }).count, 1)
  assert.equal(math('距离为 1 / ‖M⁻¹ · e_axis‖。').count, 1)
  const match = math('e_axis').range(0)
  assert.equal(match.before, fraction)
  assert.equal(match.after, fraction)
  const first = e('p', '前🔖', e('strong', '信'), e('em', e('a', '号')), '后')
  const lookup = makeIndex(
    article(
      e('h1', '标题'),
      first,
      e('p', '紧邻'),
      e('table', e('tr', e('td', '频域'), e('td', '信号'))),
      e('div', '左', e('br'), '右'),
      e('div', '外', e('p', '中'), '尾'),
      e('details', e('summary', '展开'), e('p', '折叠正文')),
    ),
  )
  for (const falseHit of ['题前', '后紧', '域信', '左右', '外中', '中尾', '开折', '后\0紧'])
    assert.equal(lookup(falseHit).count, 0, falseHit)
  assert.equal(lookup('折叠正文').count, 1)
  assert.equal(lookup('前🔖信号后').count, 1)
  assert.equal(lookup('信号后').count, 1)
  assert.equal(lookup('信号').count, 2)
  const range = lookup('🔖信号').range(0)
  assert.equal(range.from[0], first.firstChild)
  assert.equal(range.from[1], 1)
  assert.equal(range.to[0], first.firstChild.nextSibling.nextSibling.firstChild.firstChild)
  assert.equal(range.to[1], 1)
  for (const tag of [
    'button',
    'span [hidden]',
    'div .diagram',
    'span [data-skip-find]',
    'div .demo-stage',
    'script',
    'style',
  ]) {
    const find = makeIndex(article(e('p', '甲', e(tag, e('b', '排除')), '乙')))
    for (const term of ['甲乙', '排除', '甲 乙']) assert.equal(find(term).count, 0, tag)
  }

  for (const tag of ['br', 'hr', 'img', 'button', 'input', 'span [hidden]', 'div .diagram']) {
    const split = makeIndex(article(e('p', '甲', e(tag), '乙')))
    assert.equal(split('甲乙').count, 0, tag)
    assert.equal(split('甲\0乙').count, 0, tag)
  }
  // An invalid cross-block occurrence must not hide the next valid occurrence.
  const overlap = makeIndex(article(e('p', '甲'), e('p', '甲甲')))
  assert.equal(overlap('甲甲').count, 1)
  assert.equal(overlap('甲甲').range(0).from[0].data, '甲甲')

  const repeats = Array.from({ length: 1100 }, () => e('p', '图🔖'))
  const many = makeIndex(article(...repeats))
  const hits = many('🔖')
  assert.equal(hits.count, repeats.length)
  assert.equal(many('🔖图').count, 0)
  for (const i of [0, 512, 639, 1099]) {
    const r = hits.range(i)
    assert.equal(r.from[0], repeats[i].firstChild)
    assert.equal(r.from[1], 1)
    assert.equal(r.to[1], 3)
  }
})

import { addVisit, recordDetour, trailTarget, rebaseVisits } from '../src/readingTrail.ts'

test('a local detour preserves exact scroll locations and only branches on a real move', () => {
  const trail = { pages: [], at: -1 }
  const start = { path: '笔记.md', position: 435, place: { index: 7, top: 31, fingerprint: 'note' } }
  const next = { path: start.path, position: 2600 }
  const exists = (p) => p
  addVisit(trail, start)
  assert.equal(recordDetour(trail, { from: start, to: next }), true)
  assert.equal(trailTarget(trail, -1, exists), 0)
  assert.deepEqual(trail.pages[0], start)
  trail.at = 0
  assert.equal(trailTarget(trail, 1, exists), 1)
  assert.equal(recordDetour(trail, { from: start, to: { ...start, position: 436 } }), false)
  assert.equal(trail.pages.length, 2)
  assert.equal(recordDetour(trail, { from: next, to: { path: '另一篇.md', position: 0 } }), false)
  addVisit(trail, { path: '另一篇.md' })
  assert.equal(trailTarget(trail, 1, exists), -1)
  assert.equal(trail.pages[1].path, '另一篇.md')
})

test('cycling through matches takes just one back step per find or revision session', () => {
  const start = { path: '波形.md', position: 201 }
  const trail = { pages: [start], at: 0 }
  const group = Symbol()
  for (let i = 0; i < 18; i++) {
    const to = { path: start.path, position: 900 + 420 * i }
    assert.ok(recordDetour(trail, { from: trail.pages[trail.at], to, group }))
  }
  assert.equal(trail.at, 1)
  assert.equal(trail.pages[0].position, 201)
  assert.equal(trail.pages[1].position, 8040)
  recordDetour(trail, { from: trail.pages[1], to: start, group: Symbol() })
  assert.equal(trail.at, 2)
  rebaseVisits(trail, start.path, '新目录/波形.md')
  assert.ok(trail.pages.every(p => p.path === '新目录/波形.md'))
  assert.equal(recordDetour(trail, { from: start, to: { ...start, position: 0 } }), false)
})

test('a filtered interlude never traps back/forward, and history is bounded', () => {
  const trail = { pages: [], at: -1 }
  for (const path of ['前篇.md', '波形.md', '隐藏.md', '波形.md']) addVisit(trail, { path })
  const visible = (p) => p !== '隐藏.md' ? p : undefined
  assert.equal(trailTarget(trail, -1, visible), 0)
  assert.equal(trailTarget(trail, -1, p => p), 2)
  for (let i = 0; i < 152; i++) addVisit(trail, { path: i + '.md' })
  assert.equal(trail.pages.length, 100)
  assert.equal(trail.at, 99)
  assert.equal(trail.pages[99].path, '151.md')
})

test('a hidden middle note does not erase two distinct places in the original', () => {
  const pages = [
    { path: 'A.md', position: 0 },
    { path: 'B.md' },
    { path: 'A.md', position: 1840 },
  ]
  const resolve = path => path === 'A.md' ? path : undefined
  assert.equal(trailTarget({ pages, at: 2 }, -1, resolve), 0)
  assert.equal(trailTarget({ pages, at: 0 }, 1, resolve), 2)
  pages[2].position = 1
  assert.equal(trailTarget({ pages, at: 2 }, -1, resolve), -1)
})
