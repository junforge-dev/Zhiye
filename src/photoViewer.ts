// One viewer for the desktop WebViews and the shared page. Keep the original
// <img> in the article so that enlarging a figure never changes the text flow.
export type Picture = { src: string; alt: string; diagram?: boolean; origin?: HTMLImageElement }

export function pictureOf(el: HTMLImageElement): Picture {
  return { src: el.currentSrc || el.src, alt: el.alt, diagram: !!el.closest('.diagram-view'), origin: el }
}

// A linked figure keeps the destination and keyboard behaviour of its link.
export function enablePhotos(article: HTMLElement) {
  function prepare(img: HTMLImageElement) {
    if (img.closest('a,button,.demo-slot') || !img.hasAttribute('src')) return
    img.tabIndex = 0
    img.setAttribute('role', 'button')
    img.setAttribute('aria-label', ('放大图片 ' + img.alt.replace(/ · 点按放大$/, '')).trim())
    img.setAttribute('aria-haspopup', 'dialog')
  }
  const onLoad = (e: Event) => {
    if (e.target instanceof HTMLImageElement) prepare(e.target)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLImageElement && e.target.getAttribute('role') === 'button' &&
        (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      e.target.click()
    }
  }
  article.querySelectorAll('img').forEach(prepare)
  article.addEventListener('load', onLoad, true)
  article.addEventListener('keydown', onKey)
  return () => {
    article.removeEventListener('load', onLoad, true)
    article.removeEventListener('keydown', onKey)
  }
}

