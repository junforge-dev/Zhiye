declare global {
  interface Window {
    paperDiagramWorker?: Blob
  }
}

type Picture = { url: string; width: number; height: number }
let installed: Promise<Blob> | undefined
function loadEngine() {
  if (window.paperDiagramWorker) return Promise.resolve(window.paperDiagramWorker)
  return (installed ??= new Promise<Blob>((resolve, reject) => {
    const src = document.createElement('script')
    src.src = './diagrams.js'
    const fail = () => {
      installed = undefined
      reject(new Error('图表组件加载失败'))
    }
    src.onerror = fail
    src.onload = () => (window.paperDiagramWorker ? resolve(window.paperDiagramWorker) : fail())
    document.head.append(src)
  }))
}

// A bounded in-memory cache avoids re-layout on a prose edit. SVG output is
// always consumed as a static image, never inserted as markup into the reader.
const cache = new Map<string, Picture>()
let used = 0
function store(key: string, image: Picture) {
  const cost = key.length + image.url.length
  if (cost > 6000000 || cache.has(key)) return
  while (cache.size >= 48 || used + cost > 6000000) {
    const [name, old] = cache.entries().next().value!
    used -= name.length + old.url.length
    cache.delete(name)
  }
  used += cost
  cache.set(key, image)
}

// The caller renders one diagram at a time and cancels the entire session on
// navigation. A malformed diagram cannot occupy the reader or starve the queue.
export class DiagramEngine {
  private worker?: Worker
  private idle?: number
  private cancelled = false
  private cancelJob?: () => void

  dispose() {
    this.cancelled = true
    this.cancelJob?.()
    this.stop()
  }

  private stop() {
    clearTimeout(this.idle)
    this.worker?.terminate()
    this.worker = undefined
  }

  async draw(source: string, dark: boolean): Promise<Picture> {
    const key = (dark ? 'dark:' : 'light:') + source
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit
    }
    const script = await loadEngine()
    if (this.cancelled) throw new Error('已离开笔记')
    clearTimeout(this.idle)
    if (!this.worker) {
      const url = URL.createObjectURL(script)
      try {
        this.worker = new Worker(url)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    const worker = this.worker
    return new Promise((resolve, reject) => {
      const finish = () => {
        worker.onmessage = worker.onerror = null
        this.cancelJob = undefined
        clearTimeout(timer)
        this.idle = window.setTimeout(() => this.stop(), 45000)
      }
      const fail = (reason: string) => {
        finish()
        this.stop()
        reject(new Error(reason))
      }
      const timer = window.setTimeout(() => fail('绘图超时'), 6500)
      this.cancelJob = () => fail('已离开笔记')
      worker.onerror = () => fail('图表组件无法启动')
      worker.onmessage = ({ data }: MessageEvent<Picture & { error?: string }>) => {
        finish()
        if (data.error) return reject(new Error(data.error))
        store(key, data)
        resolve(data)
      }
      worker.postMessage({ source, dark })
    })
  }
}
