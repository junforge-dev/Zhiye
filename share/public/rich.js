'use strict'
;(() => {
  const article = document.querySelector('article.article')
  if (!article) return
  const root = document.documentElement
  const dark = () => root.dataset.mode === 'dark'
  function make(tag, cls, text) {
    const el = document.createElement(tag)
    el.className = cls
    if (text) el.textContent = text
    return el
  }
  for (const math of article.querySelectorAll('span.zy-math,div.zy-math-block')) {
    const source = math.dataset.input
    math.removeAttribute('data-input')
    try {
      if (source.length > 16384) throw Error('size')
      window.katex.render(source, math, {
        displayMode: math.tagName === 'DIV',
        throwOnError: true,
        trust: false,
        maxSize: 20,
        maxExpand: 500,
        strict: 'ignore',
      })
    } catch {
      math.textContent = '公式暂时无法显示'
      math.classList.add('unrendered')
    }
  }

  // The desktop chart controller handles auto orientation, zoom, fitting and rerendering.
  let detach
  const hasCharts = article.querySelector('pre.zy-mermaid')
  if (hasCharts && window.PaperCharts) {
    for (const pre of article.querySelectorAll('pre.zy-mermaid')) {
      const chart = PaperCharts.createDiagram({
        kind: 'diagram',
        format: 'mermaid',
        title: 'Mermaid',
        source: pre.dataset.input || '',
      })
      pre.replaceWith(chart)
      chart.addEventListener('click', (e) => {
        if (e.target.tagName !== 'IMG') return
        const viewer = document.querySelector('dialog.photo')
        viewer.querySelector('img').src = e.target.src
        viewer.querySelector('img').alt = e.target.alt
        viewer.showModal()
      })
    }
    article.dataset.ready = 'true'
  }
  function draw() {
    if (!hasCharts || !window.PaperCharts) return
    detach?.()
    detach = PaperCharts.watchDiagrams(article, dark(), () => () => {})
  }
  draw()
  const demos = []
  function sendTheme(win) {
    const style = getComputedStyle(article)
    const colors = {}
    for (const key of [
      'bg',
      'text',
      'heading',
      'line',
      'muted',
      'accent',
      'link',
      'panel',
      'mark',
      'border',
    ])
      colors['--' + key] = style.getPropertyValue('--' + key)
    colors['--aqua'] = dark() ? '#63d6c5' : '#007b72'
    win?.postMessage({ channel: 'paper-theme', theme: dark() ? 'dark' : 'light', colors }, '*')
  }
  for (const box of article.querySelectorAll('div.interactive[data-frame]')) {
    const standalone = box.dataset.kind === 'html'
    if (standalone && article.children.length === 2) article.closest('main').classList.add('standalone')
    const card = make('dialog', 'demo-window')
    card.open = true
    card.setAttribute('role', 'group')
    box.classList.add('demo-slot')
    const bar = make('div', 'demo-cap'),
      label = make('span', 'demo-name', standalone ? '交互网页' : box.dataset.title || '交互演示')
    const start = make('button', 'run'),
      reset = make('button', 'reset'),
      expand = make('button', 'expand')
    const actions = make('div', 'demo-actions'),
      consent = make('div', 'demo-consent')
    consent.innerHTML = '<span>' + PaperIcons.ShieldCheck + '仅运行你信任的代码</span>'
    const stage = make('div', 'demo-stage'),
      msg = make('div', 'hint')
    if (standalone) stage.dataset.standalone = ''
    msg.setAttribute('role', 'status')
    const icon = (button, svg, caption, text = '') => {
      button.innerHTML = PaperIcons[svg] + text
      button.title = caption
      button.setAttribute('aria-label', caption)
    }
    icon(reset, 'RotateCcw', '重新运行')
    icon(expand, 'Expand', '放大演示')
    actions.append(reset, expand, start)
    bar.innerHTML = PaperIcons.Activity
    bar.append(label, actions, consent)
    card.append(bar, stage, msg)
    box.append(card)
    let frame,
      timer,
      running = false
    function mount(on) {
      running = on
      clearTimeout(timer)
      msg.textContent = ''
      stage.replaceChildren()
      frame = null
      card.toggleAttribute('data-running', on)
      consent.hidden = on
      start.className = on ? 'run demo-stop' : 'run demo-play'
      if (on) icon(start, 'Square', '停止演示')
      else icon(start, 'Play', '运行演示', '运行')
      reset.hidden = !on
      expand.hidden = !(on || standalone)
      stage.hidden = !on && !standalone
      if (!on) setExpanded(false)
      if (stage.hidden) return
      frame = make('iframe', '')
      frame.title = label.textContent
      frame.setAttribute('sandbox', on ? 'allow-scripts' : '')
      frame.referrerPolicy = 'no-referrer'
      frame.src =
        'frames/' + box.dataset.frame + '?theme=' + (dark() ? 'dark' : 'light') + (on ? '' : '&preview=1')
      if (on)
        timer = setTimeout(() => {
          msg.textContent = '加载超时，请重置或检查链接是否已到期。'
        }, 20000)
      stage.append(frame)
    }
    function setExpanded(yes) {
      if (yes === card.matches(':modal')) return
      if (yes) {
        box.style.height = card.getBoundingClientRect().height + 'px'
        card.open = false
        card.showModal()
      } else {
        card.close()
        card.open = true
        box.style.height = ''
      }
      icon(expand, yes ? 'Minimize2' : 'Expand', yes ? '还原演示' : '放大演示')
      card.setAttribute('role', yes ? 'dialog' : 'group')
      expand.focus({ preventScroll: true })
    }
    card.addEventListener('cancel', (e) => {
      e.preventDefault()
      setExpanded(false)
    })
    start.onclick = () => mount(!running)
    reset.onclick = () => mount(true)
    expand.onclick = () => setExpanded(!card.matches(':modal'))
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setExpanded(false)
    })
    addEventListener('message', (e) => {
      if (
        !running ||
        !frame ||
        e.source !== frame.contentWindow ||
        !e.source ||
        e.origin !== 'null' ||
        e.data?.channel !== 'paper-demo'
      )
        return
      const { event, value } = e.data
      if (event === 'ready') {
        clearTimeout(timer)
        sendTheme(frame.contentWindow)
      }
      if (event === 'height' && Number.isFinite(value) && value > 0 && !standalone)
        frame.height = String(Math.max(44, Math.min(1600, Math.ceil(value))))
      if (event === 'escape') setExpanded(false)
      if (event === 'error')
        msg.textContent =
          value === 'blocked' ? '外部资源或联网请求已被拦截。' : '演示运行出错，部分内容可能无法显示。'
    })
    demos.push(() => {
      if (running) sendTheme(frame.contentWindow)
    })
    mount(false)
  }
  new MutationObserver(() => {
    draw()
    demos.forEach((update) => update())
  }).observe(root, { attributes: true, attributeFilter: ['data-mode'] })
})()
