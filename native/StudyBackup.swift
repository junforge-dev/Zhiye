import Foundation
import UniformTypeIdentifiers

// A portable snapshot contains only reader metadata, excerpts and study records.
// Original notes, HTML permissions, file URLs and attachment bytes stay outside.
private let invalidBackup = ReaderError.message("无法识别这份学习数据，请选择纸页导出的完整备份。")

private func readLocal(_ url: URL, limit: Int) throws -> Data {
  let info = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
  guard info.isRegularFile == true, info.isSymbolicLink != true,
    let bytes = info.fileSize, bytes <= limit
  else { throw invalidBackup }
  let data = try Data(contentsOf: url, options: .mappedIfSafe)
  guard data.count <= limit else { throw invalidBackup }
  return data
}

struct StudyReading: Codable, Equatable {
  struct Entry: Codable, Equatable {
    struct Place: Codable, Equatable {
      let index: Int
      let top: Int
      let fingerprint: String
    }
    let path: String
    var position: Int?
    var place: Place?
  }
  var favorites: [String] = []
  var recent: [Entry] = []

  func json() throws -> String {
    func valid(_ path: String) -> Bool {
      path.utf16.count <= 4096 && Library.allowsPath(path, resource: false)
        && noteTypes.contains((path as NSString).pathExtension.lowercased())
    }
    guard favorites.count <= 1000, recent.count <= 100,
      Set(favorites).count == favorites.count, Set(recent.map(\.path)).count == recent.count,
      favorites.allSatisfy(valid)
    else { throw invalidBackup }
    for visit in recent {
      guard valid(visit.path), (0...1_000_000_000).contains(visit.position ?? 0) else {
        throw invalidBackup
      }
      if let p = visit.place {
        guard (0...10_000_000).contains(p.index), (-100_000_000...1_000_000).contains(p.top),
          p.fingerprint.range(of: #"^[a-z0-9]{1,14}\z"#, options: .regularExpression) != nil
        else { throw invalidBackup }
      }
    }
    let data = try JSONEncoder().encode(self)
    guard data.count <= ReadingStore.limit else { throw ReaderError.message("阅读记录超出容量，已保留原记录。") }
    return String(decoding: data, as: UTF8.self)
  }

  static func load(_ store: ReadingStore) throws -> Self {
    do {
      let result = try JSONDecoder().decode(
        Self.self, from: readLocal(store.file, limit: ReadingStore.limit))
      _ = try result.json()
      return result
    } catch let error as CocoaError
      where error.code == .fileNoSuchFile || error.code == .fileReadNoSuchFile
    {
      return Self()
    }
  }

  func adding(_ other: Self) throws -> Self {
    var result = self
    let favorites = Set(favorites)
    let extra = other.favorites.filter { !favorites.contains($0) }
    guard result.favorites.count + extra.count <= 1000 else {
      throw ReaderError.message("合并后收藏超过 1,000 篇。请先整理收藏，再重试。")
    }
    result.favorites += extra
    let local = Dictionary(uniqueKeysWithValues: recent.enumerated().map { ($1.path, $0) })
    for item in other.recent {
      if let i = local[item.path] {
        // The first automatic visit when opening a moved folder has no saved position.
        if (recent[i].position ?? 0) == 0 && recent[i].place == nil && (item.position ?? 0) > 0 {
          result.recent[i] = item
        }
      } else if result.recent.count < 100 {
        result.recent.append(item)
      }
    }
    return result
  }
}

struct StudySnapshot: Codable, Equatable {
  let library: String
  var marks: [[String: String]]
  var reading: StudyReading
  var reviews: ReviewData

  func validate() throws {
    guard ReadingStore.isLibraryKey(library) else { throw invalidBackup }
    try AnnotationStore.validateSnapshot(marks)
    _ = try reading.json()
    if reviews != .empty { _ = try ReviewData.decode(Data(try reviews.json().utf8)) }
  }

  var paths: Set<String> {
    Set(
      marks.compactMap { $0["path"] } + reading.favorites + reading.recent.map(\.path)
        + reviews.items.compactMap { $0.link?.library == library ? $0.link?.path : nil })
  }

