'use strict'
const $ = (s) => document.querySelector(s)
const root = document.documentElement
const systemTheme = matchMedia('(prefers-color-scheme:dark)')
const desktop = matchMedia('(min-width: 980px)')
const defaults = {
  font: 'sans',
  size: 0,
  height: 1.67,
  spacing: 0.035,
  measure: 'normal',
  theme: 'light',
}
const choices = {
  font: ['字体', ['sans', 'serif', 'kai'], ['苹方', '宋体', '楷体']],
  height: ['行距', [1.47, 1.67, 1.92], ['紧凑', '标准', '宽松']],
  spacing: ['字距', [0, 0.035, 0.085], ['默认', '适中', '宽松']],
  measure: ['版心', ['narrow', 'normal', 'wide'], ['窄', '标准', '铺满']],
  theme: ['外观', ['light', 'cream', 'dark', 'system'], ['纯白', '暖纸', '深色', '系统']],
}
const prefs = { ...defaults, theme: 'system' }
function save(key, val) {
  try {
    localStorage.setItem(key, val)
  } catch {}
}
function stored(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
try {
  const saved = JSON.parse(stored('zy-layout')) || { theme: stored('zy-mode') }
  for (const [k, [, values]] of Object.entries(choices))
    if (values.includes(saved[k])) prefs[k] = saved[k]
  if (Number.isInteger(saved.size) && saved.size >= 14 && saved.size <= 28) prefs.size = saved.size
} catch {}
function applyTheme() {
  const mode = prefs.theme === 'system' ? (systemTheme.matches ? 'dark' : 'light') : prefs.theme
  if (root.dataset.mode !== mode) root.dataset.mode = mode
  root.classList.toggle('dark', mode === 'dark')
  root.classList.toggle('cream', mode === 'cream')
  $('#theme').title = mode === 'dark' ? '切换到浅色' : '切换到深色'
}
applyTheme()
systemTheme.addEventListener('change', applyTheme)
let refreshSettings = () => {}
$('#theme').onclick = () => {
  prefs.theme = root.dataset.mode === 'dark' ? 'light' : 'dark'
  applyTheme()
  save('zy-layout', JSON.stringify(prefs))
  refreshSettings()
}
if ($('article')) {
  const progress = $('progress'),
    main = $('main'),
    panel = $('#style-panel'),
    outline = $('#outline')
  const settings = $('#style-toggle'),
    toc = $('#toc')
  const make = (tag, cls, text) => {
    const el = document.createElement(tag)
    el.className = cls
    if (text != null) el.textContent = text
    return el
  }
  function button(parent, icon, label, click, text) {
    const b = make('button', '', text)
    if (icon) b.innerHTML = PaperIcons[icon]
    b.type = 'button'
    b.title = label
    b.setAttribute('aria-label', label)
    b.onclick = click
    parent.append(b)
    return b
  }
  function header(box, label) {
    const bar = make('div', 'reader-head')
    bar.append(make('strong', '', label))
    box.append(bar)
    return bar
  }
  function toggle(trigger, box, on) {
    trigger.setAttribute('aria-expanded', String(on))
    box.hidden = !on
  }
  const headerStyle = header(panel, '阅读排版')
  button(headerStyle, 'RotateCcw', '恢复默认', () => change(defaults))
  button(headerStyle, 'X', '关闭排版面板', () => {
    toggle(settings, panel, false)
    settings.focus()
  })
  const size = () => prefs.size || Math.max(17, Math.min(20, Math.round(innerWidth / 76.8)))
  const drawControls = []
  for (const k of ['font', 'size', 'height', 'spacing', 'measure', 'theme']) {
    const row = make('div', 'reader-option')
    const label = k === 'size' ? '字号' : choices[k][0]
    const options = make('div', k === 'theme' ? 'swatches' : 'segments')
    options.setAttribute('role', 'group')
    options.setAttribute('aria-label', label)
    row.append(make('span', '', label), options)
    panel.append(row)
    if (k === 'size') {
      const dec = button(options, 'Minus', '减小字号', () => change({ size: size() - 1 }))
      const auto = button(options, null, '跟随窗口自动调整', () => change({ size: 0 }))
      auto.className = 'numeral'
      const inc = button(options, 'Plus', '增大字号', () => change({ size: size() + 1 }))
      drawControls.push(() => {
        dec.disabled = size() <= 14
        inc.disabled = size() >= 28
        auto.textContent = size() + (prefs.size ? ' px' : ' 自动')
      })
    } else {
      const [, values, labels] = choices[k]
      values.forEach((v, i) => {
        const b = button(options, null, labels[i], () => change({ [k]: v }), labels[i])
        if (k === 'font' || k === 'theme') b.className = v
        if (k === 'theme') {
          const chip = make('i', '', '')
          chip.setAttribute('aria-hidden', 'true')
          b.prepend(chip)
        }
        drawControls.push(() => b.setAttribute('aria-pressed', String(prefs[k] === v)))
      })
    }
  }
  refreshSettings = () => drawControls.forEach((fn) => fn())
  function styleArticle() {
    main.dataset.font = prefs.font
    main.dataset.measure = prefs.measure
    main.style.setProperty('--leading', prefs.height)
    main.style.setProperty('--spacing', prefs.spacing + 'em')
    if (prefs.size) main.style.setProperty('--size', prefs.size + 'px')
    else main.style.removeProperty('--size')
    applyTheme()
    refreshSettings()
  }
  function change(delta) {
    const current = Array.from(document.querySelectorAll('article> *')).find(
      (el) => el.getBoundingClientRect().bottom > 65,
    )
    const top = current?.getBoundingClientRect().top
    Object.assign(prefs, delta)
    styleArticle()
    if (current && scrollY > 0) scrollBy(0, current.getBoundingClientRect().top - top)
    save('zy-layout', JSON.stringify(prefs))
  }
  styleArticle()
  const headings = [
    ...document.querySelectorAll('article :is(h1,h2,h3,h4,h5,h6):not(.paper-title)'),
  ]
  let pinned = false,
    active = -1,
    pending = false
  const rows = [],
    parents = []
  const head = header(outline, '本页目录')
  const pin = button(head, 'Pin', '固定本页目录', () => dock(!pinned))
  button(head, 'X', '关闭目录', () => {
    showOutline(false)
    toc.focus()
  })
  const list = make('div', 'reader-list')
  const filter = make('div', 'outline-search')
  filter.innerHTML = PaperIcons.Search
  const field = make('input', '')
  field.type = 'search'
  field.placeholder = '筛选标题'
  field.setAttribute('aria-label', '筛选本页标题')
  filter.append(field)
  if (headings.length > 12) outline.append(filter)
  outline.append(list)
  const empty = make('p', 'outline-empty', '未找到匹配的标题')
  empty.hidden = true
  list.append(empty)
  function reveal() {
    const a = rows[active]?.link
    if (!a || outline.hidden || a.parentElement.hidden || field.value) return
    const r = a.getBoundingClientRect(),
      box = list.getBoundingClientRect()
    if (r.top < box.top || r.bottom > box.bottom) list.scrollTop += r.top - box.top - box.height / 3
  }
  function applyFilter() {
    const query = field.value.trim().toLowerCase()
    let matched = 0
    for (const row of rows) {
      row.box.hidden = query
        ? !row.link.textContent.toLowerCase().includes(query)
        : !!(row.parent && (row.parent.closed || row.parent.box.hidden))
      if (!row.box.hidden) matched++
      if (row.fold) {
        row.fold.disabled = !!query
        row.fold.setAttribute('aria-expanded', String(!row.closed))
      }
    }
    empty.hidden = !!matched
  }
  function update() {
    pending = false
    const range = root.scrollHeight - innerHeight
    progress.value = scrollY / Math.max(1, range)
    if (!rows.length) return
    let next = 0,
      right = rows.length
    while (next + 1 < right) {
      const mid = (next + right) >> 1
      if (headings[mid].getBoundingClientRect().top <= 90) next = mid
      else right = mid
    }
    // Several targets near the end may all hit the same scroll limit.
    if (range - scrollY < 2) {
      const i = Number(/^#section-(\d+)$/.exec(location.hash)?.[1])
      const target = headings[i]?.getBoundingClientRect()
      if (target && target.top >= 50 && target.top < innerHeight) next = i
      else if (range > 0) next = rows.length - 1
    }
    if (active === next) return
    rows[active]?.link.removeAttribute('aria-current')
    active = next
    rows[active].link.setAttribute('aria-current', 'location')
    reveal()
  }
  function schedule() {
    if (!pending) {
      pending = true
      requestAnimationFrame(update)
    }
  }
  function dock(on) {
    pinned = on && desktop.matches
    root.classList.toggle('docked', pinned)
    pin.hidden = !desktop.matches
    pin.setAttribute('aria-pressed', String(pinned))
    pin.title = pinned ? '取消固定' : '固定本页目录'
    pin.setAttribute('aria-label', pin.title)
    if (desktop.matches) save('zy-dock', pinned ? '1' : '0')
    requestAnimationFrame(reveal)
  }
  function showOutline(on) {
    if (on) toggle(settings, panel, false)
    else if (pinned) dock(false)
    toggle(toc, outline, on)
    if (on) {
      applyFilter()
      update()
      reveal()
    }
  }
  settings.onclick = () => {
    if (!pinned) showOutline(false)
    toggle(settings, panel, panel.hidden)
  }
  headings.forEach((h, i) => {
    const level = Number(h.tagName[1])
    while (parents.length && parents.at(-1).level >= level) parents.pop()
    const parent = parents.at(-1)
    const box = make('div', 'outline-row'),
      link = make('a', 'outline-jump', h.innerText.trim())
    h.id = 'section-' + i
    link.href = '#' + h.id
    link.title = link.textContent
    box.style.setProperty('--depth', String(parents.length))
    const row = { level, box, link, parent, closed: false }
    if (parent && !parent.fold) {
      parent.fold = button(
        parent.box,
        'ChevronRight',
        '展开或折叠 ' + parent.link.textContent,
        () => {
          parent.closed = !parent.closed
          applyFilter()
        },
      )
      parent.fold.className = 'outline-fold'
      parent.box.prepend(parent.fold)
    }
    link.onclick = () => {
      if (!pinned) showOutline(false)
    }
    box.append(link)
    list.insertBefore(box, empty)
    parents.push(row)
    rows.push(row)
  })
  field.oninput = () => {
    applyFilter()
    list.scrollTop = 0
  }
  field.onkeydown = (e) => {
    if (e.key === 'Escape' && field.value) {
      e.preventDefault()
      e.stopPropagation()
      field.value = ''
      applyFilter()
    } else if (e.key === 'Enter') rows.find((row) => !row.box.hidden)?.link.click()
  }
  if (rows.length) {
    toc.hidden = false
    toc.onclick = () => showOutline(outline.hidden)
    if (desktop.matches && stored('zy-dock') === '1') {
      showOutline(true)
      dock(true)
    } else pin.hidden = !desktop.matches
    if (/^#section-\d+$/.test(location.hash))
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }
  document.addEventListener('click', (e) => {
    if (!settings.contains(e.target) && !panel.contains(e.target)) toggle(settings, panel, false)
    if (!pinned && !outline.hidden && !toc.contains(e.target) && !outline.contains(e.target))
      showOutline(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog:modal')) return
    if (!panel.hidden) {
      toggle(settings, panel, false)
      settings.focus()
    } else if (!outline.hidden && !pinned) {
      showOutline(false)
      toc.focus()
    }
  })
  desktop.addEventListener('change', () => {
    if (pinned && !desktop.matches) showOutline(false)
    pin.hidden = !desktop.matches
  })
  addEventListener('resize', () => {
    refreshSettings()
    schedule()
  })
  addEventListener('hashchange', schedule)
  addEventListener('scroll', schedule, { passive: true })
  new ResizeObserver(schedule).observe(document.body)
  update()
  const dialog = $('dialog.photo'),
    zoom = $('dialog img')
  dialog.onclick = () => dialog.close()
  for (const code of document.querySelectorAll('article pre:not(.zy-mermaid)>code')) {
    const pre = code.parentElement,
      box = document.createElement('div'),
      bar = document.createElement('div')
    box.className = 'codeframe'
    bar.className = 'codebar'
    const language = document.createElement('span')
    language.textContent = code.className.replace(/^language-/, '') || 'text'
    const copy = document.createElement('button')
    copy.textContent = '复制'
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code.textContent)
        copy.textContent = '已复制'
      } catch {
        copy.textContent = '请手动复制'
      }
      setTimeout(() => (copy.textContent = '复制'), 1800)
    }
    pre.replaceWith(box)
    bar.append(language, copy)
    box.append(bar, pre)
  }
  for (const img of document.querySelectorAll('article img')) {
    img.tabIndex = 0
    img.setAttribute('role', 'button')
    img.setAttribute('aria-label', '放大图片 ' + img.alt)
    img.onclick = () => {
      zoom.src = img.src
      zoom.alt = img.alt
      dialog.showModal()
    }
    img.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        img.click()
      }
    }
  }
}
