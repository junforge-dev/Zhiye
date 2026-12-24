// This script runs only inside an opaque-origin paperdemo: document. It does
// not need a library path, a file URL, access to the reader DOM or native APIs.
;(() => {
  const send = (event, value) => parent.postMessage({ channel: 'paper-demo', event, value }, '*')
  const standalone = document.currentScript.hasAttribute('data-standalone')
  let last = 0
  let frame = 0
  function measure() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    const body = document.body
    if (!body) return
    // Measuring documentElement.scrollHeight would make the old iframe
    // height a permanent floor, even after a demo collapses its controls.
    const rect = body.getBoundingClientRect()
    const bottom = Math.max(0, parseFloat(getComputedStyle(body).marginBottom) || 0)
    const next = Math.ceil(rect.top + scrollY + Math.max(rect.height, body.scrollHeight) + bottom)
    if (next !== last) {
      last = next
      send('height', next)
    }
  }
  function resize() {
    // WebKit suspends animation frames in fully covered reader windows.
    if (document.hidden) measure()
    else if (!frame) frame = requestAnimationFrame(measure)
  }
  window.addEventListener('message', (e) => {
    const data = e.data
    if (standalone || e.source !== parent || data?.channel !== 'paper-theme') return
    const root = document.documentElement
    root.dataset.theme = data.theme
    root.style.colorScheme = data.theme === 'dark' ? 'dark' : 'light'
    for (const [key, value] of Object.entries(data.colors)) root.style.setProperty(key, value)
    resize()
  })
  // WebKit often reports only "Script error." for opaque origins. Let the
  // reader present a short, localised explanation, never arbitrary frame text.
  window.addEventListener('error', () => send('error', 'script'))
  window.addEventListener('unhandledrejection', () => send('error', 'script'))
  document.addEventListener('securitypolicyviolation', () => send('error', 'blocked'))
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && !e.repeat) send('escape')
  })
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      const observer = new ResizeObserver(resize)
      // Padding and borders also change how much space the frame needs.
      observer.observe(document.body, { box: 'border-box' })
      addEventListener('resize', resize)
      addEventListener('load', resize, true)
      document.addEventListener('visibilitychange', measure)
      document.fonts.ready.then(resize)
      // The initial size must accompany ready, even when occluded.
      measure()
      send('ready')
    },
    { once: true },
  )
})()