export function openPhoto(dialog: HTMLDialogElement, first: Picture) {
  if (dialog.open) return
  const gallery: Picture[] = []
  const root = first.origin?.closest('article') || document
  for (const img of root.querySelectorAll<HTMLImageElement>('article.article img')) {
    if (img.closest('a,button,[hidden],.demo-slot') || (!img.naturalWidth && img.complete)) continue
    if (img.hasAttribute('src')) gallery.push(pictureOf(img))
  }
  let index = gallery.findIndex((entry) => first.origin ? entry.origin === first.origin :
    entry.src === first.src && entry.alt === first.alt)
  if (index < 0) {
    gallery.splice(0, gallery.length, first)
    index = 0
  }
  const ui = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => {
    const el = document.createElement(tag)
    el.className = name
    return el
  }
  const canvas = ui('div', 'photo-scroller')
  const caption = ui('div', 'photo-caption')
  const tools = ui('div', 'photo-tools')
  const label = ui('span', 'photo-label')
  const position = ui('span', 'photo-count')
  caption.append(position, label)
  caption.setAttribute('aria-live', 'polite')
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', '图片操作')
  dialog.setAttribute('aria-label', '图片预览')
  dialog.replaceChildren(caption, canvas, tools)
  const button = (title: string, path: string, action: () => void) => {
    const el = ui('button', 'photo-action')
    el.type = 'button'
    el.title = title
    el.setAttribute('aria-label', title)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const line = document.createElementNS(svg.namespaceURI, 'path')
    line.setAttribute('d', path)
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    svg.append(line)
    el.append(svg)
    el.onclick = action
    tools.append(el)
    return el
  }
  const previous = button('上一张', 'M15 5l-7 7 7 7', () => step(-1))
  const next = button('下一张', 'M9 5l7 7-7 7', () => step(1))
  previous.hidden = next.hidden = position.hidden = gallery.length === 1
  const minus = button('缩小', 'M5 12h14', () => magnify(scale / 1.5))
  const fit = button('适应窗口', 'M4 9V5h5m6 0h5v4m0 6v4h-5m-6 0H4v-4', () => magnify(1))
  const plus = button('放大', 'M5 12h14M12 5v14', () => magnify(scale * 1.5))
  const close = button('关闭图片', 'M6 6l12 12M6 18 18 6', () => dialog.close())
  close.autofocus = true
  let image: HTMLImageElement
  let scale = 1, x = 0, y = 0, width = 0, height = 0
  const max = 8
  const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(n, limit))
  const points = new Map<number, { x: number; y: number }>()
  let down: { x: number; y: number } | undefined
  let dragged = false, pinched = false
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!image?.naturalWidth || !w || !h) return
    const base = Math.min(
      (w - 20) / image.naturalWidth,
      (h - 20) / image.naturalHeight,
      gallery[index].diagram ? Infinity : 1,
    )
    width = image.naturalWidth * Math.max(0, base) * scale
    height = image.naturalHeight * Math.max(0, base) * scale
    x = clamp(x, Math.max(0, (width - w) / 2))
    y = clamp(y, Math.max(0, (height - h) / 2))
    image.style.width = width + 'px'
    image.style.height = height + 'px'
    image.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    canvas.dataset.zoomed = String(scale > 1)
    minus.disabled = scale === 1
    plus.disabled = scale === max
    fit.title = '适应窗口 · ' + Math.round(scale * 100) + '%'
  }
  function magnify(value: number, cx = 0, cy = 0) {
    const nextScale = Math.max(1, Math.min(max, value))
    x = cx - (cx - x) * nextScale / scale
    y = cy - (cy - y) * nextScale / scale
    scale = nextScale
    draw()
  }
  function step(by: number) {
    points.clear()
    down = undefined
    index = (index + by + gallery.length) % gallery.length
    const item = gallery[index]
    position.textContent = (index + 1) + ' / ' + gallery.length
    label.textContent = item.alt.replace(/ · 点按放大$/, '')
    image = ui('img', 'photo-image')
    image.alt = item.alt
    image.draggable = false
    if (item.diagram) image.dataset.diagram = ''
    image.onload = draw
    const current = image
    image.onerror = () => {
      if (current !== image) return
      label.textContent = '图片未能加载'
      minus.disabled = fit.disabled = plus.disabled = true
    }
    canvas.replaceChildren(image)
    scale = 1
    x = y = width = height = 0
    minus.disabled = true
    fit.disabled = plus.disabled = false
    image.src = item.src
    draw()
  }
  function local(clientX: number, clientY: number) {
    const box = canvas.getBoundingClientRect()
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 }
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      const p = local(e.clientX, e.clientY)
      magnify(scale * Math.exp(-e.deltaY * 0.01), p.x, p.y)
    } else {
      x -= e.deltaX
      y -= e.deltaY
      draw()
    }
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || points.size >= 2) return
    const p = local(e.clientX, e.clientY)
    if (!points.size) { down = p; pinched = dragged = false }
    else pinched = dragged = true
    points.set(e.pointerId, p)
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    const prev = points.get(e.pointerId)
    if (!prev || !down) return
    const p = local(e.clientX, e.clientY)
    if (!dragged && Math.hypot(p.x - down.x, p.y - down.y) < 5) return
    dragged = true
    points.set(e.pointerId, p)
    if (points.size === 2) {
      const other = Array.from(points.values()).find((v) => v !== p)!
      const old = Math.hypot(prev.x - other.x, prev.y - other.y)
      const now = Math.hypot(p.x - other.x, p.y - other.y)
      if (old > 2) magnify(scale * now / old, other.x, other.y)
    } else {
      x += p.x - prev.x
      y += p.y - prev.y
      draw()
    }
  }
  canvas.onpointerup = (e) => {
    if (!points.delete(e.pointerId) || points.size || !down) return
    const p = local(e.clientX, e.clientY)
    if (!dragged) {
      if (Math.abs(p.x - x) > width / 2 || Math.abs(p.y - y) > height / 2) dialog.close()
      else magnify(scale === 1 ? 2.5 : 1, p.x, p.y)
    } else if (!pinched && scale === 1 && gallery.length > 1 &&
      Math.abs(p.x - down.x) > Math.max(50, 2 * Math.abs(p.y - down.y))) {
      step(p.x < down.x ? 1 : -1)
    }
    down = undefined
  }
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    if (points.delete(e.pointerId) && !points.size) down = undefined
  }
  dialog.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === '+' || e.key === '=') magnify(scale * 1.5)
    else if (e.key === '-') magnify(scale / 1.5)
    else if (e.key === '0') magnify(1)
    else if (gallery.length > 1 && ['ArrowRight', 'ArrowLeft'].includes(e.key))
      step(e.key === 'ArrowRight' ? 1 : -1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const observer = new ResizeObserver(draw)
  observer.observe(canvas)
  const dispose = () => {
    observer.disconnect()
    dialog.removeEventListener('close', onClose)
    if (canvas.parentNode !== dialog) return
    dialog.onkeydown = null
    dialog.replaceChildren()
    if (dialog.open) dialog.close()
  }
  // A new preview can open before the previous dialog's close event fires.
  const onClose = () => {
    if (!dialog.open || canvas.parentNode !== dialog) dispose()
  }
  dialog.addEventListener('close', onClose)
  dialog.showModal()
  step(0)
  return dispose
}
