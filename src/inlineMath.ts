// A few common *plain text* notations from technical notes. Only a complete,
// unambiguous expression is eligible. Never pass arbitrary code on to TeX.
const up = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'
const down = '₀₁₂₃₄₅₆₇₈₉₊₋'
const unit =
  /^(?:nm|μm|µm|mm|cm|dm|km|m|ms|μs|ns|s|Hz|kHz|MHz|GHz|T|mT|eV|keV|MeV|V|mV|kV|mA|A|g|mg|kg|mL|L|Gy|mGy|Sv|mSv|Bq|MBq|HU|px)$/
const symbols = new Map(
  Object.entries({
    '×': '\\times',
    '·': '\\cdot',
    '⋅': '\\cdot',
    '÷': '\\div',
    '±': '\\pm',
    '−': '-',
    '≤': '\\le',
    '≥': '\\ge',
    '≈': '\\approx',
    '≠': '\\ne',
  }),
)
const bars = new Set(['|', '∣', '||', '‖', '∥'])
const identifier = /^[a-zA-Z][a-zA-Z0-9]*$/
const decimal = /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/

function variable(name: string) {
  return name.length === 1 ? name : '\\mathrm{' + name + '}'
}

// Some Markdown generators use TeX delimiters instead of dollars. Respect
// ordinary escaped punctuation, link labels, and unfinished examples.
export function delimitedMath(source: string, start: number, end: number) {
  const open = source.slice(start, start + 2)
  if (open !== '\\(' && open !== '\\[') return
  const display = open === '\\['
  const rest = source.slice(start + 2, Math.min(end, start + 8192))
  const close = rest.indexOf(display ? '\\]' : '\\)')
  if (close < 1 || rest[close - 1] === '\\' || (display && rest[close + 2] === '(')) return
  const body = rest.slice(0, close)
  if (!display && body.includes('\n')) return
  const content = body.trim()
  if (
    /[`$]|\\[[(]/.test(content) ||
    !/[=^|‖∣∥±×≤≥≈≠√]|\\[a-zA-Z]+|[a-zA-Z]\s*[-+]\s*[\da-zA-Z]/.test(content)
  )
    return
  return { content, display, next: start + close + 4 }
}

export function inlineMath(source: string): string | undefined {
  if (!source || source.length > 180 || /[\r\n\u2028\u2029]/.test(source)) return
  const ratio = /^([a-zA-Z]+)\/(格|像素|体素|层)$/.exec(source)
  if (ratio && unit.test(ratio[1])) return '\\mathrm{' + ratio[1] + '}/\\text{' + ratio[2] + '}'
  // Leave identifiers, bitwise expressions, paths, assignments and regular
  // function calls alone. A plain caret is also a programming operator.
  const roundedRatio =
    source.includes('=') && source.includes('/') && /\b(?:ceil|floor)\(/.test(source)
  if (!roundedRatio && !/[|∣‖∥×·⋅÷±−≤≥≈≠√⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉]|\^(?:\{|-)|\d\s+[a-zA-Zμµ]/.test(source))
    return

  const parts = source.match(
    /\d+(?:\.\d+)?|\.\d+|[A-Za-z][A-Za-z0-9]*|[μµ][ms]|\|\||[⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[₊₋]?[₀-₉]+|[^\s]/gu,
  )
  if (!parts || parts.length > 80) return
  let pos = 0
  const peek = () => parts[pos] || ''
  const take = () => parts[pos++] || ''
  const consume = (s: string) => peek() === s && !!take()
  const invalid = () => {
    throw new Error('literal')
  }
  const expect = (s: string) => consume(s) || invalid()
  function script() {
    const braced = consume('{')
    const sign = consume('-') || consume('−') ? '-' : ''
    const value = take()
    if (!identifier.test(value) && !/^\d+$/.test(value)) invalid()
    if (braced) expect('}')
    return sign + (identifier.test(value) ? variable(value) : value)
  }
  function atom(depth: number): string {
    if (depth > 10) invalid()
    const item = take()
    let value: string
    if (bars.has(item)) {
      const body = sum(depth + 1)
      expect(item)
      const fence = item === '|' || item === '∣' ? 'vert' : 'Vert'
      value = '\\left\\l' + fence + ' ' + body + ' \\right\\r' + fence
    } else if (item === '(') {
      value = '\\left(' + sum(depth + 1) + '\\right)'
      expect(')')
    } else if (item === '√') {
      value = '\\sqrt{' + atom(depth + 1) + '}'
    } else if (decimal.test(item)) {
      value = item
      if (unit.test(peek())) {
        const name = take().replace(/^[µμ]/, '\\mu ')
        value += '\\,\\mathrm{' + name + '}'
      }
    } else if (identifier.test(item) && consume('(')) {
      const body = sum(depth + 1)
      if (item === 'min' || item === 'max') {
        expect(',')
        value = '\\' + item + '\\left(' + body + ', ' + sum(depth + 1) + '\\right)'
      } else if (item === 'ceil' || item === 'floor') {
        value = '\\left\\l' + item + ' ' + body + ' \\right\\r' + item
      } else if (item === 'sqrt') {
        value = '\\sqrt{' + body + '}'
      } else if (/^(?:sin|cos|tan|log|ln|exp)$/.test(item)) {
        value = '\\' + item + '(' + body + ')'
      } else if (item.length === 1) {
        value = item + '(' + body + ')'
      } else return invalid()
      expect(')')
    } else if (identifier.test(item)) {
      value = variable(item)
    } else if ((item === 'Δ' || item === '∆') && identifier.test(peek())) {
      value = '\\Delta ' + variable(take())
    } else if (/^[α-ωΑ-Ω]$/.test(item)) {
      value = item
    } else return invalid()

    const seen = new Set<string>()
    while (peek()) {
      const next = peek()
      const glyphs = up.includes(next[0]) ? up : down.includes(next[0]) ? down : ''
      const index = glyphs ? (glyphs === up ? '^' : '_') : next
      if (index !== '^' && index !== '_') break
      if (seen.has(index)) invalid()
      seen.add(index)
      take()
      const exponent = glyphs
        ? Array.from(next, (c) => '0123456789+-'[glyphs.indexOf(c)]).join('')
        : script()
      if (exponent === '-' || exponent === '+') invalid()
      value += index + '{' + exponent + '}'
    }
    return value
  }
  function product(depth: number) {
    const sign = consume('-') || consume('−') ? '-' : ''
    const first = atom(depth)
    let value = first
    while (/^[×⋅·÷*/]$/.test(peek())) {
      const op = take()
      const right = atom(depth)
      // A/B/C often lists three separate norms. Don't invent a nested
      // fraction or change the grouping of a longer product.
      if (
        op === '/' &&
        value === first &&
        !/^[×⋅·÷*/]$/.test(peek()) &&
        !first.startsWith('\\left\\lVert') &&
        (first.length <= 5 || depth > 0)
      ) {
        value = (depth === 0 ? '\\dfrac{' : '\\frac{') + first + '}{' + right + '}'
      } else {
        value += ' ' + (symbols.get(op) ?? (op === '*' ? '\\cdot' : op)) + ' ' + right
      }
    }
    return sign + value
  }
  function sum(depth: number) {
    let value = product(depth)
    while (/^[-+−±]$/.test(peek())) {
      const op = take()
      value += ' ' + (symbols.get(op) ?? op) + ' ' + product(depth)
    }
    return value
  }
  try {
    let tex = sum(0)
    if (/^[=≤≥≈≠]$/.test(peek())) {
      const op = take()
      tex += ' ' + (symbols.get(op) ?? op) + ' ' + sum(0)
    }
    if (pos === parts.length) return tex
  } catch {
    // Malformed or ambiguous snippets stay exactly as written.
  }
}
