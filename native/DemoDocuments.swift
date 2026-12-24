import Foundation
import WebKit

// A one-use, in-memory document per run. This scheme has no mapping to the
// library or file system. Only the top-level reader can request a new document.
final class DemoDocuments: NSObject, WKURLSchemeHandler {
  static let scheme = "paperdemo"
  private var pending: [URL: Data] = [:]
  private static let policy = [
    "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
    "img-src data: blob:", "font-src data:", "media-src data: blob:",
    "frame-src 'none'", "object-src 'none'", "worker-src 'none'",
    "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
  ].joined(separator: "; ")

  func stage(_ html: String) -> String {
    let token = UUID().uuidString.lowercased()
    let url = URL(string: "\(Self.scheme)://\(token)/index.html")!
    pending[url] = Data(html.utf8)
    // A card could be stopped or removed before the WebView asks for the body.
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
      self?.pending[url] = nil
    }
    return url.absoluteString
  }

  func reset() { pending.removeAll() }
  func contains(_ url: URL) -> Bool { pending[url] != nil }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, task.request.httpMethod == "GET",
      let bytes = pending.removeValue(forKey: url),
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1",
        headerFields: [
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": Self.policy,
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        ])
    else {
      task.didFailWithError(URLError(.resourceUnavailable))
      return
    }
    task.didReceive(response)
    task.didReceive(bytes)
    task.didFinish()
  }

  // All responses complete synchronously.
  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
