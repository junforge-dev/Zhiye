'use strict'
const $ = (s) => document.querySelector(s)
const root = document.documentElement
try {
  root.dataset.mode = localStorage.getItem('zy-mode') || ''
} catch {}
if (!root.dataset.mode)
  root.dataset.mode = matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'
$('#theme').onclick = () => {
  root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem('zy-mode', root.dataset.mode)
  } catch {}
}
root.classList.toggle('dark', root.dataset.mode === 'dark')
new MutationObserver(() => root.classList.toggle('dark', root.dataset.mode === 'dark')).observe(root, {
  attributes: true,
  attributeFilter: ['data-mode'],
})
if ($('article')) {
  const progress = $('progress')
  function update() {
    progress.value = scrollY / Math.max(1, root.scrollHeight - innerHeight)
  }
  addEventListener('scroll', update, { passive: true })
  new ResizeObserver(update).observe(document.body)
  const headings = document.querySelectorAll('article :is(h1,h2,h3):not(.paper-title)')
  if (headings.length) {
    const toggle = $('#toc'),
      nav = $('nav')
    toggle.hidden = false
    headings.forEach((h, i) => {
      h.id = 'section-' + i
      const a = document.createElement('a')
      a.textContent = h.textContent
      a.href = '#' + h.id
      if (h.tagName === 'H3') a.className = 'sub'
      nav.append(a)
    })
    if (/^#section-\d+$/.test(location.hash))
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
    function open(yes) {
      nav.hidden = !yes
      toggle.setAttribute('aria-expanded', String(yes))
    }
    toggle.onclick = () => open(nav.hidden)
    document.addEventListener('click', (e) => {
      if (!toggle.contains(e.target)) open(false)
    })
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !nav.hidden) {
        open(false)
        toggle.focus()
      }
    })
  }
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
