import { test } from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import { parseDemoBlock, parseLocalFrame, sameDemos, sameDemoTarget } from '../src/demoBlock.ts'

const md = new MarkdownIt({ html: true })
const demos = (input) => {
  const text = input.replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  return md
    .parse(text, {})
    .map((t) => parseDemoBlock(t, lines))
    .filter(Boolean)
}
const body = '<div id="a">动手试试</div>\n<script>const x = 2 < 3</script>'
const block = (info = 'zhiye-demo', source = body, mark = '```') =>
  [mark + info, source, mark].join('\n')

test('a complete top-level demo is distinct from HTML source and has exact content', () => {
  assert.deepEqual(demos('# 章\n\n' + block('zhiye-demo  波形 & 延迟') + '\n\n后记'), [
    { kind: 'demo', title: '波形 & 延迟', source: body + '\n' },
  ])
  assert.equal(demos(block().replaceAll('\n', '\r\n'))[0].title, '交互演示')
  assert.equal(demos(block('zhiye-demo', body, '~~~'))[0].source, body + '\n')
  for (const lang of ['html', 'js', 'HTML', 'zhiye-demo2', 'ZHIYE-DEMO', 'demo', '']) {
    assert.deepEqual(demos(block(lang)), [])
  }
  assert.deepEqual(demos(body), [])
})

test('instructions and incomplete edits can never be activated', () => {
  for (const sample of [
    '```zhiye-demo\n' + body,
    '```zhiye-demo',
    '````zhiye-demo\n' + body + '\n```',
    block('zhiye-demo', '    '),
    block('markdown', block(), '````'),
    block()
      .split('\n')
      .map((x) => '> ' + x)
      .join('\n'),
    '- item\n\n' +
      block()
        .split('\n')
        .map((x) => '  ' + x)
        .join('\n'),
    '    ' + block().replaceAll('\n', '\n    '),
  ])
    assert.deepEqual(demos(sample), [], sample)
})

test('a document update can retain a running frame only for the same demo set', () => {
  const many = block('zhiye-demo 甲') + '\n\n' + block('zhiye-demo 乙')
  const list = demos(many)
  assert.equal(list.length, 2)
  assert.ok(sameDemos(list, demos('正文变更\n\n' + many)))
  assert.ok(!sameDemos(list, demos(many.replace('2 < 3', '2 < 8'))))
  assert.ok(!sameDemos(list, demos(many.replace('甲', '乙'))))
  assert.ok(!sameDemos(list, list.slice(0, 1)))
  assert.ok(!sameDemos(list, list.slice().reverse()))
})

const frames = (input) =>
  md.parse(input, {}).flatMap((t) => parseLocalFrame(t, md.utils.unescapeAll) || [])

test('only explicit local HTML frames can become isolated demos', () => {
  const src = '../.assets/动画 1.html'
  const tag = `<iframe src="${src}" width="100%" height="520" frameborder="0" style="border-radius: 10px;"></iframe>`
  assert.deepEqual(frames(tag), [
    { kind: 'demo', title: '动画 1.html', source: '', attachment: src, height: 520 },
  ])
  const [a] = frames(`<IFRAME title="左 &amp; 右" loading=lazy
    src='./演示%201.HTM?v=1&amp;a=2' height=350></IFRAME>`)
  assert.equal(a.attachment, './演示%201.HTM?v=1&a=2')
  assert.equal(a.title, '左 & 右')
  assert.equal(a.height, 350)
  assert.equal(frames('<iframe src=../.asset/a.htm></iframe>')[0].title, 'a.htm')
  assert.equal(frames('<iframe src="a%20b.html"></iframe>')[0].title, 'a b.html')
  for (const input of [
    block('html', tag),
    block('markdown', tag),
    '> ' + tag,
    '    ' + tag,
    '<iframe src="a.html">',
    '<iframe srcdoc="<p>copy</p>" src="a.html"></iframe>',
    '<iframe src="a.html" src="b.html"></iframe>',
    '<div>' + tag + '</div>',
    ...[
      'https://example.org/a.html',
      '//example.org/a.htm',
      'data:text/html,foo.htm',
      'file:///tmp/test.htm',
      '../x.md',
      'foo.js',
      '',
      'folder.html/x',
      '/\\example.org/x.htm',
    ].map((src) => `<iframe src="${src}"></iframe>`),
  ])
    assert.deepEqual(frames(input), [], input)
  assert.ok(!sameDemos(frames(tag), frames(tag.replace('../.assets/', '../.asset/'))))
})

test('matching an embedded fallback is local, path-aware and preserves meaningful targets', () => {
  const base = 'paperres://library/重要概念/成像.md'
  const frame = '../.assets/图表/PET 原理.html'
  const match = (href) => sameDemoTarget(base, frame, href)
  for (const href of [
    frame,
    encodeURI(frame),
    '../.assets/图表/./PET%20原理.html',
    '/.assets/图表/PET 原理.html',
  ])
    assert.equal(match(href), true, href)
  for (const href of [
    frame + '?v=1',
    frame + '#more',
    '../.assets/其他/PET 原理.html',
    '../.assets/图表/pet 原理.html',
    'https://example.invalid/.assets/图表/PET 原理.html',
    '//other/.assets/图表/PET 原理.html',
    './test%2.html',
    '',
    '#top',
  ])
    assert.equal(match(href), false, href)
})
