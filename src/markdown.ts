import { localImageSource } from './localLinks'
import { windows } from './platform'
import DOMPurify from 'dompurify'
import Renderer from './render.worker?worker&inline'
import { baseName, decode, localLink, normalized, resource, type RenderResult } from './model'

// Keep a single off-main-thread parser warm. Discard abandoned jobs immediately.
let parser: Worker | undefined
const cache = new Map<string, { text: string; result: RenderResult; cost: number }>()
let used = 0
export function invalidateNotes() {
  cache.clear()
  used = 0
}
export function parseNote(key: string, text: string, signal: AbortSignal): Promise<RenderResult> {
  const hit = cache.get(key)
  if (hit?.text === text) {
    cache.delete(key)
    cache.set(key, hit)
    return Promise.resolve(hit.result)
  }
  return new Promise((resolve, reject) => {
    const w = (parser ??= new Renderer())
    const stop = () => {
      w.terminate()
      if (parser === w) parser = undefined
      reject(new Error('已取消排版'))
    }
    signal.addEventListener('abort', stop, { once: true })
    w.onerror = (e) => {
      signal.removeEventListener('abort', stop)
      w.terminate()
      parser = undefined
      reject(new Error(e.message || '后台排版无法启动，请重新打开纸页'))
    }
    w.onmessage = (event: MessageEvent<RenderResult & { error?: string }>) => {
      signal.removeEventListener('abort', stop)
      w.onerror = w.onmessage = null
      if (event.data.error) return reject(new Error(event.data.error))
      const result = event.data
      const cost =
        text.length +
        result.chunks.reduce(
          (sum, s) => sum + (typeof s === 'string' ? s.length : s.source.length + s.title.length),
          0,
        )
      if (hit && cache.get(key) === hit) {
        cache.delete(key)
        used -= hit.cost
      }
      while (cache.size && (cache.size >= 10 || used + cost > 4_000_000)) {
        const [old, item] = cache.entries().next().value!
        used -= item.cost
        cache.delete(old)
      }
      if (cost <= 4_000_000) {
        cache.set(key, { text, result, cost })
        used += cost
      }
      resolve(result)
    }
    w.postMessage({
      text,
      demos: !windows && window.paperInlineDemos === true,
    })
  })
}

