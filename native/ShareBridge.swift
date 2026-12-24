import AppKit
import CoreImage
import CryptoKit
import ImageIO
import Security

private let defaultOrigin = "https://sync.zhaolin.online"
private let originKey = "shareBaseURL"
private let mib = 1024 * 1024
private typealias Fields = [String: Any]

private func fail(_ text: String) -> ReaderError { .message(text) }

private func origin(_ input: String) throws -> String {
  let text = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
  guard let u = URLComponents(string: text), let host = u.host, !host.isEmpty,
    host.range(of: #"^[a-z0-9.-]+$"#, options: .regularExpression) != nil,
    u.user == nil, u.password == nil, u.query == nil, u.fragment == nil,
    u.path.isEmpty || u.path == "/", (1...65535).contains(u.port ?? 443),
    u.scheme == "https"
      || (u.scheme == "http" && u.port == 18765 && ["localhost", "127.0.0.1"].contains(host))
  else { throw fail("请输入 HTTPS 服务地址，不包含路径、账号或查询参数。") }
  return "\(u.scheme!)://\(host)" + (u.port.map { ":\($0)" } ?? "")
}

// Only the native publisher reads the credential. A change of origin never forwards it.
private enum ShareCredentials {
  static func query(_ base: String) -> Fields {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "local.zhiye.paperreader.share", kSecAttrAccount as String: base,
    ]
  }
  static func token(_ base: String) throws -> String {
    var q = query(base)
    q[kSecReturnData as String] = true
    var value: CFTypeRef?
    let status = SecItemCopyMatching(q as CFDictionary, &value)
    guard status == errSecSuccess, let data = value as? Data,
      let token = String(data: data, encoding: .utf8)
    else { throw fail(status == errSecItemNotFound ? "请先在分享设置中填写发布令牌。" : "未能读取钥匙串，请允许纸页访问发布令牌。") }
    return token
  }
  static func save(_ value: String, base: String) throws {
    var q = query(base)
    let status: OSStatus
    if value.isEmpty {
      status = SecItemDelete(q as CFDictionary)
      if status == errSecItemNotFound { return }
    } else {
      guard value.utf8.count <= 4096, value.utf8.allSatisfy({ $0 > 32 && $0 < 127 })
      else { throw fail("令牌不能包含空格、换行或非 ASCII 字符。") }
      let changes = [kSecValueData as String: Data(value.utf8)]
      let update = SecItemUpdate(q as CFDictionary, changes as CFDictionary)
      if update == errSecItemNotFound {
        q.merge(changes) { _, new in new }
        status = SecItemAdd(q as CFDictionary, nil)
      } else {
        status = update
      }
    }
    if status != errSecSuccess { throw fail("未能修改钥匙串，请检查访问权限。") }
  }
}

