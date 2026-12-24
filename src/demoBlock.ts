import type { Token } from 'markdown-it'

export type DemoBlock = {
  kind: 'demo'
  title: string
  source: string
  attachment?: string
  height?: number
}

// Parse just a standalone local iframe in a Markdown HTML block. The original
// tag, permissions, CSS, event handlers and any other attributes are discarded.
// No DOM parser, resource fetch, srcdoc or raw iframe is used in the reader.
export function parseLocalFrame(
  token: Token,
  unescape: (s: string) => string,
): DemoBlock | undefined {
  if (token.type !== 'html_block' || token.level !== 0) return
  const html = token.content.trim()
  if (html.length > 8192 || !/^<iframe\s/i.test(html)) return
  const attr = /\s+([a-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/iy
  let pos = '<iframe'.length
  const values = new Map<string, string>()
  while (pos < html.length) {
    attr.lastIndex = pos
    const hit = attr.exec(html)
    if (!hit) break
    const name = hit[1].toLowerCase()
    if (name === 'srcdoc' || values.has(name)) return
    const value = hit[2] ?? hit[3] ?? hit[4] ?? ''
    values.set(name, value.replace(/&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, unescape).trim())
    pos = attr.lastIndex
  }
  if (!/^\s*>\s*<\/iframe\s*>$/i.test(html.slice(pos))) return
  const src = values.get('src')?.replaceAll('\\', '/')
  if (!src || /^(?:[a-z][a-z\d+.-]*:|\/\/)|[\u0000-\u001f]/i.test(src)) return
  const file = src.split(/[?#]/, 1)[0].split('/').at(-1)!
  if (!/\.html?$/i.test(file)) return
  let title = values.get('title')
  if (!title) {
    try {
      title = decodeURIComponent(file)
    } catch {
      title = file
    }
  }
  const height = Number(values.get('height'))
  return {
    kind: 'demo',
    source: '',
    attachment: src,
    title,
    ...(height > 0 &&
      isFinite(height) && { height: Math.min(1600, Math.max(60, Math.round(height))) }),
  }
}

// Never infer executable content from rendered HTML, including raw elements that
// look like this reader's controls. markdown-it knows the quoting and fence rules.
export function parseDemoBlock(token: Token, lines: string[]): DemoBlock | undefined {
  if (token.type !== 'fence' || token.level !== 0 || !token.map) return
  const marker = /^zhiye-demo(?:[ \t]+(.+))?$/.exec(token.info.trim())
  if (!marker || !token.content.trim()) return
  // An unfinished fence is legal Markdown. Keep it as literal code while an
  // editor is still writing the file. Only an actual closing line opts in.
  const end = lines[token.map[1] - 1]?.trimEnd().replace(/^ {0,3}/, '') || ''
  if (end.length < token.markup.length || end !== token.markup[0].repeat(end.length)) return
  return { kind: 'demo', title: marker[1] || '交互演示', source: token.content }
}

export function sameDemos(a: readonly DemoBlock[], b: readonly DemoBlock[]) {
  return (
    a.length === b.length &&
    a.every(
      (d, i) =>
        d.source === b[i].source &&
        d.title === b[i].title &&
        d.attachment === b[i].attachment &&
        d.height === b[i].height,
    )
  )
}

// Compare destinations relative to the note. Encoded filenames and dot
// segments are common in Markdown. A different query or anchor is meaningful.
export function sameDemoTarget(base: string, frame: string, href: string) {
  if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return false
  try {
    const a = new URL(frame, base)
    const b = new URL(href, base)
    return (
      a.protocol === b.protocol &&
      a.host === b.host &&
      a.search === b.search &&
      a.hash === b.hash &&
      decodeURIComponent(a.pathname).normalize('NFC') ===
        decodeURIComponent(b.pathname).normalize('NFC')
    )
  } catch {
    return false
  }
}
