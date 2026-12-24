'use strict'
const { decodeHTML, escapeAttribute } = require('entities')
const { Parser } = require('htmlparser2')
// Skip scripts before serving a non-running preview. Sandbox and CSP remain enforced
// independently of parsing or content, including in the running version.
function previewMarkup(source) {
  let offset = 0,
    parts = []
  const parser = new Parser({
    onopentag(name) {
      if (name === 'script') parts.push(source.slice(offset, parser.startIndex))
    },
    onclosetag(name) {
      if (name === 'script') offset = parser.endIndex + 1
    },
  })
  parser.end(source)
  parts.push(source.slice(offset))
  return parts.join('')
}
const runtime = require('node:fs').readFileSync(
  require('node:path').join(__dirname, 'public/reader/demo-frame.js'),
  'utf8',
)
// Extract only the escaped text of a dedicated marker after HTML sanitation.
// The persisted article and its social summary must not include the program.
function split(html, enabled, check) {
  const frames = []
  const body = html.replace(
    /<pre class="zy-(demo|html)"(?: data-title="([^"]*)")?>([^<]*)<\/pre>/g,
    (_, kind, title, text) => {
      check(enabled === true, '请先确认分享交互源码')
      const source = decodeHTML(text)
      check(
        source.trim() &&
          frames.length < 24 &&
          !/(?:file|paperres|paperdemo):\/\/|\/(?:Users|Volumes|private|home)\//i.test(source),
        '交互内容为空、过多或含本机路径',
      )
      const index = frames.push({ kind, source }) - 1
      const name = title ? ' data-title="' + escapeAttribute(decodeHTML(title)) + '"' : ''
      return (
        '<div class="interactive" data-kind="' + kind + '" data-frame="' + index + '"' + name + '></div>'
      )
    },
  )
  check(!/<pre class="zy-(?:demo|html)"/.test(body), '请将交互源码按纯文本转义')
  return { body, frames }
}
function documentFor({ kind, source }, dark) {
  const theme = dark ? 'dark' : 'light'
  const standalone = kind === 'html' || /^\s*(?:<!doctype\s+html\b|<html\b)/i.test(source)
  const bridge = '<script' + (standalone ? ' data-standalone' : '') + '>' + runtime + '</script>'
  if (standalone) {
    const prefix =
      /^(?:\s|<!doctype\s+html[^>]*>|<!--[\s\S]*?-->|<html(?:\s[^>]*)?>|<head(?:\s[^>]*)?>)*/i.exec(
        source,
      )[0]
    return prefix + '<meta charset="utf-8">' + bridge + source.slice(prefix.length)
  }
  return `<!doctype html><html lang="zh-CN" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <style>:root{color-scheme:${theme};--bg:${dark ? '#1c1d21' : '#fff'};--text:${dark ? '#ebebef' : '#23252d'};--accent:${dark ? '#bdb4ff' : '#3934c8'};--heading:var(--text);--panel:${dark ? '#292a31' : '#f6f7fa'};--paper:var(--bg);--active:var(--accent);--title:var(--heading);--fine:var(--muted);--wash:var(--panel)}
 *{box-sizing:border-box}body{margin:0;display:flow-root;color:var(--text);background:var(--bg);font:15px/1.6 -apple-system,'PingFang SC',sans-serif;overflow-wrap:anywhere}button,input,select,textarea{font:inherit;max-width:100%;accent-color:var(--accent)}button{cursor:pointer}img,svg,canvas{max-width:100%}</style>
 ${bridge}</head><body>${source}</body></html>`
}
function respond(req, res, frame, base) {
  // Both the browser frame and the response impose an opaque origin.
  const dest = req.get('Sec-Fetch-Dest')
  if (dest && dest !== 'iframe') return res.sendStatus(403)
  const preview = req.query.preview === '1'
  res.set({
    'Content-Security-Policy':
      (preview
        ? "sandbox; default-src 'none'; script-src 'none';"
        : "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline';") +
      " style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors " +
      base,
    'Permissions-Policy':
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=(), clipboard-write=()',
    'X-Frame-Options': 'SAMEORIGIN',
    'X-DNS-Prefetch-Control': 'off',
  })
  const body = documentFor(frame, req.query.theme === 'dark')
  res.type('html').send(preview ? previewMarkup(body) : body)
}
module.exports = { split, respond }
