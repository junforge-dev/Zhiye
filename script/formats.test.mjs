import { test } from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import mermaid from 'mermaid'
import katex from 'katex'
import { inlineMath, delimitedMath } from '../src/inlineMath.ts'
import { diagramBlock, diagramSource } from '../src/diagramSyntax.ts'
import { typoraRoot, localImageSource } from '../src/localLinks.ts'

test('typesets complete expressions but preserves the distinction between abs and norm', () => {
  for (const expression of ['|x|', '∣Δx∣', '|x − y|', '|a − b| ≤ 1 mm', '|f(x) - f(y)|']) {
    assert.match(inlineMath(expression), /\\lvert .* \\right\\rvert/)
  }
  for (const expression of ['‖x‖', '∥x∥', '||x||₂', '‖M⁻¹ · e_axis‖']) {
    assert.match(inlineMath(expression), /\\lVert .* \\right\\rVert/)
  }
  assert.equal(inlineMath('M⁻¹'), 'M^{-1}')
  assert.equal(inlineMath('M^{-1}'), 'M^{-1}')
  assert.equal(inlineMath('x² + y² = r²'), 'x^{2} + y^{2} = r^{2}')
  assert.equal(inlineMath('x₁²'), 'x_{1}^{2}')
  assert.equal(inlineMath('0.5×0.5×5 mm'), '0.5 \\times 0.5 \\times 5\\,\\mathrm{mm}')
  const directions = inlineMath('‖C‖/‖R‖/‖K‖')
  assert.equal(directions.split('/').length, 3)
  assert.doesNotMatch(directions, /frac/)
  const spacing = inlineMath('targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖')
  assert.match(spacing, /\\mathrm\{targetSpacingMm\} = \\dfrac\{1\}/)
  assert.match(spacing, /M\^\{-1\} \\cdot e_\{\\mathrm\{axis\}\}/)
})

test('generated math is valid offline KaTeX, with plain units and bounded scripts', () => {
  for (const expression of [
    '‖M⁻¹ · e_axis‖',
    '∥C∥/∥R∥/∥K∥',
    '||x||_2',
    '|Δx|',
    '√(x² + y²)',
    '∣x−y∣',
    'targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖',
    'intervals = min(2047, ceil(lengthMm / targetSpacingMm))',
    '0.5×0.5×5 mm',
    '2 mm',
    '1.5 T',
    '100 μm',
    'mm/格',
    'x₁²',
    '10⁻³',
    'x₁ ≤ x₂',
  ]) {
    const tex = inlineMath(expression)
    assert.ok(tex, expression)
    const html = katex.renderToString(tex, { trust: false, throwOnError: true, strict: 'ignore' })
    assert.match(html, /class="katex-html"/)
    assert.doesNotMatch(html, /katex-error|<iframe|<script/)
  }
})

test('code, paths, shell pipes, malformed input and oversized snippets stay literal', () => {
  for (const input of [
    '0',
    'lengthMm',
    'createGridAxis',
    'a = b',
    'a+b',
    'x^2',
    'x_2',
    'foo_bar',
    'a/b',
    'M--1',
    'cat file | grep abc',
    'echo || exit 1',
    'a | b | c',
    'a || b',
    '||',
    '| |',
    'a | b',
    'x |= y',
    '||x|',
    '‖x|',
    'M⁻',
    'a^^-1',
    'a²²^2',
    'a²;',
    '|x| |y|',
    '|x| && y',
    '|x|//y',
    '/tmp/‖x‖',
    'fn(1 mm)',
    'file-1 mm.png',
    'M⁻¹ + not a formula',
    '|foo.bar|',
    '12 am',
    '`|x|`',
    '|<img src=x>|',
    '\\href{javascript:1}{|x|}',
    '|x\\text{w}|',
    '|a\nb|',
    '|' + 'x'.repeat(181) + '|',
    '|' + '('.repeat(15) + 'x' + ')'.repeat(15) + '|',
  ])
    assert.equal(inlineMath(input), undefined, input)
})

test('TeX delimiters are bounded, preserve escaped labels, and do not eat the next phrase', () => {
  const inline = '误差 \\(|x-y|\\) 和阈值'
  const hit = delimitedMath(inline, 3, inline.length)
  assert.equal(hit.content, '|x-y|')
  assert.equal(hit.display, false)
  assert.equal(inline.slice(hit.next), ' 和阈值')
  const block = '\\[\n\\frac{a}{b}\n\\]'
  assert.equal(delimitedMath(block, 0, block.length).display, true)
  for (const input of [
    '\\[链接\\]',
    '\\[a+b\\](url)',
    '\\(示例\\)',
    '\\(a=b',
    '\\(x^2\n\\)',
    '\\(`x^2`\\)',
    '\\[\\[a+b\\]',
  ])
    assert.equal(delimitedMath(input, 0, input.length), undefined, input)
})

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
