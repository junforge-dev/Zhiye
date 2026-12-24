// Same protocol as the desktop worker. On HTTPS the browser can load it
// directly by URL. No dynamic code loader, inline scripts or blob workers.
export class DiagramEngine {
  dispose() {
    this.cancel?.()
    this.worker?.terminate()
    this.worker = null
  }
  draw(source, dark) {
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
        resolve(data)
      }
      worker.postMessage({ source, dark })
    })
  }
}
