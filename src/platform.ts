// Only the packaged top-level WebView2 page has this origin. Documents use
// a separate, per-library origin and never receive the native bridge.
type Message = {
  request?: number
  result?: unknown
  error?: string
  event?: string
  value?: string
}
type WebView = {
  postMessage(message: Record<string, unknown>): void
  addEventListener(name: 'message', listener: (event: MessageEvent<Message>) => void): void
}
const host =
  typeof window !== 'undefined' &&
  window.top === window &&
  window.location.origin === 'https://app.zhiye.invalid'
    ? (window as Window & { chrome?: { webview?: WebView } }).chrome?.webview
    : undefined
export const windows = Boolean(host)
export const revealLabel = windows ? '在资源管理器中显示' : '在访达中显示'
export const shortcut = (key: string) => (windows ? 'Ctrl+' : '⌘ ') + key
export const shiftShortcut = (key: string) => (windows ? 'Ctrl+Shift+' : '⇧ ⌘ ') + key
const pending = new Map<number, { resolve(value: unknown): void; reject(reason: Error): void }>()
let serial = 0

if (host) {
  window.paperInlineDemos = true
  window.paperAnnotations = true
  window.paperReviews = true
  document.documentElement.dataset.platform = 'windows'
  host.addEventListener('message', ({ data }) => {
    if (data.event) {
      window.paperEvent?.(data.event, data.value)
      return
    }
    if (data.request === undefined) return
    const callback = pending.get(data.request)
    if (!callback) return
    pending.delete(data.request)
    if (data.error) callback.reject(new Error(data.error))
    else callback.resolve(data.result)
  })
}

export function postWindows(action: string, params: Record<string, unknown>) {
  return new Promise<unknown>((resolve, reject) => {
    if (!host) throw new Error('未连接到纸页')
    const request = ++serial
    pending.set(request, { resolve, reject })
    try {
      host.postMessage({ ...params, action, request })
    } catch (error) {
      pending.delete(request)
      reject(error)
    }
  })
}
