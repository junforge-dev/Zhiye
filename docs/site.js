// Plain links remain useful if scripting or an individual image fails.
const bar = document.querySelector('.tabs')
const tabs = Array.from(bar.querySelectorAll('a'))
const preview = document.querySelector('#preview')
const shot = preview.querySelector('.shot')
const image = shot.querySelector('img')
const caption = preview.querySelector('figcaption')
const viewer = document.querySelector('.viewer')
const canvas = viewer.querySelector('.canvas')
const photo = canvas.querySelector('img')
const zoom = viewer.querySelector('.zoom')
const title = viewer.querySelector('strong')
let current = 0
let ticket = 0

function magnify(on, at) {
  const before = photo.getBoundingClientRect()
  const x = at && before.width ? (at.clientX - before.x) / before.width : 0.5
  const y = at && before.height ? (at.clientY - before.y) / before.height : 0
  viewer.toggleAttribute('data-original', on)
  zoom.setAttribute('aria-pressed', String(on))
  zoom.setAttribute('aria-label', on ? '适应窗口' : '原始尺寸')
  canvas.scrollLeft = x * canvas.scrollWidth - canvas.clientWidth / 2
  canvas.scrollTop = y * canvas.scrollHeight - canvas.clientHeight / 2
}

function showPhoto() {
  title.textContent = tabs[current].textContent.trim()
  photo.src = image.src
  photo.alt = image.alt
  magnify(false)
}

async function select(position, focus = false, updateURL = true) {
  const id = ++ticket
  current = (position + tabs.length) % tabs.length
  const tab = tabs[current]
  tabs.forEach((node, index) => {
    node.tabIndex = index === current ? 0 : -1
    node.setAttribute('aria-selected', String(index === current))
  })
  if (focus) tab.focus({ preventScroll: true })
  if (updateURL && location.protocol !== 'file:') {
    history.replaceState(null, '', '#' + tab.id.slice(4))
  }
  if (tab.href !== image.src) {
    // Keep the last image in place until the requested one is decoded. A slower
    // download cannot replace the current tab when someone presses an arrow twice.
    const next = new Image()
    preview.setAttribute('aria-busy', 'true')
    next.src = tab.href
    try {
      await next.decode()
    } catch {
      if (id !== ticket) return
      preview.removeAttribute('aria-busy')
      const visible = tabs.findIndex((a) => a.href === image.src)
      await select(Math.max(0, visible), focus, updateURL)
      caption.textContent = '截图暂时无法加载，请重试。'
      return
    }
    if (id !== ticket) return
    image.src = tab.href
    image.width = next.naturalWidth
    image.height = next.naturalHeight
  }
  preview.removeAttribute('aria-busy')
  preview.setAttribute('aria-labelledby', tab.id)
  image.alt = tab.dataset.alt
  shot.href = tab.href
  shot.setAttribute('aria-label', '放大' + tab.textContent.trim() + '截图')
  caption.textContent = tab.dataset.caption
  if (viewer.open) showPhoto()
}

function arrows(event) {
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
  const choices = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: tabs.length - 1 }
  if (!Object.prototype.hasOwnProperty.call(choices, event.key)) return
  if (viewer.open && viewer.hasAttribute('data-original')) return
  event.preventDefault()
  select(choices[event.key], !viewer.open)
}

bar.setAttribute('role', 'tablist')
bar.addEventListener('keydown', arrows)
preview.setAttribute('role', 'tabpanel')
tabs.forEach((tab, index) => {
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-controls', preview.id)
  tab.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    select(index)
  })
  tab.addEventListener('keydown', (e) => {
    if (e.key !== ' ') return
    e.preventDefault()
    select(index)
  })
})

function readHash() {
  const index = tabs.findIndex((t) => t.id === 'tab-' + location.hash.slice(1))
  select(Math.max(index, 0), false, false)
}
readHash()
window.addEventListener('hashchange', readHash)
shot.addEventListener('click', (event) => {
  if (!viewer.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (preview.hasAttribute('aria-busy')) return
  viewer.showModal()
  showPhoto()
  viewer.querySelector('.close').focus({ preventScroll: true })
})
viewer.addEventListener('keydown', arrows)
viewer.querySelectorAll('[data-step]').forEach((button) => {
  button.addEventListener('click', () => select(current + Number(button.dataset.step)))
})
for (const control of [photo, zoom]) {
  control.addEventListener('click', (event) =>
    magnify(!viewer.hasAttribute('data-original'), control === photo ? event : null),
  )
}
canvas.addEventListener('click', (e) => {
  if (e.target === canvas) viewer.close()
})
viewer.querySelector('.close').addEventListener('click', () => viewer.close())
viewer.addEventListener('close', () => {
  magnify(false)
  shot.focus({ preventScroll: true })
})
