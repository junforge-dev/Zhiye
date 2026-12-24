import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

export default defineConfig({
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [
    {
      name: 'offline-diagrams',
      generateBundle() {
        // The file:// Mac app and WebView2 both allow local scripts and blob:
        // workers. Ship the engine separately so normal notes never load it.
        const engine = createRequire(import.meta.url).resolve('mermaid/dist/mermaid.min.js')
        const code =
          readFileSync(engine, 'utf8') + '\n' + readFileSync('src/diagram.worker.js', 'utf8')
        this.emitFile({
          type: 'asset',
          fileName: 'diagrams.js',
          source: `window.paperDiagramWorker=new Blob([${JSON.stringify(code)}],{type:'text/javascript'});`,
        })
      },
    },
    {
      name: 'local-woff2',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('katex.min.css')) return
        return { code: code.replace(/(format\("woff2"\))[^;}]+/g, '$1'), map: null }
      },
    },
  ],
  build: {
    target: 'safari17',
    outDir: 'web',
    lib: {
      entry: 'src/main.tsx',
      name: 'Paper',
      formats: ['iife'],
      fileName: () => 'paper.js',
      cssFileName: 'paper',
    },
    rolldownOptions: {
      onwarn(warning, report) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client'))
          return
        report(warning)
      },
    },
  },
})
