// Same protocol as the desktop worker. On HTTPS the browser can load it
// directly by URL. No dynamic code loader, inline scripts or blob workers.
const cache = new Map()
const key = (source, dark) => (dark ? 'dark:' : 'light:') + source
for (const el of document.querySelectorAll('pre.zy-mermaid[data-views]')) {
  try {
    for (const pic of JSON.parse(el.dataset.views)) {
      if (pic.url?.startsWith('data:image/svg+xml;') && pic.width > 0 && pic.height > 0)
        cache.set(key(pic.source, pic.dark), pic)
    }
  } catch {
    /* A missing or outdated picture is drawn in the browser. */
  }
  el.removeAttribute('data-views')
}
export class DiagramEngine {
  dispose() {
    this.cancel?.()
    this.worker?.terminate()
    this.worker = null
  }
  draw(source, dark) {
    const hit = cache.get(key(source, dark))
    if (hit) return Promise.resolve(hit)
    this.worker ??= new Worker('/zhiye-ui/reader/mermaid-worker.js')
    const worker = this.worker
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        worker.onmessage = worker.onerror = null
        this.cancel = null
      }
      const fail = (message) => {
        done()
        this.dispose()
        reject(new Error(message))
      }
      const timer = setTimeout(() => fail('绘图超时'), 20000)
      this.cancel = () => fail('已离开文稿')
      worker.onerror = () => fail('图表组件加载失败')
      worker.onmessage = ({ data }) => {
        if (data.error || !data.url?.startsWith('data:image/svg+xml;'))
          return fail(data.error || '图表异常')
        done()
        if (cache.size < 64 && data.url.length < 250000) cache.set(key(source, dark), data)
        resolve(data)
      }
      worker.postMessage({ source, dark })
    })
  }
}
