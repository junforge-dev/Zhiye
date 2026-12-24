import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFragment, inkPath } from '../src/inkGeometry.ts'
import {
  createMarkKey,
  excerpt,
  passageKey,
  rangeLocation,
  rangeMatch,
} from '../src/annotationCore.ts'

test('mixed CJK, code and math form one stroke per visual line', () => {
  const rows = []
  appendFragment(rows, { left: 12, right: 70, top: 8, bottom: 32 }, false)
  appendFragment(rows, { left: 77, right: 130, top: 10, bottom: 31 }, true)
  appendFragment(rows, { left: 135, right: 164, top: 6, bottom: 35 }, true)
  appendFragment(rows, { left: 12, right: 78, top: 43, bottom: 67 }, true)
  assert.deepEqual(rows, [
    { left: 12, right: 164, top: 6, bottom: 35 },
    { left: 12, right: 78, top: 43, bottom: 67 },
  ])
  const origin = { left: 10, top: 2 }
  assert.equal(inkPath(rows, origin, 'underline'), 'M2 33h152M2 65h66')
  for (const style of ['wave', 'highlight', 'comment', 'selection']) {
    assert.equal(inkPath(rows, origin, style).split('M').length - 1, 2)
  }
})

test('nearby table cells and wide unselected gaps remain separate', () => {
  const rows = []
  for (const [left, right, sameBlock] of [
    [1, 38, false],
    [40, 67, false],
    [101, 138, true],
  ]) {
    appendFragment(rows, { left, right, top: 1, bottom: 19 }, sameBlock)
  }
  assert.equal(rows.length, 3)
})

test('touching line boxes reserve a blank strip in selection, comment and highlight', () => {
  const rows = [
    { left: 10, right: 99, top: 0, bottom: 22 },
    { left: 10, right: 66, top: 20, bottom: 41 },
  ]
  for (const style of ['selection', 'highlight', 'comment']) {
    const path = inkPath(rows, { left: 10, top: 0 }, style)
    const [first, second] = [...path.matchAll(/M[\d.]+ (-?[\d.]+)h[\d.]+q([\d.]+)[^v]+v([\d.]+)/g)]
    const bottom = Number(first[1]) + Number(first[2]) * 2 + Number(first[3])
    assert.ok(Number(second[1]) - bottom >= 2.9)
  }
})

function mark(text, quote, start = text.indexOf(quote)) {
  assert.ok(start >= 0)
  return {
    ...excerpt(text, start, start + quote.length, '标题'),
    id: createMarkKey(),
    manual: true,
    location: rangeLocation(text, passageKey(text), quote, start),
  }
}
function match(text, item) {
  return rangeMatch(text, passageKey(text), item)
}
function at(text, quote, start = text.indexOf(quote)) {
  return { start, end: start + quote.length }
}

test('opaque database keys never depend on a note or its contents', () => {
  const ids = new Set(Array.from({ length: 250 }, createMarkKey))
  assert.equal(ids.size, 250)
  for (const id of ids) assert.match(id, /^zy-[a-f0-9]{32}$/)
})

test('a selection over several blocks, cells and emoji survives a relocated excerpt', () => {
  const quote = '1000 ms\n🔬列一\t列二\n解释与例子' + '测'.repeat(5200)
  const text = '标题\n' + quote + '\n结论'
  const item = mark(text, quote)
  assert.deepEqual(match(text, item), at(text, quote))
  assert.match(item.location, /^r\/[0-9a-z]+-[0-9a-z]+\/3$/)
  const moved = '另一章\n\n先补一段\n' + quote
  assert.deepEqual(match(moved, item), at(moved, quote))
  for (const changed of [
    quote.replace('列一', '另一列'),
    quote.replace('\t', ' '),
    '完全不同的正文',
  ])
    assert.equal(match(changed, item), undefined)
  assert.equal(match(text, { ...item, location: 'r/' + passageKey(text) + '/8' }), undefined)
  assert.equal(match(text, { ...item, quote: ' ' }), undefined)
})

test('excerpt boundaries never leave incomplete UTF-16 surrogates', () => {
  const prefix = '🔬' + 'a'.repeat(63),
    suffix = 'b'.repeat(63) + '🔬'
  const part = excerpt(
    prefix + '选中' + suffix,
    prefix.length,
    prefix.length + 2,
    '题'.repeat(179) + '🔬',
  )
  assert.equal(part.prefix, 'a'.repeat(63))
  assert.equal(part.suffix, 'b'.repeat(63))
  assert.equal(part.section, '题'.repeat(179))
  assert.equal(part.quote, '选中')
})

test('a repeated range does not follow a surviving copy after its own context disappears', () => {
  const quote = '一段原文\n下一段原文'
  const first = '第一组\n' + quote
  const text = first + '\n另一组\n' + quote
  const start = text.lastIndexOf(quote)
  const item = mark(text, quote, start)
  assert.match(item.location, /\/d$/)
  assert.deepEqual(match(text, item), at(text, quote, start))
  assert.equal(match(first, item), undefined)
  assert.deepEqual(match('新增前文\n' + text, item), at(text, quote, start + 5))
  const repeated = '重复'.repeat(500)
  const same = mark(repeated, '重复重复重复', 150)
  assert.equal(match(repeated, same).start, 150)
  assert.equal(match('新增标题' + repeated, same), undefined)
})

