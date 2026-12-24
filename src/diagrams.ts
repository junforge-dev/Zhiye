import { diagramSource, type DiagramBlock } from './diagramSyntax'
import { DiagramEngine } from './diagramEngine'
import './diagrams.css'

const horizontal = /^([ \t]*(?:graph|flowchart)[ \t]+)(LR|RL)\b/im
const blocks = new WeakMap<Element, DiagramBlock>()

function button(label: string, title = label) {
  const control = document.createElement('button')
  control.type = 'button'
  control.textContent = label
  control.title = title
  return control
}

export function createDiagram(block: DiagramBlock) {
  const host = document.createElement('div')
  host.className = 'codeframe diagram'
  blocks.set(host, block)
  const bar = document.createElement('div')
  bar.className = 'codebar'
  const title = document.createElement('span')
  title.textContent = block.title
  bar.append(title)
  const view = document.createElement('div')
  view.className = 'diagram-view'
  view.textContent = '正在绘制…'
  view.setAttribute('role', 'status')
  const stage = document.createElement('div')
  stage.className = 'diagram-stage'
  stage.append(view)
  host.append(bar, stage)
  return host
}

type Remember = () => () => void
function bind(host: HTMLElement, draw: () => void, remember: Remember) {
  const block = blocks.get(host)!
  const view = host.querySelector<HTMLElement>('.diagram-view')!
  const bar = host.querySelector<HTMLElement>('.codebar')!
  const fit = button('自适应', '适应阅读区宽度')
  fit.className = 'diagram-fit'
  const zoom = button('放大', '放大图表')
  const flip = button(host.dataset.vertical ? '横排' : '竖排', '切换流程图方向')
  const canFlip = block.format === 'mermaid' && horizontal.test(block.source)
  fit.hidden = zoom.hidden = flip.hidden = true
  const stage = view.parentElement!
  const back = button('', '向左滚动图表')
  const next = button('', '向右滚动图表')
  for (const control of [back, next]) {
    control.className = 'diagram-step'
    control.hidden = true
    control.setAttribute('aria-label', control.title)
    control.onclick = () =>
      view.scrollBy({
        left: view.clientWidth * (control === back ? -0.76 : 0.76),
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      })
  }
  stage.append(back, next)
  function updateControls() {
    const max = view.scrollWidth - view.clientWidth
    back.hidden = view.scrollLeft <= 1 || max <= 1
    next.hidden = view.scrollLeft >= max - 1
    if (max > 1) view.tabIndex = 0
    else view.removeAttribute('tabindex')
  }
  view.addEventListener('scroll', updateControls, { passive: true })
  // CSS tracks the actual reading width, including sidebar drag and
  // window transitions. Changing scale never queues another Mermaid render.
  const sizes = new ResizeObserver(updateControls)
  sizes.observe(view)
  function displayMode() {
    const natural = host.hasAttribute('data-natural')
    fit.setAttribute('aria-pressed', String(!natural))
    fit.title = natural ? '适应阅读区宽度' : '按原始大小查看'
    view.setAttribute('aria-label', block.title + (natural ? '，宽图可横向滚动' : '，自适应宽度'))
    if (!natural) view.scrollLeft = 0
    updateControls()
  }
  fit.onclick = () => {
    const restore = remember()
    host.toggleAttribute('data-natural')
    displayMode()
    restore()
  }
  zoom.onclick = () => view.querySelector('img')?.click()
  flip.onclick = () => {
    if (host.dataset.vertical) delete host.dataset.vertical
    else host.dataset.vertical = 'true'
    flip.textContent = host.dataset.vertical ? '横排' : '竖排'
    draw()
  }
  bar.append(flip, fit, zoom)
  return {
    remove: () => {
      sizes.disconnect()
      view.removeEventListener('scroll', updateControls)
      for (const button of [flip, fit, zoom, back, next]) button.remove()
    },
    async render(engine: DiagramEngine, dark: boolean, current: () => boolean) {
      const vertical = !!host.dataset.vertical
      try {
        const source = diagramSource(block.format, block.source)
        const upright = () =>
          source.replace(
            horizontal,
            (_, start, dir) => start + (dir.toUpperCase() === 'LR' ? 'TD' : 'BT'),
          )
        let picture = await engine.draw(vertical ? upright() : source, dark)
        if (!current() || vertical !== !!host.dataset.vertical) return

        // Decide once, before the first paint. A horizontal flow squeezed
        // below 2/3 scale makes 16px labels smaller than 11px. Prefer the
        // vertical layout only if it helps and fits in a reasonable height.
        // Never override a reader's choice on resize or theme change.
        let autoVertical = false
        const width = stage.clientWidth
        if (
          canFlip &&
          !vertical &&
          !view.querySelector('img') &&
          width > 0 &&
          picture.width > width * 1.5 &&
          picture.width > picture.height * 1.6
        ) {
          const alternative = await engine.draw(upright(), dark).catch(() => null)
          if (!current()) return
          if (
            alternative &&
            alternative.width <= width * 1.2 &&
            alternative.height <= Math.max(960, window.innerHeight * 1.5)
          ) {
            picture = alternative
            autoVertical = true
          }
        }
        const img = new Image()
        img.width = Math.ceil(picture.width)
        img.height = Math.ceil(picture.height)
        img.alt = block.title + ' · 点按放大'
        img.src = picture.url
        await img.decode()
        if (!current() || vertical !== !!host.dataset.vertical) return
        const restore = remember()
        const scroll = view.scrollLeft
        if (autoVertical) {
          host.dataset.vertical = 'true'
          flip.textContent = '横排'
        }
        view.replaceChildren(img)
        view.scrollLeft = scroll
        view.removeAttribute('role')
        host.classList.remove('diagram-error')
        flip.hidden = !canFlip
        fit.hidden = zoom.hidden = false
        displayMode()
        restore()
      } catch (error) {
        if (!current() || vertical !== !!host.dataset.vertical) return
        const restore = remember()
        host.classList.add('diagram-error')
        flip.hidden = fit.hidden = zoom.hidden = true
        view.removeAttribute('aria-label')
        view.setAttribute('role', 'status')
        const reason =
          error instanceof Error && !(error instanceof DOMException)
            ? error.message
            : '无法显示图表'
        view.textContent = reason + '。请检查原笔记中的图表语法。'
        updateControls()
        restore()
      }
    },
  }
}

