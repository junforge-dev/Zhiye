import CryptoKit
import Foundation

/// Store small, opaque UTF-8 JSON snapshots outside the note library. A stable key
/// scopes relative paths to their folder, independently of the WebView session.
struct ReadingStore {
  private let directory: URL
  let file: URL
  static let limit = 1_048_576

  init(support: URL, root: URL) {
    let key = SHA256.hash(data: Data(root.path.precomposedStringWithCanonicalMapping.utf8))
      .map { String(format: "%02x", $0) }.joined()
    directory = support.appendingPathComponent("Reading", isDirectory: true)
    file = directory.appendingPathComponent(key + ".json")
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
  /// Never load hidden notes, HTML or attachments. Search in short batches so
  /// the UI can abandon a superseded query without waiting for a whole scan.
  func search(_ query: String, paths: [String], visible: Set<String>) throws -> [String: Any] {
    guard !query.isEmpty, query.utf16.count <= 128, paths.count <= 48
    else { throw ReaderError.message("搜索词或查询范围过长") }
    var hits: [[String: String]] = []
    var processed = 0, skipped = 0
    let start = ProcessInfo.processInfo.systemUptime
    for path in paths {
      if processed > 0 && ProcessInfo.processInfo.systemUptime - start > 0.08 { break }
      processed += 1
      guard visible.contains(path), !documentTypes.contains((path as NSString).pathExtension.lowercased())
      else { continue }
      autoreleasepool {
        guard let text = try? read(path) else { skipped += 1; return }
        guard let range = text.range(of: query, options: [.caseInsensitive, .literal]) else { return }
        let left = text.index(range.lowerBound, offsetBy: -24, limitedBy: text.startIndex) ?? text.startIndex
        let right = text.index(range.upperBound, offsetBy: 56, limitedBy: text.endIndex) ?? text.endIndex
        hits.append(["path": path, "before": String(text[left..<range.lowerBound]),
          "match": String(text[range]), "after": String(text[range.upperBound..<right])])
      }
    }
    return ["hits": hits, "processed": processed, "skipped": skipped]
  }
}
