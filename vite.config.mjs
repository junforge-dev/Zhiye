import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [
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
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client')) return
        report(warning)
      },
    },
  },
})