DOMPurify.addHook('uponSanitizeAttribute', (node, attr) => {
  if (
    (attr.attrName === 'src' || attr.attrName === 'href') &&
    /^file:\/\/\/[^/]/i.test(attr.attrValue)
  ) {
    // Only pass a pathname to the private, root-constrained scheme. Never navigate file: URLs.
    attr.attrValue = attr.attrValue.slice(7)
  }
  // A Windows drive letter is a path, not a URL scheme. Keep it relative
  // to the private resource origin for DOMPurify, then check the actual root.
  if (windows && /^(src|href)$/.test(attr.attrName) && /^[a-z]:(?:[\\/]|%5c)/i.test(attr.attrValue))
    attr.attrValue = '/' + attr.attrValue
  if (attr.attrName === 'class') {
    const appClass =
      /^(?:app|popover|toast|modal|find|scrim|loading|photo|sidebar|tree|tree-row|settings-menu|find-tools|brand|section-title|segments|history|context|style-panel|outline|divider|interactive|aa|library-menu|article|panel-head|stretch|scroller|blank|row|match|hide|trail|book|search)$/
    attr.attrValue = attr.attrValue
      .split(/\s+/)
      .filter((x) => !appClass.test(x) && !x.startsWith('demo-') && !x.startsWith('ink-'))
      .join(' ')
  }
  if (attr.attrName === 'style') {
    // Only local typographical styles. Preserve KaTeX layout and Typora image scaling.
    const clean: string[] = []
    for (const pair of attr.attrValue.split(';')) {
      const [name, val] = pair.split(':').map((x) => x.toLowerCase().trim())
      if (!val) continue
      if (
        /^(width|max-width|height|margin-right|margin-left|vertical-align|padding-left|top|bottom|left|border-bottom-width|border-top-width|font-size|min-width)$/.test(
          name,
        ) &&
        /^-?\d{0,5}(?:\.\d+)?(?:em|px|%|rem)?$/.test(val)
      )
        clean.push(name + ':' + val)
      if (name === 'text-align' && /^(left|right|center|justify)$/.test(val))
        clean.push(name + ':' + val)
      if (name === 'color' && /^(?:#[a-f0-9]{3,8}|[a-z]+|rgba?\([\d., %]+\))$/.test(val))
        clean.push(name + ':' + val)
      if (name === 'zoom' && node.nodeName === 'IMG' && /^\d+(\.\d+)?%?$/.test(val))
        clean.push(name + ':' + val)
    }
    attr.attrValue = clean.join(';')
    if (!attr.attrValue) attr.keepAttr = false
  }
})
// Keep the original image and its URL in the document so the watcher and
// manual refresh can retry a missing or temporarily unreadable attachment.
function unavailable(this: HTMLImageElement) {
  if (this.hasAttribute('data-failed') || this.hidden || this.naturalWidth) return
  const path = decode(new URL(this.src).pathname.slice(1))
  const label = document.createElement('span')
  label.dataset.imageError = ''
  label.textContent = '图片未加载 · ' + (this.alt || baseName(path))
  label.title = path + '\n请检查文件名和格式，并确认打开的文件夹同时包含笔记和图片。'
  this.dataset.failed = ''
  this.after(label)
  this.addEventListener(
    'load',
    () => {
      label.remove()
      delete this.dataset.failed
    },
    { once: true },
  )
}

let imageRevision = 0
export function refreshImages(article: HTMLElement, changed?: Set<string>) {
  const version = 'image-' + ++imageRevision
  for (const img of article.querySelectorAll<HTMLImageElement>('img[data-local]')) {
    if (changed && !changed.has(img.dataset.local!)) continue
    const url = new URL(img.src)
    url.searchParams.set('v', version)
    // A hidden, lazy image would never request a restored file.
    if (img.hasAttribute('data-failed')) img.loading = 'eager'
    img.src = url.href
  }
}

function safeFragment(html: string) {
  const section = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: [
      'style',
      'script',
      'iframe',
      'object',
      'embed',
      'frame',
      'form',
      'textarea',
      'option',
      'select',
      'audio',
      'video',
      'source',
      'base',
      'link',
      'meta',
      'foreignObject',
      'image',
      'use',
      'animate',
      'animateMotion',
      'set',
      'dialog',
      'template',
    ],
    FORBID_ATTR: [
      'srcset',
      'formaction',
      'autofocus',
      'contenteditable',
      'action',
      'target',
      'download',
      'ping',
      'form',
      'name',
      'background',
      'xlink:href',
      'popover',
      'is',
      'tabindex',
      'accesskey',
      'slot',
    ],
    ALLOW_DATA_ATTR: false,
  })
  if (!section) throw new Error('无法安全地显示这段内容')
  return section
}
export function cleanChunk(
  html: string,
  id: string,
  path: string,
  version: number,
  root: string,
  imageRoot?: string,
) {
  const section = safeFragment(html)
  for (const img of section.querySelectorAll('img')) {
    const src = img.getAttribute('src')
    img.loading = 'lazy'
    img.decoding = 'async'
    if (src && /^data:image\/(?:webp|gif|bmp|jpe?g|png|avif);base64,/i.test(src)) continue
    try {
      if (!src) throw new Error()
      const next = localLink(id, path, localImageSource(src, imageRoot), root)
      const url = new URL(resource(id, next.path))
      url.hash = next.anchor
      url.searchParams.set('v', String(version))
      img.dataset.local = normalized(next.path)
      img.addEventListener('error', unavailable)
      img.src = url.href
    } catch {
      img.removeAttribute('src')
      img.classList.add('unavailable')
      img.alt = img.alt ? img.alt + '（非本地图片）' : '非本地图片'
    }
  }
  for (const item of section.querySelectorAll('input')) {
    if (item.type !== 'checkbox') item.remove()
    else item.disabled = true
  }
  for (const btn of section.querySelectorAll('button')) btn.type = 'button'
  return section
}
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    // Occluded macOS windows can suspend animation frames indefinitely.
    const timeout = window.setTimeout(() => {
      cancelAnimationFrame(frame)
      resolve()
    }, 48)
    const frame = requestAnimationFrame(() => {
      clearTimeout(timeout)
      resolve()
    })
  })
}
