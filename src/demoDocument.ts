import runtime from './demo-frame.js?raw'
import type { ReadingStyle } from './model'

export type DemoTheme = Exclude<ReadingStyle['theme'], 'system'>

export function demoTheme(theme: DemoTheme, owner: Element) {
  const styles = getComputedStyle(owner)
  const names = [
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
  ]
  const colors = Object.fromEntries(
    names.map((key) => ['--' + key, styles.getPropertyValue('--' + key)]),
  )
  // Also accept the variables used in previously generated single-file notes.
  colors['--aqua'] = theme === 'dark' ? '#63d6c5' : '#007b72'
  return { channel: 'paper-theme', theme, colors }
}

// Returned as an in-memory response to the sandboxed iframe. Never insert this
// HTML into the main WebView. Let the browser parse scripts normally, including
// DOMContentLoaded handlers and scripts that need document.currentScript.
export function demoDocument(
  source: string,
  appearance: ReturnType<typeof demoTheme>,
  standalone = false,
) {
  // A linked page owns its CSS variables and document structure. Keep its
  // doctype, <head> and scripts intact. Only add the sizing / status bridge.
  if (standalone || /^\s*(?:<!doctype\s+html\b|<html\b)/i.test(source)) {
    const prefix =
      /^(?:\s|<!doctype\s+html[^>]*>|<!--[\s\S]*?-->|<html(?:\s[^>]*)?>|<head(?:\s[^>]*)?>)*/i.exec(
        source,
      )![0]
    return prefix + `<script data-standalone>${runtime}</script>` + source.slice(prefix.length)
  }
  const vars = Object.entries(appearance.colors)
    .map(([k, v]) => k + ':' + v)
    .join(';')
  return `<!doctype html>
<html lang="zh-CN" data-theme="${appearance.theme}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{${vars};--active:var(--accent);--paper:var(--bg);--fine:var(--muted);--title:var(--heading);--wash:var(--panel);color-scheme:${appearance.theme === 'dark' ? 'dark' : 'light'}}
*{box-sizing:border-box}
body{display:flow-root;margin:0;color:var(--text);background:var(--bg);font:15px/1.6 -apple-system,'PingFang SC',sans-serif;overflow-wrap:anywhere}
button,input,select,textarea{font:inherit;accent-color:var(--accent);max-width:100%}
button{cursor:pointer}
img,svg,canvas{max-width:100%}
a{color:var(--link)}
</style>
<script>${runtime}</script>
</head><body>${source}</body></html>`
}
