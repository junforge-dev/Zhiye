'use strict'
// Share the exact renderer builds, layout rules and iframe bridge shipped by Zhiye.
// Build locally before release. The server doesn't need the desktop build chain.
const fs = require('node:fs'),
  path = require('node:path')
process.chdir(__dirname)
const out = 'public/reader'
fs.mkdirSync(out, { recursive: true })
const read = (p) => fs.readFileSync(p, 'utf8')
const dist = (name) => path.join('..', 'node_modules', name, 'dist')
for (const lib of ['katex', 'mermaid']) {
  fs.copyFileSync(path.join(dist(lib), '..', 'LICENSE'), out + '/' + lib + '-LICENSE.txt')
}
for (const f of ['katex.min.js', 'katex.min.css', 'fonts'])
  fs.cpSync(path.join(dist('katex'), f), out + '/' + f, { recursive: true })
fs.writeFileSync(
  out + '/mermaid-worker.js',
  read(dist('mermaid') + '/mermaid.min.js') + '\n' + read('../src/diagram.worker.js'),
)
fs.copyFileSync('../src/demo-frame.js', out + '/demo-frame.js')
fs.copyFileSync('../src/article.css', out + '/article.css')
// Render the same small Lucide controls without adding React to the web page.
const { createElement } = require('react'),
  { renderToStaticMarkup } = require('react-dom/server')
const icons = require('lucide-react')
const symbols = {}
for (const name of [
  'Activity',
  'Play',
  'ShieldCheck',
  'RotateCcw',
  'Expand',
  'Minimize2',
  'Square',
  'Copy',
  'Check',
  'Sun',
  'Moon',
  'ListTree',
  'Pin',
  'Search',
  'X',
  'ChevronRight',
  'Minus',
  'Plus',
]) {
  symbols[name] = renderToStaticMarkup(
    createElement(icons[name], { className: name === 'Activity' ? 'demo-icon' : '' }),
  )
}
fs.writeFileSync(out + '/icons.js', 'window.PaperIcons=' + JSON.stringify(symbols))
fs.copyFileSync('../node_modules/lucide-react/LICENSE', out + '/lucide-LICENSE.txt')
fs.copyFileSync('../src/demo.css', out + '/demo.css')
fs.copyFileSync('../src/readingTheme.css', out + '/readingTheme.css')
// Build only the browser-compatible chart components. Keep Node and native bridges out.
async function bundle() {
  const { build } = await import('vite')
  await build({
    configFile: false,
    publicDir: false,
    resolve: {
      alias: [
        { find: /^\.\/diagramEngine$/, replacement: path.resolve(__dirname, 'web-engine.mjs') },
      ],
    },
    build: {
      target: 'safari17',
      outDir: out,
      emptyOutDir: false,
      lib: {
        entry: '../src/diagrams.ts',
        name: 'PaperCharts',
        formats: ['iife'],
        fileName: () => 'charts.js',
        cssFileName: 'charts',
      },
    },
  })
  fs.writeFileSync(
    out + '/paper.css',
    ['article', 'readingTheme', 'demo', 'charts']
      .map((name) => read(out + '/' + name + '.css'))
      .concat(read('public/read.css'))
      .join('\n'),
  )
}
bundle().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
