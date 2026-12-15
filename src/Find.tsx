import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Search, ChevronUp, ChevronDown, X } from 'lucide-react'
import { native } from './model'

// Build the index only while Find is in use. Inline emphasis does not split a match.
function makeIndex(article: HTMLElement) {
  const nodes: Text[] = [],
    starts: number[] = [],
    parts: string[] = []
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  let node: Node | null
  let length = 0
  while ((node = walker.nextNode())) {
    const text = node as Text
    if (!text.length || text.parentElement?.closest('.katex-mathml,button,script,style')) continue
    nodes.push(text)
    starts.push(length)
    parts.push(text.data)
    length += text.length
  }
  const plain = parts.join('')
  const point = (index: number) => {
    let lo = 0,
      hi = starts.length
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (starts[mid] <= index) lo = mid
      else hi = mid
    }
    return { node: nodes[lo], offset: index - starts[lo] }
  }
  return (needle: string) => {
    const result: { start: number; end: number }[] = []
    if (needle) {
      const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
      let match: RegExpExecArray | null
      while ((match = re.exec(plain)))
        result.push({ start: match.index, end: match.index + match[0].length - 1 })
    }
    return {
      count: result.length,
      range: (i: number) => {
        const { start, end } = result[i]
        const a = point(start),
          b = point(end)
        const r = new Range()
        r.setStart(a.node, a.offset)
        r.setEnd(b.node, b.offset + 1)
        return r
      },
    }
  }
}

function clearHighlights() {
  CSS.highlights?.delete('paper-hit')
  CSS.highlights?.delete('paper-current')
}
export function FindPanel({ html, close }: { html: boolean; close: () => void }) {
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [here, setHere] = useState(0)
  const [status, setStatus] = useState('')
  const index = useRef<ReturnType<typeof makeIndex> | null>(null)
  const results = useRef<ReturnType<ReturnType<typeof makeIndex>> | null>(null)
  const [revision, refresh] = useState(0)
  const [typing, setTyping] = useState(false)
  useLayoutEffect(() => {
    const selected = window.getSelection()?.toString().trim()
    if (selected && selected.length < 100 && !selected.includes('\n')) setText(selected)
    field.current?.focus()
  }, [])
  useEffect(() => {
    const update = () => {
      index.current = null
      refresh((v) => v + 1)
    }
    document.addEventListener('paper-ready', update)
    return () => {
      document.removeEventListener('paper-ready', update)
      clearHighlights()
      if (html) native('find', { text: '' }).catch(() => {})
    }
  }, [html])
  function show(i: number) {
    const hits = results.current
    if (!hits?.count) return
    const position = (i + hits.count) % hits.count
    const match = hits.range(position)
    let parent = match.startContainer.parentElement
    while (parent && parent.tagName !== 'ARTICLE') {
      if (parent.tagName === 'DETAILS') (parent as HTMLDetailsElement).open = true
      parent = parent.parentElement
    }
    if (CSS.highlights && typeof Highlight !== 'undefined') {
      const current = new Highlight(match)
      current.priority = 1
      CSS.highlights.set('paper-current', current)
    } else {
      const s = window.getSelection()
      s?.removeAllRanges()
      s?.addRange(match)
    }
    const scroller = document.querySelector('.scroller')
    if (scroller) {
      const rect = match.getBoundingClientRect()
      const area = scroller.getBoundingClientRect()
      if (rect.top < area.top + 64 || rect.bottom > area.bottom - 32)
        scroller.scrollTop += rect.top - area.top - area.height * 0.38
      const overflow = match.startContainer.parentElement?.closest('pre,table')
      if (overflow) {
        const bounds = overflow.getBoundingClientRect()
        if (rect.left < bounds.left || rect.right > bounds.right)
          overflow.scrollLeft += rect.left - bounds.left - 16
      }
    }
    setHere(position)
    setStatus(position + 1 + ' / ' + hits.count)
  }
  function findHTML(backwards = false) {
    void native<boolean>('find', { text, backwards })
      .then((found) => setStatus(!text || found ? '' : '未找到'))
      .catch(() => setStatus('未找到'))
  }
  useEffect(() => {
    if (typing) return
    const timer = setTimeout(() => {
      clearHighlights()
      if (html) {
        findHTML()
        return
      }
      const article = document.querySelector<HTMLElement>('article.article')
      if (!article) return
      const lookup = (index.current ??= makeIndex(article))
      const hits = (results.current = lookup(text))
      if (!hits.count) {
        setStatus(text ? '未找到' : '')
        return
      }
      if (CSS.highlights && typeof Highlight !== 'undefined' && hits.count <= 500) {
        const all = new Highlight(...Array.from({ length: hits.count }, (_, i) => hits.range(i)))
        CSS.highlights.set('paper-hit', all)
      }
      show(0)
    }, 65)
    return () => clearTimeout(timer)
  }, [text, revision, typing, html])
  function step(back = false) {
    if (html) findHTML(back)
    else show(here + (back ? -1 : 1))
  }
  return (
    <section className="popover find" data-popup>
      <Search />
      <input
        id="find"
        aria-label="在本页查找"
        value={text}
        autoComplete="off"
        placeholder="在本页查找"
        spellCheck={false}
        onCompositionStart={() => setTyping(true)}
        onCompositionEnd={() => setTyping(false)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            step(e.shiftKey)
          }
        }}
      />
      <small aria-live="polite">{status}</small>
      <div className="find-tools">
        <button aria-label="上一处" title="上一处 ⇧ ↩" onClick={() => step(true)}>
          <ChevronUp />
        </button>
        <button aria-label="下一处" title="下一处 ↩" onClick={() => step()}>
          <ChevronDown />
        </button>
        <button aria-label="关闭查找" title="关闭 Esc" onClick={close}>
          <X />
        </button>
      </div>
    </section>
  )
}
