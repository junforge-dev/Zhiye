'use strict'
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads')
const { decodeHTML } = require('entities')

// Use the same packaged renderer and options as the desktop app. A separate
// worker handles one bounded batch and has no publisher credentials.
if (!isMainThread) {
  globalThis.self = globalThis
  let picture
  self.postMessage = (value) => {
    picture = value
  }
  require('./public/reader/mermaid-worker.js')
  ;(async () => {
    let budget = 512 * 1024
    const drawings = []
    for (const source of workerData) {
      const choices = [source]
      const vertical = source.replace(
        /^([ \t]*(?:graph|flowchart)[ \t]+)(LR|RL)\b/im,
        (_, start, dir) => start + (dir.toUpperCase() === 'LR' ? 'TD' : 'BT'),
      )
      if (vertical !== source) choices.push(vertical)
      const variants = []
      for (const chart of choices) {
        for (const dark of [false, true]) {
          picture = undefined
          await self.onmessage({ data: { source: chart, dark } })
          if (!picture?.url?.startsWith('data:image/svg+xml;') || picture.url.length > budget) break
          budget -= picture.url.length
          variants.push({ source: chart, dark, ...picture })
        }
      }
      drawings.push(variants)
      if (budget < 1024) break
    }
    parentPort.postMessage(drawings)
  })().catch(() => parentPort.postMessage([]))
}

// Repeated visits share the same work, including old links after a restart.
// Keep results in memory only. Missing variants fall back to the browser worker.
module.exports = function createChartCache() {
  const cache = new Map()
  let active = 0
  function get(row) {
    if (!row.html.includes('class="zy-mermaid"')) return null
    const old = cache.get(row.id)
    if (old?.version === row.updatedAt) return old.task
    if (active >= 2) return null
    const sources = []
    for (const match of row.html.matchAll(/<pre class="zy-mermaid">([^<]*)<\/pre>/g)) {
      const source = decodeHTML(match[1])
      if (source.length > 50000) break
      sources.push(source)
      if (sources.length >= 12) break
    }
    if (!sources.length) return null
    const task = new Promise((resolve) => {
      let worker
      try {
        worker = new Worker(__filename, {
          workerData: sources,
          env: {},
          resourceLimits: { maxOldGenerationSizeMb: 96 },
        })
      } catch {
        resolve([])
        return
      }
      active++
      let finished = false
      function finish(data) {
        if (finished) return
        finished = true
        clearTimeout(timer)
        active--
        void worker.terminate()
        resolve(data)
      }
      const timer = setTimeout(() => finish([]), 2200)
      worker.once('message', finish)
      worker.once('error', () => finish([]))
      worker.once('exit', () => finish([]))
    })
    if (cache.size >= 24) cache.delete(cache.keys().next().value)
    cache.set(row.id, { version: row.updatedAt, task, expires: row.expiresAt })
    return task
  }
  return {
    get,
    forget(id) {
      cache.delete(id)
    },
    purge(now) {
      for (const [id, value] of cache) if (value.expires && value.expires <= now) cache.delete(id)
    },
  }
}
