import { useEffect, useRef } from 'react'
import { Activity } from 'lucide-react'
import katex from 'katex'
import { DiagramEngine } from './diagramEngine'
import { createDiagram } from './diagrams'

// This receives only the sanitized preview. Transform the placeholders off-screen
// so a slow worker or malformed equation never flashes source in the dialog.
export function SharePreview({ preview, title }: { preview: string; title: string }) {
  const host = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = host.current!
    const template = document.createElement('template')
    template.innerHTML = preview
    const content = template.content
    for (const el of content.querySelectorAll<HTMLElement>('.zy-math, .zy-math-block')) {
      const displayMode = el.classList.contains('zy-math-block')
      const math = document.createElement(displayMode ? 'div' : 'span')
      if (displayMode) math.className = 'katex-block'
      try {
        katex.render(el.textContent || '', math, {
          displayMode,
          output: 'html',
          trust: false,
          throwOnError: true,
          maxExpand: 500,
          maxSize: 20,
        })
      } catch {
        math.textContent = '〔公式无法显示〕'
      }
      el.replaceWith(math)
    }
    for (const el of content.querySelectorAll<HTMLElement>('.zy-html, .zy-demo')) {
      const copy = card.current!.cloneNode(true) as HTMLElement
      copy.querySelector('.demo-name')!.textContent = el.classList.contains('zy-html')
        ? title || '交互网页'
        : el.dataset.title || '交互演示'
      el.replaceWith(copy)
    }
    const diagrams = Array.from(content.querySelectorAll('.zy-mermaid'), (el) => {
      const source = el.textContent || ''
      const chart = createDiagram({
        kind: 'diagram',
        format: 'mermaid',
        source,
        title: 'Mermaid',
      })
      el.replaceWith(chart)
      return {
        source,
        view: chart.querySelector<HTMLElement>('.diagram-view')!,
      }
    })
    root.replaceChildren(content)
    const engine = new DiagramEngine()
    const dark = !!root.closest('.dark')
    let active = true
    async function draw() {
      for (const { source, view } of diagrams) {
        if (!active) return
        try {
          const picture = await engine.draw(source, dark)
          if (!active) return
          const img = new Image()
          img.alt = 'Mermaid 图表'
          img.src = picture.url
          await img.decode()
          if (!active) return
          view.removeAttribute('role')
          view.replaceChildren(img)
        } catch {
          if (active) view.textContent = '图表无法显示，请检查原笔记。'
        }
      }
    }
    void draw()
    return () => {
      active = false
      engine.dispose()
      root.replaceChildren()
    }
  }, [preview, title])
  return (
    <>
      <div hidden>
        <div ref={card} className="pub-demo demo-cap">
          <Activity className="demo-icon" aria-hidden />
          <span className="demo-name" />
          <span className="demo-consent">发布后可在分享网页中运行</span>
        </div>
      </div>
      <div ref={host} className="article pub-preview" />
    </>
  )
}
