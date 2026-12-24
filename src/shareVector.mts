import { SaxesParser } from 'saxes'

// Rebuild a static drawing, never a general XML document. This runs before upload
// and again at the API boundary, including for publishers other than the Mac app.
const svg = 'http://www.w3.org/2000/svg'
const shapes = new Set('path rect circle ellipse line polyline polygon text use'.split(' '))
const tags = new Set([
  ...shapes,
  ...'svg g title desc tspan textPath defs marker symbol clipPath mask pattern linearGradient radialGradient stop'.split(
    ' ',
  ),
])
const styles = new Set(
  'fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity color font font-family font-size font-style font-weight text-anchor text-decoration dominant-baseline alignment-baseline baseline-shift letter-spacing word-spacing direction writing-mode white-space paint-order vector-effect shape-rendering text-rendering marker-start marker-mid marker-end clip-path clip-rule mask stop-color stop-opacity'.split(
    ' ',
  ),
)
const attrs = new Set([
  ...styles,
  ...'id width height viewBox preserveAspectRatio x y dx dy x1 y1 x2 y2 cx cy r rx ry d points transform pathLength textLength lengthAdjust rotate startOffset gradientUnits gradientTransform offset spreadMethod fx fy fr patternUnits patternContentUnits patternTransform markerWidth markerHeight markerUnits refX refY orient clipPathUnits maskUnits maskContentUnits role'.split(
    ' ',
  ),
])
const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const fragment = /^#[\w.-]+$/
function safeValue(s: string) {
  return (
    !/[\\@;{}<>]|\/\*|(?:file|data|https?|javascript|paperres):|\/\//i.test(s) &&
    (!/url\s*\(/i.test(s) || /^url\(\s*#[\w.-]+\s*\)$/i.test(s))
  )
}

export function shareVector(source: string) {
  const invalid = (): never => {
    throw new Error('无法读取静态 SVG 图片')
  }
  const parser = new SaxesParser()
  let depth = 0,
    skipped = 0,
    count = 0,
    visible = false
  const result: string[] = []
  parser.on('doctype', invalid)
  parser.on('opentag', ({ name, attributes: a }) => {
    if (++depth > 64 || ++count > 100000) invalid()
    if (depth === 1 && (name !== 'svg' || (a.xmlns && a.xmlns !== svg))) invalid()
    if (
      skipped ||
      !tags.has(name) ||
      a.display === 'none' ||
      a.visibility === 'hidden' ||
      a.opacity === '0' ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0*)?\s*(?:;|$))/i.test(
        a.style || '',
      )
    ) {
      skipped++
      return
    }
    if (shapes.has(name)) visible = true
    result.push('<' + name)
    if (depth === 1) result.push(' xmlns="' + svg + '"')
    for (let [key, value] of Object.entries(a)) {
      if (key === 'style') {
        value = value
          .split(';')
          .map((s) => s.trim())
          .filter((s) => {
            const colon = s.indexOf(':')
            return (
              colon > 0 &&
              styles.has(s.slice(0, colon).trim()) &&
              safeValue(s.slice(colon + 1).trim())
            )
          })
          .join(';')
        if (!value) continue
      } else if (key === 'href' || key === 'xlink:href') {
        if (!fragment.test(value) || (key === 'xlink:href' && 'href' in a)) continue
        key = 'href'
      } else if (!attrs.has(key) || !safeValue(value)) continue
      result.push(' ' + key + '="' + escape(value) + '"')
    }
    result.push('>')
  })
  function text(s: string) {
    if (depth && !skipped) result.push(escape(s))
  }
  parser.on('text', text)
  parser.on('cdata', text)
  parser.on('closetag', ({ name }) => {
    depth--
    if (skipped) skipped--
    else result.push('</' + name + '>')
  })
  parser.write(source).close()
  const drawing = result.join('')
  if (
    !visible ||
    /(?:file|paperres|paperdemo):\/\/|\/(?:Users|Volumes|home|private|tmp)\//i.test(drawing)
  )
    invalid()
  return drawing
}
