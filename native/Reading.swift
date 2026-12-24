import CryptoKit
import Foundation

/// Store small, opaque UTF-8 JSON snapshots outside the note library. A stable key
/// scopes relative paths to their folder, independently of the WebView session.
struct ReadingStore {
  private let directory: URL
  let file: URL
  static let limit = 1_048_576

  static func libraryKey(_ root: URL) -> String {
    SHA256.hash(data: Data(root.path.precomposedStringWithCanonicalMapping.utf8))
      .map { String(format: "%02x", $0) }.joined()
  }

  init(support: URL, root: URL) {
    self.init(support: support, key: ReadingStore.libraryKey(root))
  }

  init(support: URL, key: String) {
    precondition(Self.isLibraryKey(key))
    directory = support.appendingPathComponent("Reading", isDirectory: true)
    file = directory.appendingPathComponent(key + ".json")
  }

  static func isLibraryKey(_ key: String) -> Bool {
    key.utf8.count == 64
      && key.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
  }

  func load() -> String {
    guard let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
      size <= Self.limit, let text = try? String(contentsOf: file, encoding: .utf8)
    else { return "" }
    return text
  }

  func save(_ text: String) throws {
    guard text.utf8.count <= Self.limit else { throw ReaderError.message("阅读记录已达容量上限") }
    try fm.createDirectory(at: directory, withIntermediateDirectories: true)
    try Data(text.utf8).write(to: file, options: .atomic)
  }
}

extension Library {
  // Omit legacy spans in the search index text only. Searches can still
  // cross an old span boundary without exposing tag names in the result.
  private static let locator = try! NSRegularExpression(
    pattern: #"(<span id="zy-[a-f0-9]{32}">)|<span\b[^<>\r\n]*>|</span>"#)

  static func searchable(_ source: String) -> String {
    guard source.contains("<span id=\"zy-") else { return source }
    let text = source as NSString
    var spans = [Bool]()
    var start = 0
    var result = ""
    locator.enumerateMatches(in: source, range: NSRange(location: 0, length: text.length)) {
      match, _, _ in
      guard let match else { return }
      let range = match.range
      let tag = text.substring(with: range)
      if tag == "</span>" {
        guard spans.popLast() == true else { return }
      } else {
        let locator = match.range(at: 1).location != NSNotFound
        spans.append(locator)
        guard locator else { return }
      }
      result += text.substring(with: NSRange(location: start, length: range.location - start))
      start = NSMaxRange(range)
    }
    return start == 0 ? source : result + text.substring(from: start)
  }

  /// Never load hidden notes, HTML or attachments. Search in short batches so
  /// the UI can abandon a superseded query without waiting for a whole scan.
  func search(_ query: String, paths: [String], visible: Set<String>) throws -> [String: Any] {
    guard !query.isEmpty, query.utf16.count <= 128, paths.count <= 48
    else { throw ReaderError.message("搜索词或查询范围过长") }
    var hits: [[String: String]] = []
    var processed = 0
    var skipped = 0
    let start = ProcessInfo.processInfo.systemUptime
    for path in paths {
      if processed > 0 && ProcessInfo.processInfo.systemUptime - start > 0.08 { break }
      processed += 1
      guard visible.contains(path),
        !documentTypes.contains((path as NSString).pathExtension.lowercased())
      else { continue }
      autoreleasepool {
        guard let raw = try? read(path) else {
          skipped += 1
          return
        }
        let text = Self.searchable(raw)
        guard let range = text.range(of: query, options: [.caseInsensitive, .literal]) else {
          return
        }
        let left =
          text.index(range.lowerBound, offsetBy: -24, limitedBy: text.startIndex) ?? text.startIndex
        let right =
          text.index(range.upperBound, offsetBy: 56, limitedBy: text.endIndex) ?? text.endIndex
        hits.append([
          "path": path, "before": String(text[left..<range.lowerBound]),
          "match": String(text[range]), "after": String(text[range.upperBound..<right]),
        ])
      }
    }
    return ["hits": hits, "processed": processed, "skipped": skipped]
  }
}
