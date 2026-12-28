import type { DemoBlock } from './demoBlock'
import type { DiagramBlock } from './diagramSyntax'
import { windows, postWindows } from './platform'
import { withinLibrary } from './localLinks'

export type ReadingStyle = {
  font: 'sans' | 'serif' | 'kai'
  size: number
  height: number
  spacing: number
  measure: 'narrow' | 'normal' | 'wide'
  theme: 'light' | 'cream' | 'dark' | 'system'
}

export const initialStyle: ReadingStyle = {
  font: 'sans',
  size: 0,
  height: 1.67,
  spacing: 0.035,
  measure: 'normal',
  theme: 'light',
}
export const defaults = ['asset', 'assets', '*.assets', '*.asset', 'node_modules']
export interface Layout {
  sidebarWidth: number
  outlineWidth: number
  fixedTitle: boolean
  dockOutline: boolean
  outlineFolded: boolean
}
export const initialLayout: Layout = {
  sidebarWidth: 0,
  outlineWidth: 0,
  fixedTitle: true,
  dockOutline: false,
  outlineFolded: false,
}
export type WindowChrome = { leading: number; height: number }
export interface Library {
  id: string
  name: string
  root: string
  reviewKey?: string
  demo: boolean
  fullScreen?: boolean
  files: string[]
  movedFrom?: string
  movedTo?: string
  unreadable?: string[]
  filters: string[]
  layout?: Partial<Layout>
  style: Partial<ReadingStyle>
  last: string
  reading?: string
  error: string
}
export interface Heading {
  level: number
  title: string
  id: string
}
export interface RenderResult {
  chunks: (string | DemoBlock | DiagramBlock)[]
  imageRoot?: string
  headings: Heading[]
}
export interface Page {
  path: string
  anchor?: string
  position?: number
  place?: { index: number; top: number; fingerprint: string }
}
export type Menu =
  'find' | 'style' | 'outline' | 'filters' | 'trust' | 'context' | 'clearRecent' | 'none'
export function isHTML(path: string) {
  return /\.html?$/i.test(path)
}
export const baseName = (path: string) => path.split('/').at(-1) || ''
export function resource(id: string, path: string) {
  const origin = windows ? `https://${id}.notes.zhiye.invalid` : `paperres://${id}`
  return origin + '/' + path.split('/').map(encodeURIComponent).join('/')
}
export function normalized(path: string) {
  return path.normalize('NFC').toLowerCase()
}
export function decode(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
export function localLink(id: string, path: string, link: string, root = '') {
  const current = new URL(resource(id, path))
  if (windows) link = link.replace(/\\|%5c/gi, '/').replace(/^([a-z]:\/)/i, '/$1')
  const outside = new Error('仅支持笔记文件夹内的路径')
  if (!withinLibrary(path, link)) throw outside
  const url = new URL(link, current)
  if (
    url.protocol !== current.protocol ||
    url.host !== current.host ||
    url.username ||
    url.password
  )
    throw outside
  const absolute = decode(url.pathname).normalize('NFC')
  if (absolute.split('/').includes('..')) throw outside
  const base = (windows ? '/' : '') + root.normalize('NFC').replace(/\/$/, '') + '/'
  const rooted = windows
    ? normalized(absolute).startsWith(normalized(base))
    : absolute.startsWith(base)
  if (windows && /^\/[a-z]:/i.test(absolute) && !rooted) throw outside
  const relative = rooted ? absolute.slice(base.length) : absolute.slice(1)
  return { path: relative, anchor: decode(url.hash.slice(1)) }
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers: {
        paper: {
          postMessage: (message: Record<string, unknown>) => Promise<unknown>
        }
      }
    }
    paperChrome?: WindowChrome
    paperSharing?: boolean
    paperInlineDemos?: boolean
    paperAnnotations?: boolean
    paperReviews?: boolean
    paperEvent?: (action: string, value?: string) => void
  }
}
export async function native<T = boolean>(
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  if (windows) return (await postWindows(action, params)) as T
  const bridge = window.webkit?.messageHandlers?.paper
  if (!bridge) throw new Error('请通过“纸页.app”打开阅读器。')
  return (await bridge.postMessage({ action, ...params })) as T
}

export function ancestors(path: string) {
  const out: string[] = []
  let start = path.indexOf('/')
  while (start >= 0) {
    out.push(path.slice(0, start))
    start = path.indexOf('/', start + 1)
  }
  return out
}
export interface FileEntry {
  path: string
  name: string
  key: string
  depth: number
  children?: FileEntry[]
}
const natural = new Intl.Collator('zh-Hans-CN', {
  numeric: true,
  sensitivity: 'base',
})
const samples = [
  '读书笔记',
  '阅读的节奏.md',
  '如何做摘录.md',
  '重读与回忆.md',
  '技术手记',
  'Markdown 语法.md',
  '网页收藏.html',
  '旅行日记',
  '随笔',
]
export function indexNotes(lib: Pick<Library, 'files' | 'demo'>) {
  const folders = new Map<string, FileEntry>()
  const roots: FileEntry[] = []
  const searchable: FileEntry[] = []
  // An explicit local link may use different casing. Resolve it only if
  // unambiguous. History, annotations and refresh always use the exact path.
  const aliases = new Map<string, string | null>()
  const byPath = new Map<string, FileEntry>()
  for (const path of lib.files) {
    const parts = path.split('/')
    let siblings = roots,
      parent = ''
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i]
      const dir = parent ? parent + '/' + name : name
      let node = folders.get(dir)
      if (!node) {
        node = {
          path: dir,
          name,
          key: normalized(dir),
          depth: i,
          children: [],
        }
        folders.set(dir, node)
        siblings.push(node)
      }
      siblings = node.children!
      parent = dir
    }
    const key = normalized(path)
    const leaf = { path, key, depth: parts.length - 1, name: parts.at(-1)! }
    siblings.push(leaf)
    aliases.set(key, aliases.has(key) && aliases.get(key) !== path ? null : path)
    byPath.set(path, leaf)
  }
  function order(a: FileEntry, b: FileEntry) {
    if (!!a.children !== !!b.children) return a.children ? -1 : 1
    if (lib.demo) {
      const left = samples.indexOf(a.name),
        right = samples.indexOf(b.name)
      if (left !== right) return (left < 0 ? 999 : left) - (right < 0 ? 999 : right)
    }
    return natural.compare(a.name, b.name)
  }
  function sort(rows: FileEntry[]) {
    rows.sort(order)
    for (const item of rows) {
      if (item.children) sort(item.children)
      else searchable.push(item)
    }
  }
  sort(roots)
  function resolveLink(path: string) {
    return byPath.get(path)?.path ?? aliases.get(normalized(path))
  }
  return { roots, searchable, resolveLink, folders, byPath }
}
export type Index = ReturnType<typeof indexNotes>
