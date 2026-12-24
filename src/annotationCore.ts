export type InkStyle = 'highlight' | 'underline' | 'wave' | 'comment'
export interface Excerpt {
  quote: string
  prefix: string
  suffix: string
  section: string
}
export interface Annotation extends Excerpt {
  id: string
  style: InkStyle
  note: string
  original: string
  revision: string
  manual: boolean
  location?: string
}

// Database key only. No identifier is read from or embedded in the note.
export function createMarkKey() {
  return (
    'zy-' +
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join('')
  )
}

export function excerpt(text: string, start: number, end: number, section: string): Excerpt {
  const head = text.slice(Math.max(0, start - 64), start).replace(/^[\uDC00-\uDFFF]/, '')
  const tail = text.slice(end, end + 64).replace(/[\uD800-\uDBFF]$/, '')
  return {
    quote: text.slice(start, end),
    prefix: head,
    suffix: tail,
    section: section.slice(0, 180).replace(/[\uD800-\uDBFF]$/, ''),
  }
}

function common(a: string, b: string, end = false) {
  let i = 0
  const max = Math.min(40, a.length, b.length)
  while (i < max && (end ? a[a.length - 1 - i] === b[b.length - 1 - i] : a[i] === b[i])) i++
  return i
}

// Preserve the on-device fingerprints of earlier text ranges. Hash the
// rendered reading order with a trailing separator, independent of markup.
export function passageKey(text: string) {
  let a = 0x811c9dc5,
    b = 5381
  for (let i = 0; i <= text.length; i++) {
    const c = i === text.length ? 0 : text.charCodeAt(i)
    a = Math.imul(a ^ c, 16777619)
    b = Math.imul(b, 33) ^ c
  }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36)
}

// Count duplicates using the same rule when saving and restoring. A single
// wrap can replace a space. Preserve offsets, word and table boundaries.
function searchPair(text: string, quote: string, reflow?: () => string) {
  if (!/[\n ]/.test(quote)) return [text, quote]
  return [reflow?.() ?? text.replace(/\n/g, ' '), quote.replace(/\n/g, ' ')]
}

export function rangeLocation(
  text: string,
  key: string,
  quote: string,
  start: number,
  reflow?: () => string,
) {
  const [body, needle] = searchPair(text, quote, reflow)
  const repeated = body.indexOf(needle) !== start || body.indexOf(needle, start + 1) >= 0
  return 'r/' + key + '/' + start + (repeated ? '/d' : '')
}

// Never take the first or nearest occurrence by default. If a duplicate
// disappeared, only trust an intact original excerpt. If there are still
// several copies, an edit on one side can leave the other side distinctive.
function contextualStart(text: string, item: Excerpt, duplicate: boolean) {
  const { prefix, quote, suffix } = item
  if (prefix.length + suffix.length < 5) return
  function unique(left: string, right: string) {
    const context = left + quote + right
    const at = text.indexOf(context)
    if (at >= 0 && text.indexOf(context, at + 1) < 0) return at + left.length
  }
  const intact = unique(prefix, suffix)
  if (intact !== undefined || !duplicate) return intact
  const matches = new Set<number>()
  for (const [left, right] of [
    [16, 16],
    [24, 1],
    [1, 24],
  ]) {
    if (prefix.length < left || suffix.length < right) continue
    const start = unique(prefix.slice(-left), suffix.slice(0, right))
    if (start !== undefined) matches.add(start)
  }
  if (matches.size === 1) return matches.values().next().value
}

// Resolve every mark against the visible text of its own note. A legacy
// record without a position can still match by quote. Ignore all HTML IDs.
export function rangeMatch(text: string, key: string, item: Annotation, reflow?: () => string) {
  const quote = item.quote
  if (!quote?.trim()) return
  const [kind, digest, offset, repeated] = (item.location || '').split('/')
  if (kind === 'r' && digest === key) {
    const start = Number(offset)
    if (Number.isSafeInteger(start) && start >= 0 && text.startsWith(quote, start))
      return { start, end: start + quote.length }
    return
  }
  const [body, needle] = searchPair(text, quote, reflow)
  let start = body.indexOf(needle)
  if (start < 0) return
  const duplicate = body.indexOf(needle, start + 1) >= 0
  if (duplicate || repeated === 'd') {
    const distinct = contextualStart(text, item, duplicate)
    if (distinct === undefined) return
    start = distinct
  }
  const end = start + quote.length
  const before = text.slice(Math.max(0, start - 64), start)
  const after = text.slice(end, end + 64)
  if (!sameEdges(item, before, after)) return
  if (quote.length < 6 && common(before, item.prefix, true) + common(after, item.suffix) < 5) return
  return { start, end }
}

// Reject partial matches inside changed numbers, units and identifiers.
function sameEdges(snapshot: Excerpt, prefix: string, suffix: string) {
  const quote = snapshot.quote.trim()
  const technical = /[\p{sc=Latin}\p{sc=Greek}\p{N}µ°℃℉%‰％]/u
  const startsNumber = /^[+±−﹣－＋\-]?\p{N}/u.test(quote)
  const endsNumber = /\p{N}$/u.test(quote)
  function left(raw: string) {
    const before = raw.trimEnd()
    if (startsNumber) {
      // Preserve an unselected sign, decimal or exponent too.
      return (
        before.match(/(?:[\p{N}]+[.,，．eE]?|[+±−﹣－＋–—\-<>≤≥≈~～.．])$/u)?.[0] ??
        raw.match(/[\p{sc=Latin}\p{sc=Greek}µ_]+$/u)?.[0]
      )
    }
    return raw.match(/[\p{sc=Latin}\p{sc=Greek}\p{N}µ_]+$/u)?.[0]
  }
  function right(raw: string) {
    // Compare the whole adjacent unit or fraction. Both mg/L and mg/mL
    // start with "mg", and a final period can just be punctuation.
    const end = endsNumber ? raw.trimStart() : raw
    const token =
      end.match(/^(?:[.,，．](?=\p{N}))?[\p{sc=Latin}\p{sc=Greek}\p{N}µ_%‰％°℃℉⁻⁺]+/u)?.[0] ??
      (endsNumber &&
        end.match(
          /^(?:[毫微纳皮厘分千兆吉]?(?:秒|赫兹|赫|米|伏|安|克|升|瓦)|小时|分钟|摄氏度|度|倍|像素|帧)/,
        )?.[0]) ??
      ''
    const unit = token || ''
    const tail = end.slice(unit.length).trimStart()
    const modifier =
      tail.match(
        /^(?:[·/⁄^×*]\s*|[+−\-](?=\p{N})|(?=[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺%％‰]))[\p{sc=Latin}\p{sc=Greek}\p{N}µ°℃℉%‰％⁻⁺+−\-]*/u,
      )?.[0] ?? ''
    return unit + modifier.replace(/\s/g, '')
  }
  return (
    (!(startsNumber || technical.test(quote[0])) || left(prefix) === left(snapshot.prefix)) &&
    (!technical.test(quote.at(-1)!) || right(suffix) === right(snapshot.suffix))
  )
}