test('a deleted occurrence cannot attach to a differently wrapped copy', () => {
  const left = '录入的延时为 1000 ms，无法对齐。'
  const right = '采样时间为 1000\nms，结束。'
  const text = left + '\n' + right
  for (const [quote, remaining] of [
    ['1000 ms', right],
    ['1000\nms', left],
  ]) {
    const item = mark(text, quote)
    assert.deepEqual(match(text, item), at(text, quote))
    assert.equal(match(remaining, item), undefined)
    assert.match(item.location, /\/d$/)
  }
})

test('a local edit near repeated words can leave one distinctive context, never guess on disagreement', () => {
  const quote = '窗宽'
  const before = 'A'.repeat(44) + '，',
    after = '决定覆盖的范围。' + '这是原来句子中没有变动的后半段。'.repeat(3)
  const text = before + quote + after + '\n调整窗宽'
  const item = mark(text, quote)
  const edited = '修改前面的文字，' + quote + after + '\n调整窗宽'
  assert.deepEqual(match(edited, item), at(edited, quote))
  const ambiguous = before + quote + after[0] + '其他内容\n' + edited
  assert.equal(match(ambiguous, item), undefined)
  assert.equal(match('前面，窗宽，后面，窗宽', item), undefined)
})

test('old records without positions can only match by text, independent of old ID and title', () => {
  const original = '在第二种情况下，调整窗位，保持窗宽。'
  const quote = '调整窗位'
  const item = { ...mark(original, quote), manual: false, location: undefined, section: '原先章节' }
  const text = '新标题\n在第一种情况下，调整窗位，保持窗宽。\n' + original
  assert.equal(match(text, item)?.start, text.lastIndexOf(quote))
  assert.equal(match(text, { ...item, id: createMarkKey() })?.start, text.lastIndexOf(quote))
  assert.equal(match(original.repeat(2), item), undefined)
  assert.equal(match(original.replace(quote, '调低窗位'), item), undefined)
  assert.equal(match('调整窗位', { ...item, prefix: '', suffix: '' }), undefined)
  assert.equal(
    match('新的短语与解释', { ...item, quote: '新的短语与解释', prefix: '', suffix: '' })?.start,
    0,
  )
})

test('single line wraps can replace a space, but never join words, numbers, or cells', () => {
  const item = mark('一次采样 1000 ms', '1000 ms')
  const word = '前文\n1000\nms'
  assert.deepEqual(match(word, item), at(word, '1000\nms'))
  assert.deepEqual(
    rangeMatch(word, passageKey(word), item, () => word.replace(/\n/g, ' ')),
    at(word, '1000\nms'),
  )
  assert.equal(match('1000ms', item), undefined)
  assert.equal(match('1000\tms', item), undefined)
  assert.equal(match('10 00 ms', item), undefined)
  assert.equal(match('1001 ms', item), undefined)
  assert.equal(match('1000 MS', item), undefined)
})

test('a changed sign, exponent, fraction, unit, magnitude or identifier is not a match', () => {
  const around = (value) => '图示的延时为 ' + value + '，请解释波形变化。'
  const find = (before, after, quote = before) => match(around(after), mark(around(before), quote))
  for (const value of [
    '21000 ms',
    '-1000 ms',
    '− 1000ms',
    '+1000 ms',
    '＋1000 ms',
    '0.1000 ms',
    '2,1000 ms',
    '1000 ms²',
    '1000 ms/s',
    '1000 ms⁻¹',
    '1000 msec',
    '1000 ms%',
    '1000 ms2',
    '1000 MS',
    '1e1000 ms',
    '1000 ms·Hz',
    '1000 ms ²',
    '1000 ms ⁻¹',
    '1000 ms / s',
    '10 00 ms',
  ]) {
    assert.equal(find('1000 ms', value), undefined, value)
  }
  for (const value of ['10000 ms', '1000 s', '1000.5 ms', '1000 mS', '1000%', '1000 mm²']) {
    assert.equal(find('1000 ms', value, '1000'), undefined, value)
  }
  assert.equal(find('-1000 ms', '1000 ms', '1000 ms'), undefined)
  assert.equal(find('1000 ms', '1000 s', '1000'), undefined)
  assert.equal(find('1000.4 ms', '1000.5 ms', '1000'), undefined)
  assert.equal(find('1000毫秒', '1000秒', '1000'), undefined)
  assert.equal(find('1000 mg/L', '1000 mg/mL', '1000'), undefined)
  assert.equal(find('1000 mg/L', '1000 mg/mL', '1000 mg'), undefined)
  assert.equal(find('1000 Hz', '1000 Hz²', '1000'), undefined)
  assert.equal(find('-1000 ms', '2-1000 ms'), undefined)
  assert.equal(find('1000 ms', '20.1000 ms'), undefined)
  assert.ok(find('1000 mg/L', '1000 mg / L', '1000'))
  assert.equal(find('mHz', 'MHz'), undefined)
  assert.equal(find('SPECT', 'SPECTRA'), undefined)

  assert.ok(find('1000 ms', '1000 ms之间'))
  assert.ok(find('1000 ms', '1000 ms。'))
  assert.ok(find('1000 ms', '1000 ms.'))
  assert.ok(find('1000 ms', '1000\nms'))
})