// Decode pixels and create a new file. Never copy original metadata, extra frames or filenames.
private struct ShareImage {
  let name: String
  let bytes: Data
  init?(vector: String, index: Int) {
    guard vector.hasPrefix("<svg "), vector.utf8.count <= 8 * mib else { return nil }
    name = "image-\(index+1).svg"
    bytes = Data(vector.utf8)
  }
  init?(_ url: URL, index: Int) {
    guard ["jpg", "jpeg", "png", "gif", "webp"].contains(url.pathExtension.lowercased()),
      let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 8 * mib,
      let raw = try? Data(contentsOf: url), raw.count <= 8 * mib,
      let source = CGImageSourceCreateWithData(raw as CFData, nil),
      let type = CGImageSourceGetType(source) as String?,
      ["public.png", "public.jpeg", "com.compuserve.gif", "org.webmproject.webp"].contains(type),
      let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? Fields,
      let width = props[kCGImagePropertyPixelWidth as String] as? Int,
      let height = props[kCGImagePropertyPixelHeight as String] as? Int,
      width > 0, height > 0, width <= 40_000_000 / height
    else { return nil }
    func encode(_ limit: Int, jpeg: Bool) -> Data? {
      let options: Fields = [
        kCGImageSourceCreateThumbnailFromImageAlways as String: true,
        kCGImageSourceCreateThumbnailWithTransform as String: true,
        kCGImageSourceThumbnailMaxPixelSize as String: min(limit, max(width, height)),
      ]
      let out = NSMutableData()
      guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
        let destination = CGImageDestinationCreateWithData(
          out, (jpeg ? "public.jpeg" : "public.png") as CFString, 1, nil)
      else { return nil }
      CGImageDestinationAddImage(
        destination, image, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
      return CGImageDestinationFinalize(destination) ? out as Data : nil
    }
    let jpeg = type == "public.jpeg"
    guard let data = encode(4096, jpeg: jpeg), data.count <= 8 * mib
    else { return nil }
    bytes = data
    name = "image-\(index+1)." + (jpeg ? "jpg" : "png")
  }
}

private final class NoShareRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

final class ShareBridge {
  private let queue = DispatchQueue(label: "local.zhiye.share", qos: .userInitiated)
  private let prefs = UserDefaults.standard
  private var prepared: (ticket: String, note: String, images: [ShareImage])?
  private let session: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.urlCache = nil
    c.httpCookieStorage = nil
    c.urlCredentialStorage = nil
    c.timeoutIntervalForRequest = 25
    c.timeoutIntervalForResource = 90
    return URLSession(configuration: c, delegate: NoShareRedirects(), delegateQueue: nil)
  }()
  private func mapping(_ base: String) -> String { "shareLinks." + hash(base) }
  private func hash(_ input: String) -> String {
    SHA256.hash(data: Data(input.utf8)).map { String(format: "%02x", $0) }.joined()
  }
  private func qr(_ value: String) throws -> String {
    guard value.utf8.count < 2048, let f = CIFilter(name: "CIQRCodeGenerator") else {
      throw fail("链接过长")
    }
    f.setValue(Data(value.utf8), forKey: "inputMessage")
    f.setValue("M", forKey: "inputCorrectionLevel")
    guard let image = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
      let png = CIContext().pngRepresentation(
        of: image, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
    else { throw fail("无法生成二维码") }
    return "data:image/png;base64," + png.base64EncodedString()
  }

  func handle(
    _ fields: [String: Any], library: Library, path: String,
    reply: @escaping (Any?, String?) -> Void
  ) {
    queue.async { [self] in
      let finish: (Any?, String?) -> Void = { result, error in
        DispatchQueue.main.async { reply(result, error) }
      }
      do {
        let base = try origin(prefs.string(forKey: originKey) ?? defaultOrigin)
        let note = hash(library.root.path + "\0" + path)
        let op = fields["op"] as? String ?? ""
        let linkKey = mapping(base)
        let links = prefs.dictionary(forKey: linkKey) ?? [:]
        switch op {
        case "info":
          var link = links[note] as? Fields
          if let date = link?["expiresAt"] as? String {
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let expiry = iso.date(from: date) ?? ISO8601DateFormatter().date(from: date),
              expiry <= Date()
            {
              var rest = links
              rest.removeValue(forKey: note)
              prefs.set(rest, forKey: linkKey)
              link = nil
            }
          }
          var info: Fields = ["base": base]
          info["link"] = link
          finish(info, nil)
        case "settings":
          let next = try origin(fields["base"] as? String ?? "")
          let value = (fields["token"] as? String ?? "").trimmingCharacters(
            in: .whitespacesAndNewlines)
          if !value.isEmpty || fields["clear"] as? Bool == true {
            try ShareCredentials.save(value, base: next)
          }
          prefs.set(next, forKey: originKey)
          finish(true, nil)
        case "qr":
          finish(try qr(fields["url"] as? String ?? ""), nil)
        case "release":
          if fields["ticket"] as? String == prepared?.ticket { prepared = nil }
          finish(true, nil)
        case "vector":
          // Only the local UI sees the original SVG, as inert text.
          guard let src = fields["image"] as? String,
            let file = try? library.resolve(src, notesOnly: false),
            file.pathExtension.lowercased() == "svg",
            let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 8 * mib,
            let data = try? Data(contentsOf: file), data.count <= 8 * mib,
            let text = String(data: data, encoding: .utf8)
          else { throw fail("无法读取 SVG 图片。") }
          finish(text, nil)
        case "images":
          prepared = nil
          guard let paths = fields["images"] as? [String], paths.count <= 120 else {
            throw fail("单篇最多处理 120 张图片，请精简后重试。")
          }
          var total = 0
          var images = [ShareImage]()
          let vectors = fields["vectors"] as? [String: String] ?? [:]
          var names = [Any]()
          for (index, src) in paths.enumerated() {
            let image: ShareImage? = autoreleasepool {
              guard let file = try? library.resolve(src, notesOnly: false) else { return nil }
              if file.pathExtension.lowercased() == "svg" {
                guard let vector = vectors[String(index)] else { return nil }
                return ShareImage(vector: vector, index: index)
              }
              return ShareImage(file, index: index)
            }
            guard let image else {
              names.append(NSNull())
              continue
            }
            total += image.bytes.count
            guard total <= 24 * mib else { throw fail("图片合计过大，请压缩后再分享。") }
            names.append(image.name)
            images.append(image)
          }
          let ticket = UUID().uuidString
          prepared = (ticket, note, images)
          finish(["ticket": ticket, "items": names], nil)
        case "list", "delete", "create", "update":
          guard fields["base"] as? String == base else { throw fail("分享服务已更改，请重新打开面板。") }
          let id = fields["shareId"] as? String ?? ""
          let current = links[note] as? Fields
          if op == "update" && current?["id"] as? String != id || op == "create" && current != nil {
            throw fail("分享状态已变更，请重新打开面板。")
          }
          var endpoint = base + "/api/shares"
          if op == "delete" || op == "update" {
            guard validID(id) else { throw fail("链接无效") }
            endpoint += "/" + id
          }
          guard let url = URL(string: endpoint) else { throw fail("地址无效") }
          var request = URLRequest(url: url)
          request.httpMethod =
            ["list": "GET", "delete": "DELETE", "create": "POST", "update": "PUT"][op]
          let token = try ShareCredentials.token(base)
          request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
          if op == "create" || op == "update" {
            guard let set = prepared, set.note == note, fields["ticket"] as? String == set.ticket,
              let title = fields["title"] as? String, !title.isEmpty, title.count <= 120,
              let html = fields["html"] as? String, !html.isEmpty,
              let days = fields["days"] as? Int, [0, 1, 7, 30].contains(days)
            else { throw fail("请重新读取本篇笔记。") }
            let interactive = fields["interactive"] as? Bool == true
            let standalone = documentTypes.contains((path as NSString).pathExtension.lowercased())
            let hasDemo = html.contains(#"<pre class="zy-demo">"#)
              || html.contains(#"<pre class="zy-demo" data-title=""#)
            let hasDocument = html.contains(#"<pre class="zy-html">"#)
            guard interactive == (hasDemo || hasDocument),
              !hasDocument || (standalone && !hasDemo),
              !hasDemo || !standalone, html.utf8.count <= 4 * mib
            else { throw fail("请重新核对交互选项，分享正文不能超过 4 MB。") }
            let assets = hasDocument ? [] : set.images
            var payload: Fields = [
              "html": html, "title": title, "expiresInDays": days,
              "assets": assets.map {
                ["name": $0.name, "data": $0.bytes.base64EncodedString()]
              },
            ]
            if interactive { payload["interactive"] = true }
            if let password = fields["password"] as? String { payload["password"] = password }
            let data = try JSONSerialization.data(
              withJSONObject: payload, options: .withoutEscapingSlashes)
            guard data.count <= 32 * mib else { throw fail("正文和图片合计超过 32 MB，请精简后重试。") }
            request.httpBody = data
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
          }
          session.dataTask(with: request) { data, response, error in
            self.queue.async {
              do {
                guard let response = response as? HTTPURLResponse, error == nil else {
                  throw fail("连接失败，请检查网络、服务地址和证书。可先刷新列表核对发布结果。")
                }
                guard (200...299).contains(response.statusCode) else {
                  switch response.statusCode {
                  case 401, 403: throw fail("发布令牌无效，请检查分享设置。")
                  case 404, 410: throw fail("链接不存在或已失效，请刷新已分享列表。")
                  case 413: throw fail("分享内容过大，请精简后重试。")
                  case 429: throw fail("操作过于频繁，请稍后再试。")
                  default: throw fail("服务未完成请求（\(response.statusCode)），请检查内容和设置。")
                  }
                }
                guard let data, data.count < 8 * mib,
                  let json = try JSONSerialization.jsonObject(with: data) as? Fields
                else { throw fail("服务返回的数据无效。") }
                var saved = self.prefs.dictionary(forKey: linkKey) as? [String: Fields] ?? [:]
                let result: Any
                if op == "list" {
                  guard let rows = json["shares"] as? [Fields] else { throw fail("无法读取列表。") }
                  let entries = try rows.map { try self.entry($0, base: base) }
                  var byID = [String: Fields]()
                  for item in entries { byID[item["id"] as! String] = item }
                  saved = saved.compactMapValues { old in
                    guard var next = byID[old["id"] as? String ?? ""] else { return nil }
                    next["days"] = old["days"]
                    return next
                  }
                  result = entries
                } else if op == "delete" {
                  guard json["ok"] as? Bool == true else { throw fail("未能撤销链接") }
                  saved = saved.filter { $0.value["id"] as? String != id }
                  result = true
                } else {
                  var item = try self.entry(json, base: base)
                  guard op == "create" || item["id"] as? String == id else {
                    throw fail("服务返回的链接不一致。")
                  }
                  item["days"] = fields["days"]
                  saved[note] = item
                  result = item
                }
                self.prefs.set(saved, forKey: linkKey)
                finish(result, nil)
              } catch {
                finish(nil, (error as? ReaderError)?.localizedDescription ?? "无法识别分享服务的响应。")
              }
            }
          }.resume()
        default: throw fail("未知分享操作")
        }
      } catch { finish(nil, (error as? ReaderError)?.localizedDescription ?? "准备分享失败。") }
    }
  }

  private func validID(_ id: String) -> Bool {
    id.range(of: #"^[A-Za-z0-9_-]{1,128}$"#, options: .regularExpression) != nil
  }
  private func entry(_ raw: Fields, base: String) throws -> Fields {
    guard let id = raw["id"] as? String, validID(id), let url = raw["url"] as? String,
      [base + "/s/" + id, base + "/s/" + id + "/"].contains(url),
      let title = raw["title"] as? String, let updated = raw["updatedAt"] as? String,
      let locked = raw["hasPassword"] as? Bool
    else { throw fail("返回的分享链接与服务地址不匹配。") }
    var result: Fields = [
      "id": id, "url": url, "title": title, "updatedAt": updated, "hasPassword": locked,
    ]
    if let expires = raw["expiresAt"] as? String { result["expiresAt"] = expires }
    return result
  }
}
