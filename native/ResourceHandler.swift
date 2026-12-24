import UniformTypeIdentifiers
import WebKit

final class ResourceHandler: NSObject, WKURLSchemeHandler {
  var library: Library?
  // Only reload a web note when one of the local files it requested changes.
  // This set is confined to the main queue and reset on navigation.
  private var webPage: String?
  private var loadedPage: (path: String, query: String)?
  func loaded(_ path: String, version: Int) -> Bool {
    loadedPage?.path == path && loadedPage?.query == "v=\(version)"
  }
  private var dependencies = Set<String>()
  func resetPage() {
    webPage = nil
    loadedPage = nil
    dependencies.removeAll(keepingCapacity: true)
  }
  func affectedPage(_ paths: [String]) -> String? {
    guard let webPage, paths.contains(where: { dependencies.contains($0.lowercased()) }) else {
      return nil
    }
    return webPage
  }

  private var active = Set<ObjectIdentifier>()
  private let io = DispatchQueue(
    label: "local.zhiye.resources", qos: .userInitiated, attributes: .concurrent)

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
    active.remove(ObjectIdentifier(task))
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let lib = library, let url = task.request.url, url.host == lib.id else {
      task.didFailWithError(URLError(.fileDoesNotExist))
      return
    }
    let path = String(url.path.dropFirst())
    if documentTypes.contains(url.pathExtension.lowercased()) {
      resetPage()
      webPage = path
    } else if webPage != nil {
      dependencies.insert(path.lowercased())
    }
    let token = ObjectIdentifier(task)
    active.insert(token)
    io.async {
      let result = Result { () throws -> (HTTPURLResponse, Data) in
        let file = try lib.resolve(path, notesOnly: false)
        let ext = file.pathExtension.lowercased()
        var mime = UTType(filenameExtension: ext)?.preferredMIMEType ?? ""
        var headers = [
          "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        ]
        let data: Data
        if documentTypes.contains(ext) {
          mime = "text/html; charset=utf-8"
          let policy =
            "default-src 'none'; style-src 'unsafe-inline' paperres: data:; img-src paperres: data: blob:; font-src paperres: data:; media-src paperres: data: blob:; script-src 'unsafe-inline' paperres:; connect-src 'none'; base-uri 'none'; form-action 'none'"
          headers["Content-Security-Policy"] = policy
          data = Data(try lib.read(path).utf8)
        } else {
          if ext == "css" { mime = "text/css" }
          if ["js", "mjs"].contains(ext) { mime = "text/javascript" }
          if ext == "woff2" { mime = "font/woff2" }
          if ext == "woff" { mime = "font/woff" }
          guard
            ["image/", "audio/", "video/", "font/"].contains(where: { mime.hasPrefix($0) })
              || ["text/css", "text/javascript"].contains(mime),
            (try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0) <= 100 * 1024 * 1024
          else {
            throw URLError(.unsupportedURL)
          }
          data = try Data(contentsOf: file, options: [.mappedIfSafe])
        }
        headers["Content-Type"] = mime
        headers["Content-Length"] = String(data.count)
        guard
          let response = HTTPURLResponse(
            url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)
        else {
          throw URLError(.badServerResponse)
        }
        return (response, data)
      }
      DispatchQueue.main.async {
        guard self.active.remove(token) != nil else { return }
        switch result {
        case .success(let (response, data)):
          // The same iframe load event also fires for the fallback error page.
          // Only a successful document response counts as an actual refresh.
          if documentTypes.contains(url.pathExtension.lowercased()), let query = url.query {
            self.loadedPage = (path, query)
          }
          task.didReceive(response)
          task.didReceive(data)
          task.didFinish()
        case .failure(let e):
          guard documentTypes.contains(url.pathExtension.lowercased()) else {
            task.didFailWithError(e)
            return
          }
          let explanation = (e as? ReaderError)?.errorDescription ?? "请在访达中检查文件是否存在，并确认有读取权限。"
          let message = """
            <!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>无法预览</title>
            <body style="font:16px/1.7 -apple-system,sans-serif;text-align:center;padding:15vh 8%;color:#4c5262">
            <h2 style="color:#171923">无法预览这个网页</h2><p>\(explanation)</p></body></html>
            """
          let content = Data(message.utf8)
          task.didReceive(
            URLResponse(
              url: url, mimeType: "text/html", expectedContentLength: content.count,
              textEncodingName: "utf-8"))
          task.didReceive(content)
          task.didFinish()
        }
      }
    }
  }
}
