'use strict'
const { escapeAttribute, decodeHTML } = require('entities')
const esc = (s) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const icon = (d) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" aria-hidden="true"><path d="' +
  d +
  '"/></svg>'
const brand =
  '<span class="brand"><svg viewBox="0 0 30 32" aria-hidden="true"><path fill="currentColor" d="M2 6 21 1v24L2 30Z"/><path fill="var(--accent)" d="M9 7h19v24H9Z"/><path stroke="white" stroke-width="1.6" d="M13 13h11m-11 5h11m-11 5h6"/></svg>纸页</span>'
function page(title, content, desc = '', tools = '') {
  const math = content.includes('class="zy-math')
  const rich = math || content.includes('zy-mermaid') || content.includes('data-frame=')
  const styles = '<link rel="stylesheet" href="/zhiye-ui/reader/paper.css?v=3">'
  const charts = content.includes('zy-mermaid')
    ? '<script src="/zhiye-ui/reader/charts.js?v=2" defer></script>'
    : ''
  const tex = math
    ? '<link rel="stylesheet" href="/zhiye-ui/reader/katex.min.css"><script src="/zhiye-ui/reader/katex.min.js" defer></script>'
    : ''
  const enhance = rich ? '<script src="/zhiye-ui/rich.js" defer></script>' : ''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><meta name="color-scheme" content="light dark"><title>${esc(title)} · 纸页</title><meta property="og:title" content="${esc(title)}"><meta property="og:type" content="article"><meta name="description" content="${esc(desc)}"><meta property="og:description" content="${esc(desc)}">${tex}${styles}${charts}<script src="/zhiye-ui/reader/icons.js?v=3" defer></script><script src="/zhiye-ui/read.js?v=3" defer></script>${enhance}</head>
 <body data-annotations><header class="bar">${brand}<div class="tools"><a class="repo" href="https://github.com/junforge-dev/Zhiye" target="_blank" rel="noopener noreferrer" title="在 GitHub 查看纸页项目" aria-label="纸页 GitHub 仓库">GitHub${icon('M6 18 18 6M7 6h11v11')}</a>${tools}<button id="theme" title="切换明暗模式" aria-label="切换明暗模式">${icon('M21 13A9 9 0 0 1 11 3 9 9 0 1 0 21 13Z')}${icon('M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z')}</button></div><progress value="0" max="1"></progress></header>${content}</body></html>`
}
exports.article = ({ title, html, updatedAt }, drawings = []) => {
  const first = html.match(/^\s*<h([12])>(.*?)<\/h\1>/is)
  if (first && [title, esc(title)].includes(first[2].replace(/<[^>]*>/g, '').trim()))
    html = html.slice(first[0].length)
  const text = html
    .replace(/<pre class="zy-mermaid">[\s\S]*?<\/pre>/g, ' 图表 ')
    .replace(/<(span|div) class="zy-math(?:-block)?">[\s\S]*?<\/\1>/g, ' 公式 ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // Markup for layout engines never becomes visible during loading, without JS,
  // in the outline or after a render error. Parse only trusted, sanitized wrappers.
  let chartIndex = 0
  html = html.replace(
    /<(span|div|pre) class="(zy-math(?:-block)?|zy-mermaid)">([^<]*)<\/\1>/g,
    (_, tag, kind, encoded) => {
      const input = escapeAttribute(decodeHTML(encoded))
      const pictures = kind === 'zy-mermaid' && drawings[chartIndex++]
      const rendered = pictures?.length
        ? ' data-views="' + escapeAttribute(JSON.stringify(pictures)) + '"'
        : ''
      return (
        '<' +
        tag +
        ' class="' +
        kind +
        '"' +
        rendered +
        ' data-input="' +
        input +
        '">' +
        (kind === 'zy-mermaid' ? '图表' : '公式') +
        '</' +
        tag +
        '>'
      )
    },
  )
  const date = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Shanghai',
  }).format(new Date(updatedAt))
  return page(
    title,
    `<main id="top"><article class="article"><h1 class="paper-title">${esc(title)}</h1>${html}</article><footer class="end"><span class="meta">${date}</span><a href="#top">返回顶部 ↑</a></footer></main><section id="style-panel" class="reader-panel" hidden aria-label="阅读排版"></section><nav class="reader-panel" id="outline" hidden aria-label="本页目录"></nav><dialog class="photo" aria-label="图片预览"><button aria-label="关闭预览">×</button><img alt=""></dialog>`,
    text.slice(0, 140),
    `<button id="style-toggle" title="阅读排版" aria-label="阅读排版" aria-controls="style-panel" aria-expanded="false">Aa</button><button id="toc" title="本页目录" aria-label="本页目录" aria-controls="outline" aria-expanded="false" hidden>${icon('M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11')}<span>目录</span></button>`,
  )
}
exports.gone = () =>
  page(
    '分享已失效',
    '<main class="notice"><h1>分享已失效</h1><p>链接有误、已过期或已被作者撤销。</p></main>',
  )
exports.locked = (error) =>
  page(
    '需要访问密码',
    `<main class="notice"><h1>这篇文稿需要密码</h1><form action="unlock" method="post"><label for="pass">请输入分享者提供的访问密码</label><input id="pass" type="password" name="password" maxlength="128" required autocomplete="current-password">${error ? '<p role="alert">密码不正确，请重新输入。</p>' : ''}<button>阅读文稿</button></form></main>`,
  )
