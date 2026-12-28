import Foundation

// Review records are shared by all libraries. Only these fields can reach disk.
// An optional whole-file reference uses a library digest and a relative path.
// It is never dereferenced by the store or used to determine review timing.
struct ReviewData: Codable, Equatable {
  struct Link: Codable, Equatable {
    let library: String
    let path: String

    var valid: Bool {
      library.utf8.count == 64
        && library.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
        && path.utf8.count <= 4096 && Library.allowsPath(path, resource: false)
        && noteTypes.contains((path as NSString).pathExtension.lowercased())
    }
  }
  struct Result: Codable, Equatable {
    let day: String
    let rating: String
  }
  struct Item: Codable, Equatable {
    let id: String
    let title: String
    let created: Int64
    let due: String
    let step: Int
    let last: String?
    let rating: String?
    let deferred: String?
    let paused: Bool
    var link: Link? = nil
    var questions: [String]? = nil
    var past: [Result]? = nil
    var maintenance: Bool? = nil
  }
  struct Reminder: Codable, Equatable {
    let enabled: Bool
    let time: String
  }
  let version: Int
  let revision: String
  let items: [Item]
  let reminder: Reminder

  static let empty = ReviewData(
    version: 1, revision: "", items: [], reminder: Reminder(enabled: false, time: "20:30"))

  func json() throws -> String {
    let data = try JSONEncoder().encode(self)
    guard data.count <= ReviewStore.limit else {
      throw ReaderError.message("复习清单过大，请分批添加或移除不再需要的重点")
    }
    return String(decoding: data, as: UTF8.self)
  }

  static func decode(_ data: Data) throws -> ReviewData {
    let failure = ReaderError.message("复习数据格式异常，已保留本机文件")
    guard data.count <= ReviewStore.limit,
      let result = try? JSONDecoder().decode(ReviewData.self, from: data), result.version == 1,
      UUID(uuidString: result.revision) != nil,
      result.reminder.time.range(
        of: #"^(?:[01][0-9]|2[0-3]):[0-5][0-9]\z"#,
        options: .regularExpression) != nil
    else { throw failure }
    var ids = Set<String>()
    var dates = Set<String>()
    func validDay(_ day: String) -> Bool {
      if dates.contains(day) { return true }
      let segments = day.split(separator: "-").compactMap { Int($0) }
      guard day.utf8.count == 10, segments.count == 3,
        day == String(format: "%04d-%02d-%02d", segments[0], segments[1], segments[2]),
        (1...9999).contains(segments[0]),
        DateComponents(year: segments[0], month: segments[1], day: segments[2])
          .isValidDate(in: Calendar(identifier: .gregorian))
      else { return false }
      dates.insert(day)
      return true
    }
    func validQuestions(_ questions: [String]) -> Bool {
      questions.count <= 50
        && questions.allSatisfy {
          !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && $0.unicodeScalars.count <= 500 && $0.rangeOfCharacter(from: .newlines) == nil
        }
    }
    let ratings = ["again", "uncertain", "clear"]
    // last/rating remain authoritative. The additional records never affect
    // notification timing and legacy topics need no migration.
    func validHistory(_ item: Item) -> Bool {
      guard let past = item.past else { return true }
      guard let last = item.last, past.count < 90 else { return false }
      var seen: Set<String> = [last]
      return past.allSatisfy {
        validDay($0.day) && seen.insert($0.day).inserted && ratings.contains($0.rating)
      }
    }
    for item in result.items {
      guard UUID(uuidString: item.id) != nil, ids.insert(item.id).inserted,
        !item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
        item.title.unicodeScalars.count <= 240, item.title.rangeOfCharacter(from: .newlines) == nil,
        item.link?.valid ?? true, item.questions.map(validQuestions) ?? true,
        item.created >= 0, (0...5).contains(item.step), validDay(item.due),
        item.last.map(validDay) ?? true, item.deferred.map(validDay) ?? true,
        item.maintenance != true || (item.step == 5 && item.rating == "clear"),
        (item.last == nil) == (item.rating == nil),
        item.rating.map({ ratings.contains($0) }) ?? true, validHistory(item)
      else { throw failure }
    }
    return result
  }
}

struct ReviewStore {
  static let limit = 16 * 1024 * 1024
  private let directory: URL
  let file: URL

  init(support: URL) {
    directory = support.appendingPathComponent("Review", isDirectory: true)
    file = directory.appendingPathComponent("topics.json")
  }

  func load() throws -> ReviewData {
    do {
      let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize
      guard let size, size <= Self.limit else { throw ReaderError.message("本机复习清单过大，已保留原文件") }
      return try ReviewData.decode(Data(contentsOf: file))
    } catch let e as CocoaError where e.code == .fileReadNoSuchFile || e.code == .fileNoSuchFile {
      return .empty
    }
  }

  // An old window or a second local copy must not overwrite a newer revision.
  func save(_ text: String, replacing revision: String) throws -> ReviewData {
    let next = try ReviewData.decode(Data(text.utf8))
    try withWriter { persist in try persist(next, revision) }
    return next
  }

  // A transfer reserves the review writer *before* changing reading data or
  // marks. It can then abort immediately if a different instance is saving.
  func withWriter<T>(wait: Bool = true, _ body: ((ReviewData, String) throws -> Void) throws -> T)
    throws -> T
  {
    try fm.createDirectory(
      at: directory, withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700])
    let lock = open(
      directory.appendingPathComponent(".lock").path, O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
    guard lock >= 0 else { throw ReaderError.message("无法保存本机复习清单，请检查文件夹权限") }
    defer { close(lock) }
    guard flock(lock, wait ? LOCK_EX : LOCK_EX | LOCK_NB) == 0 else {
      throw ReaderError.message("复习清单正在保存，请稍后重试。")
    }
    return try body { next, revision in
      guard next.revision != revision, try load().revision == revision else {
        throw ReaderError.message("reviewConflict")
      }
      try Data(next.json().utf8).write(to: file, options: .atomic)
    }
  }
}