  // Expanding marks by their validated unique ID lets a local edit win over
  // an older backup, even if the quote or the original path has changed.
  func markIndex() throws -> [String: [String: String]] {
    var result = [String: [String: String]]()
    for row in marks {
      let item = try Annotation.decode(row["item"] ?? "")
      guard result[item.id] == nil else { throw invalidBackup }
      result[item.id] = row
    }
    return result
  }
}

struct StudyFile: Codable {
  let format: String
  let name: String
  let snapshot: StudySnapshot
  private static let kind = "zhiye.study/1"
  // On a clean Mac the system infers a dynamic data type from the suffix.
  // Requiring conformance to JSON here makes our own export unselectable.
  static let contentType = UTType(filenameExtension: "zhiyedata")!
  static let limit = 128 * 1024 * 1024

  init(name: String, snapshot: StudySnapshot) {
    self.format = Self.kind
    self.name = name
    self.snapshot = snapshot
  }

  static func read(_ url: URL) throws -> Self {
    let file = try readLocal(url, limit: limit)
    guard let backup = try? JSONDecoder().decode(Self.self, from: file),
      backup.format == kind, backup.name.count <= 255,
      !backup.name.contains("/"), backup.name.rangeOfCharacter(from: .controlCharacters) == nil
    else { throw invalidBackup }
    try backup.snapshot.validate()
    return backup
  }

  func write(to url: URL) throws {
    guard url.pathExtension.lowercased() == "zhiyedata" else {
      throw ReaderError.message("请使用 .zhiyedata 文件名保存学习数据。")
    }
    try snapshot.validate()
    let data = try JSONEncoder().encode(self)
    guard data.count <= Self.limit else { throw ReaderError.message("学习数据超过 128 MB，无法导出。") }
    try data.write(to: url, options: .atomic)
    try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
  }
}

struct StudyPlan: Codable {
  let before: StudySnapshot
  let after: StudySnapshot
  let redirected: Int
  let missing: Int
  let skippedRecent: Int
  var changed: Bool { before != after }
  var newMarks: Int { after.marks.count - before.marks.count }
  var newReviews: Int { after.reviews.items.count - before.reviews.items.count }
  var newFavorites: Int { after.reading.favorites.count - before.reading.favorites.count }
  var newRecent: Int { after.reading.recent.filter { !before.reading.recent.contains($0) }.count }

  static func merging(_ source: StudySnapshot, into current: StudySnapshot, visible: Set<String>)
    throws -> Self
  {
    try source.validate()
    try current.validate()
    var result = current
    var marks = try current.markIndex()
    for (id, row) in try source.markIndex() where marks[id] == nil {
      marks[id] = row
    }
    result.marks = marks.keys.sorted().compactMap { marks[$0] }
    result.reading = try current.reading.adding(source.reading)
    var items = current.reviews.items
    let existing = Set(items.map(\.id))
    items += source.reviews.items.filter { !existing.contains($0.id) }
    var redirected = 0
    if source.library != current.library {
      let incoming = Dictionary(uniqueKeysWithValues: source.reviews.items.map { ($0.id, $0) })
      for i in items.indices {
        // A later reassignment on this Mac takes precedence over an older
        // backup, even when both links belong to the same former library.
        guard let link = items[i].link, link.library == source.library,
          incoming[items[i].id]?.link == link
        else { continue }
        items[i].link = ReviewData.Link(library: current.library, path: link.path)
        redirected += 1
      }
    }
    // Reminder preferences and ratings on this Mac take priority. A backup
    // cannot silently enable notifications on a second machine.
    if items != current.reviews.items {
      result.reviews = ReviewData(
        version: 1, revision: UUID().uuidString, items: items,
        reminder: current.reviews.reminder)
    }
    try result.validate()
    let recent = Set(result.reading.recent.map(\.path))
    return Self(
      before: current, after: result, redirected: redirected,
      missing: source.paths.subtracting(visible).count,
      skippedRecent: source.reading.recent.filter { !recent.contains($0.path) }.count)
  }
}
