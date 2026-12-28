import type MarkdownIt from 'markdown-it'

export const imageExtension = /\.(?:apng|avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i
const noteExtension = /\.(?:md|markdown|mdown|mkd|html?)$/i
const remote = /^(?:[a-z][a-z\d+.-]+:|\/\/)/i

// URL resolution silently clamps parent segments at the origin. Count them
// first, or ../README.md in a root note would open the *local* README.md.
// This is shared by desktop, iOS, linked images, demos and share snapshots.
export function withinLibrary(note: string, link: string) {
  const path = link.replace(/[\t\r\n]/g, '').trim().split(/[?#]/, 1)[0]
    .replace(/\\|%5c|%2f/gi, '/')
    .replace(/^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/]*/i, '')
  let depth = path.startsWith('/') ? 0 : note.split('/').length - 1
  for (const part of path.split('/')) {
    const name = part.replace(/%2e/gi, '.')
    if (!name || name === '.') continue
    if (name === '..') {
      if (depth === 0) return false
      depth--
    } else depth++
  }
  return true
}

// Only read this one scalar. Do not interpret aliases, tags or complex YAML.
// Typora treats /x as relative to the configured local root, and leaves ./x alone.
export function typoraRoot(front = '') {
  const raw = /^typora-root-url[ \t]*:[ \t]*(.+)$/im.exec(front)?.[1]?.trim()
  if (!raw) return ''
  const quoted = /^(['"])(.*?)\1(?:\s+#.*)?$/.exec(raw)
  let base = (quoted?.[2] ?? raw.replace(/\s+#.*$/, '')).trim().replaceAll('\\', '/')
  if (/^file:\/\/\/[^/]/i.test(base)) base = base.slice(7)
  if (/^\/[a-z]:\//i.test(base)) base = base.slice(1)
  if (/^[a-z]:\//i.test(base)) return base
  return /^(?:[a-z][a-z\d+.-]*:|\/\/|[!&*|>])/i.test(base) ? '' : base
}

// A literal # can be part of a local filename. Keep real SVG fragments,
// version queries and already encoded characters intact.
export function localImageSource(src: string, root = '') {
  if (remote.test(src)) return src
  let path = src.replace(/\\|%5c/gi, '/')
  if (root && /^\/(?!\/)/.test(path))
    path =
      root.replaceAll('\\', '/').replace(/\/+$/, '').replaceAll('#', '%23').replaceAll('?', '%3F') +
      path
  const first = path.indexOf('#')
  if (first < 0) return path
  const name = path.split('?', 1)[0]
  const end = imageExtension.test(name) ? name.length : name.lastIndexOf('#')
  if (end <= first || !imageExtension.test(name.slice(0, end))) return path
  return path.slice(0, end).replaceAll('#', '%23') + path.slice(end)
}

// Extend a single inline destination only. Stop at its closing parenthesis
// or title and leave markdown-it responsible for parsing the rest of the link.
function spacedPath(input: string, start: number, max: number) {
  const line = input.slice(start, Math.min(max, start + 2048))
  if (remote.test(line) && !/^file:\/\/\/[^/]/i.test(line)) return ''
  let depth = 0
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '\\' && /[()]/.test(line[i + 1])) {
      i++
      continue
    }
    if (!depth && (c === ')' || ((c === '"' || c === "'") && line[i - 1] === ' '))) {
      const raw = line.slice(0, i).trimEnd()
      const name = raw.replace(/[?#][^\s]*$/, '')
      if (
        imageExtension.test(raw) ||
        noteExtension.test(raw) ||
        imageExtension.test(name) ||
        noteExtension.test(name)
      )
        return raw
      return ''
    }
    if (c === '(') depth++
    if (c === ')') depth--
    if (depth > 32) return ''
    if (/[\n\r<">]/.test(c)) return ''
  }
  return ''
}

export function installLocalLinks(md: InstanceType<typeof MarkdownIt>) {
  const validate = md.validateLink
  md.validateLink = (url) => /^file:\/\/\/[^/]/i.test(url) || validate(url)
  md.helpers = { ...md.helpers }
  const parse = md.helpers.parseLinkDestination
  md.helpers.parseLinkDestination = (input, start, max) => {
    const result = parse(input, start, max)
    const bracketed = input[start] === '<'
    if (!bracketed && input[start - 1] === '(' && (!result.ok || input[result.pos] === ' ')) {
      const path = spacedPath(input, start, max)
      if (path && path.includes(' ')) {
        result.ok = true
        result.pos = start + path.length
        result.str = md.utils.unescapeAll(path)
      }
    }
    if (result.ok) {
      const raw = bracketed
        ? input.slice(start + 1, result.pos - 1)
        : input.slice(start, result.pos)
      // Windows paths can use a literal separator before punctuation such as
      // "_". Preserve ordinary Markdown escapes in non-Windows destinations.
      if (/^(?:[a-z]:|\.{1,2}|\.?assets?)\\/i.test(raw)) result.str = raw.replace(/\\/g, '/')
    }
    return result
  }
}
