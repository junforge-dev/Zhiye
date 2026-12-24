import { test } from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import mermaid from 'mermaid'
import { diagramBlock, diagramSource } from '../src/diagramSyntax.ts'
import { typoraRoot, localImageSource } from '../src/localLinks.ts'

const md = new MarkdownIt()
function charts(input) {
  const lines = input.split('\n')
  return md.parse(input, {}).flatMap((t) => diagramBlock(t, lines) || [])
}
const legacyFlow = `st=>start: 开始
op=>operation: 读图|past
cond=>condition: 已完成？
e=>end
st->op->cond
cond(yes)->e
cond(no, left)->op`
const legacySequence = `Title: 读取图像
participant 读者
读者->纸页: 打开笔记
Note right of 纸页: 本地读取
纸页-->读者: 完成
Note over 读者,纸页: 离线`

test('only complete diagram fences opt into rendering, with source preserved', () => {
  const text = 'flowchart LR\n  A[一] --> B[二]\n'
  for (const tag of ['mermaid', 'Mermaid', 'flow', 'flowchart', 'sequence']) {
    const block = charts('~~~' + tag + '\n' + text + '~~~')[0]
    assert.equal(block.kind, 'diagram')
    assert.equal(block.source, text)
  }
  for (const code of [
    '```mermaid\n' + text,
    '```mermaidx\n' + text + '```',
    '````markdown\n```mermaid\n' + text + '```\n````',
    '```html\n' + text + '```',
  ])
    assert.deepEqual(charts(code), [])
})

test('Typora flow and sequence preserve actual nodes, branches and names', async () => {
  mermaid.initialize({
    securityLevel: 'stricter',
    deterministic: true,
    output: { cssVariables: false },
  })
  for (const [format, text, labels] of [
    ['flow', legacyFlow, ['开始', '读图', '已完成', 'yes', 'no']],
    ['sequence', legacySequence, ['读者', '纸页', '打开笔记', '本地读取', '完成', '离线']],
    [
      'mermaid',
      'flowchart LR\n  A["读取 (α + β)"] -->|"延迟 2π"| B["导出"]',
      ['读取', '延迟', '导出'],
    ],
  ]) {
    const source = diagramSource(format, text)
    const { svg, width, height } = await mermaid.render('chart', source)
    assert.ok(width > 0 && height > 0)
    for (const label of labels) assert.ok(svg.includes(label), label)
    assert.doesNotMatch(svg, /<script|<foreignObject/i)
  }
  assert.throws(() => diagramSource('flow', 'a=>start: A\na->missing'))
  assert.throws(() => diagramSource('sequence', 'invalid syntax'))
  assert.throws(() => diagramSource('mermaid', 'a'.repeat(60000)))
})

test('Typora image roots apply to root-relative images only', () => {
  for (const [front, root] of [
    ["title: A\ntypora-root-url: '../图库 #1' # asset files", '../图库 #1'],
    ['typora-root-url:/Users/me/notes/', '/Users/me/notes/'],
    ['typora-root-url: ".."', '..'],
    ['typora-root-url: ./图库 # ok', './图库'],
    ['typora-root-url: ./资料 # test\nother: "demo"', './资料'],
    ['typora-root-url: file:///Users/me/notes/', '/Users/me/notes/'],
    ['title: typora-root-url: ./ignored', ''],
    ['typora-root-url: https://example.org/images', ''],
    ['typora-root-url: //example.org/images', ''],
  ])
    assert.equal(typoraRoot(front), root)
  const base = '../图库 #1/'
  assert.equal(localImageSource('/图.png', base), '../图库 %231/图.png')
  assert.equal(localImageSource('/A B.svg#mark', '..'), '../A B.svg#mark')
  assert.equal(localImageSource('../.assets/pic.png', base), '../.assets/pic.png')
  assert.equal(localImageSource('https://example.org/a.png', base), 'https://example.org/a.png')
  assert.equal(localImageSource('//example.org/a.png', base), '//example.org/a.png')
  assert.equal(localImageSource('/图.png', 'C:\\notes'), 'C:/notes/图.png')
})