// Keep live UI state out of the parse cache. Only nodes created by the parser
// have a WeakMap entry. Classes written inside a note do not opt in.
export function watchDiagrams(article: HTMLElement, dark: boolean, remember: Remember) {
  let dispose = () => {}
  function start() {
    dispose()
    const hosts = Array.from(article.querySelectorAll<HTMLElement>('.diagram')).filter((h) =>
      blocks.has(h),
    )
    if (!hosts.length) {
      dispose = () => {}
      return
    }
    const engine = new DiagramEngine()
    const queue = new Set<HTMLElement>()
    const jobs = new Map<HTMLElement, ReturnType<typeof bind>>()
    let active = true,
      busy = false
    async function update(host: HTMLElement) {
      if (!active) return
      queue.add(host)
      if (busy) return
      busy = true
      while (active && queue.size) {
        const next = queue.values().next().value!
        queue.delete(next)
        if (next.isConnected)
          await jobs.get(next)!.render(engine, dark, () => active && next.isConnected)
      }
      busy = false
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            observer.unobserve(e.target)
            void update(e.target as HTMLElement)
          }
      },
      { root: article.closest('.scroller'), rootMargin: '400px 0px' },
    )
    for (const host of hosts) {
      jobs.set(
        host,
        bind(host, () => void update(host), remember),
      )
      observer.observe(host)
    }
    dispose = () => {
      active = false
      observer.disconnect()
      engine.dispose()
      for (const job of jobs.values()) job.remove()
    }
  }
  article.addEventListener('paper-ready', start)
  if (article.dataset.ready) start()
  return () => {
    article.removeEventListener('paper-ready', start)
    dispose()
  }
}
