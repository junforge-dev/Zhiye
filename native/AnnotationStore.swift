import Foundation
import SQLite3

// The key is private to the local database and study archives. "original"
// retains the first excerpt when a reader chooses a new range later.
struct Annotation: Codable {
  let id: String
  var style: String
  var note: String
  let original: String
  var quote: String
  var prefix: String
  var suffix: String
  var section: String
  var manual: Bool
  var location: String?
  var revision: String
  // Keep the existing archive format. Legacy rows may lack a text position.
  var hasRange: Bool {
    manual
      && location?.range(
        of: #"^r/[0-9a-z]{1,7}-[0-9a-z]{1,7}/[0-9]{1,9}(?:/d)?\z"#,
        options: .regularExpression) != nil
  }

  func validate() throws {
    let limit = hasRange ? 16 * 1024 * 1024 : 4096
    guard id.utf8.count == 35, id.hasPrefix("zy-"),
      id.utf8.dropFirst(3).allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
      ["highlight", "underline", "wave", "comment"].contains(style),
      style != "comment" || !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      !original.isEmpty, !quote.isEmpty, original.utf16.count <= limit, quote.utf16.count <= limit,
      prefix.utf16.count <= 128, suffix.utf16.count <= 128, section.utf16.count <= 256,
      note.utf16.count <= 8192, !note.contains("\0"), revision.utf8.count <= 64,
      (location?.utf8.count ?? 0) <= 96
    else { throw ReaderError.message("请检查选中文字和批注的长度。") }
  }

  func encoded() throws -> String {
    String(decoding: try JSONEncoder().encode(self), as: UTF8.self)
  }
  static func decode(_ raw: String) throws -> Self {
    let record = try JSONDecoder().decode(Self.self, from: Data(raw.utf8))
    try record.validate()
    return record
  }
}

private final class AnnotationDatabase {
  private let db: OpaquePointer
  private let failure = ReaderError.message("无法访问本机标注库，请检查可用空间和读写权限。")

  init(_ url: URL, readOnly: Bool = false) throws {
    if !readOnly {
      try fm.createDirectory(
        at: url.deletingLastPathComponent(), withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700])
    }
    var handle: OpaquePointer?
    let mode = readOnly ? SQLITE_OPEN_READONLY : SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE
    let status = sqlite3_open_v2(
      url.path, &handle, mode | SQLITE_OPEN_NOMUTEX, nil)
    guard status == SQLITE_OK, let handle else {
      sqlite3_close(handle)
      throw failure
    }
    db = handle
    sqlite3_busy_timeout(db, 3000)
    if readOnly { return }
    try run(
      "CREATE TABLE IF NOT EXISTS marks (id TEXT PRIMARY KEY, path TEXT NOT NULL, item TEXT NOT NULL)"
    )
    try run("CREATE INDEX IF NOT EXISTS by_note ON marks(path)")
  }
  deinit { sqlite3_close(db) }

  @discardableResult
  func run(_ sql: String, _ bindings: [String] = []) throws -> [[String]] {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement
    else { throw failure }
    defer { sqlite3_finalize(statement) }
    for (i, value) in bindings.enumerated() {
      guard
        sqlite3_bind_text(
          statement, Int32(i + 1), value, -1,
          unsafeBitCast(-1, to: sqlite3_destructor_type.self)) == SQLITE_OK
      else { throw failure }
    }
    var rows = [[String]]()
    while true {
      switch sqlite3_step(statement) {
      case SQLITE_DONE: return rows
      case SQLITE_ROW:
        var row = [String]()
        for i in 0..<sqlite3_column_count(statement) {
          guard let value = sqlite3_column_text(statement, i) else { throw failure }
          row.append(String(cString: value))
        }
        rows.append(row)
      default: throw failure
      }
    }
  }

  func transaction<T>(_ body: () throws -> T) throws -> T {
    try run("BEGIN IMMEDIATE")
    do {
      let result = try body()
      try run("COMMIT")
      return result
    } catch {
      _ = try? run("ROLLBACK")
      throw error
    }
  }
}

// Memory-only, confined to the host's annotation queue. Source documents
// never enter the history, only the two rows of a committed user operation.
final class AnnotationHistory {
  fileprivate struct Row {
    let path: String
    var mark: Annotation
    var cost: Int {
      mark.quote.utf8.count + mark.original.utf8.count + mark.note.utf8.count + 1024
    }
    func matches(_ other: Row?) -> Bool {
      path == other?.path && mark.id == other?.mark.id && mark.revision == other?.mark.revision
    }
  }
  fileprivate struct Change {
    let scope: URL
    let id: String
    let prior: Row?
    var after: Row?
    var cost: Int { (prior?.cost ?? 0) + (after?.cost ?? 0) }
  }
  private var past: [Change] = []
  private var future: [Change] = []

  fileprivate func record(_ change: Change) {
    future.removeAll { $0.scope == change.scope }
    past.append(change)
    var cost = past.reduce(0) { $0 + $1.cost } + future.reduce(0) { $0 + $1.cost }
    while past.count + future.count > 1
      && (past.count + future.count > 100 || cost > 32 * 1024 * 1024)
    {
      // Always keep the most recent operation available, even if the
      // remaining budget is taken up by redo entries from other documents.
      cost -= past.count > 1 ? past.removeFirst().cost : future.removeFirst().cost
    }
  }

  fileprivate func state(_ scope: URL) -> [String: Bool] {
    ["undo": past.contains { $0.scope == scope }, "redo": future.contains { $0.scope == scope }]
  }

  fileprivate func step(
    _ scope: URL, redo: Bool, apply: (Change) throws -> Change
  ) throws {
    func move(_ source: inout [Change], _ destination: inout [Change]) throws {
      guard let index = source.lastIndex(where: { $0.scope == scope }) else { return }
      let change = source[index]
      let inverse = try apply(change)
      source.remove(at: index)
      // Each restored row receives a fresh revision. Advance only the
      // previous operation on that exact row, never a concurrent edit.
      if let prior = change.prior,
        let previous = source.lastIndex(where: { $0.scope == scope && $0.id == change.id }),
        prior.matches(source[previous].after)
      {
        source[previous].after = inverse.after
      }
      destination.append(inverse)
    }
    if redo { try move(&future, &past) } else { try move(&past, &future) }
  }
}

struct AnnotationStore {
  private typealias Row = AnnotationHistory.Row
  private let history: AnnotationHistory?
  let library: Library
  let file: URL
  private let invalid = ReaderError.message("无法确定标注位置，请刷新后重新选择文字。")
  private let conflict = ReaderError.message("这条标注已变更，请刷新后重试。")

  init(support: URL, library: Library, history: AnnotationHistory? = nil) {
    self.history = history
    self.library = library
    file = Self.database(support: support, key: ReadingStore.libraryKey(library.root))
  }

  private static func database(support: URL, key: String) -> URL {
    support.appendingPathComponent("Annotations", isDirectory: true)
      .appendingPathComponent(key + ".sqlite3")
  }

  // Ownership is strictly local to a library and relative path. Opening
  // or copying a note never scans other documents or changes ownership.
  func load(_ path: String) throws -> [String] {
    _ = try markdown(path)
    guard fm.fileExists(atPath: file.path) else { return [] }
    let db = try AnnotationDatabase(file, readOnly: true)
    return try db.run(
      "SELECT item FROM marks WHERE path=?",
      [
        path.precomposedStringWithCanonicalMapping
      ]
    ).map { $0[0] }
  }

  // Only the optional recovery list needs to check whether old paths exist.
  // Consult file metadata, never the contents of other notes.
  func pending(_ path: String) throws -> [[String: String]] {
    _ = try markdown(path)
    guard fm.fileExists(atPath: file.path) else { return [] }
    let key = path.precomposedStringWithCanonicalMapping
    let db = try AnnotationDatabase(file, readOnly: true)
    let locations = AnnotationLocations(library: library)
    let missing = try db.run("SELECT DISTINCT path FROM marks WHERE path<>?", [key]).compactMap {
      locations.missing($0[0], relativeTo: key) ? $0[0] : nil
    }
    var rows = [[String: String]]()
    for i in stride(from: 0, to: missing.count, by: 400) {
      let group = Array(missing[i..<min(i + 400, missing.count)])
      let slots = Array(repeating: "?", count: group.count).joined(separator: ",")
      rows += try db.run("SELECT path,item FROM marks WHERE path IN (\(slots))", group)
        .map { ["path": $0[0], "item": $0[1]] }
    }
    return rows
  }

  private func markdown(_ path: String) throws -> URL {
    let url = try library.resolve(path)
    guard !documentTypes.contains(url.pathExtension.lowercased()) else {
      throw invalid
    }
    return url
  }

  private func record(_ db: AnnotationDatabase, id: String) throws -> Row? {
    guard let values = try db.run("SELECT path,item FROM marks WHERE id=?", [id]).first else {
      return nil
    }
    let mark = try Annotation.decode(values[1])
    guard mark.id == id else { throw conflict }
    return Row(path: values[0], mark: mark)
  }

  func historyAction(_ path: String, mode: String) throws -> [String: Bool] {
    let scope = try markdown(path)
    guard let history else { return [:] }
    if mode == "state" { return history.state(scope) }
    guard mode == "undo" || mode == "redo" else { throw invalid }
    try history.step(scope, redo: mode == "redo") { change in
      let db = try AnnotationDatabase(file)
      return try db.transaction {
        let live = try record(db, id: change.id)
        guard live?.matches(change.after) ?? (change.after == nil) else { throw conflict }
        var restored = change.prior
        if var previous = restored {
          if previous.path != path,
            !AnnotationLocations(library: library).missing(previous.path, relativeTo: path)
          {
            throw conflict
          }
          previous.mark.revision = UUID().uuidString
          try previous.mark.validate()
          try db.run(
            "INSERT OR REPLACE INTO marks(id,path,item) VALUES(?,?,?)",
            [change.id, previous.path, try previous.mark.encoded()])
          restored = previous
        } else {
          try db.run("DELETE FROM marks WHERE id=?", [change.id])
        }
        return .init(scope: scope, id: change.id, prior: live, after: restored)
      }
    }
    return history.state(scope)
  }

  // All operations are confined to SQLite. The only note access here is
  // a read before committing a selection, including a manual relocation.
  func save(_ path: String, _ request: [String: Any]) throws -> String {
    let scope = try markdown(path)
    guard let action = request["mode"] as? String,
      ["create", "edit", "remove", "relink"].contains(action),
      let raw = request["item"] as? String,
      request["start"] == nil, request["end"] == nil
    else { throw invalid }
    let input = try Annotation.decode(raw)
    if action == "create" || action == "relink" {
      guard input.hasRange, let text = request["source"] as? String else { throw invalid }
      guard try library.read(path).utf8.elementsEqual(text.utf8)
      else { throw ReaderError.message("笔记已在别处修改，请刷新后重新选择文字。") }
    }
    let db = try AnnotationDatabase(file)
    let key = path.precomposedStringWithCanonicalMapping
    var previous: Row?
    var committed: Row?
    let result = try db.transaction {
      let old = try record(db, id: input.id)
      previous = old
      var mark = input
      if action == "create" {
        guard old == nil else { throw conflict }
        guard input.revision.isEmpty, input.original == input.quote, request["from"] == nil
        else { throw invalid }
      } else {
        guard let old, old.mark.revision == input.revision else { throw conflict }
        if old.path != key {
          guard action == "relink" || action == "remove",
            let from = request["from"] as? String, from == old.path,
            AnnotationLocations(library: library).missing(old.path, relativeTo: key)
          else { throw conflict }
        } else if request["from"] != nil {
          throw conflict
        }
        mark = old.mark
        switch action {
        case "remove":
          try db.run("DELETE FROM marks WHERE id=?", [mark.id])
          return try mark.encoded()
        case "edit":
          mark.style = input.style
          mark.note = input.note
        case "relink":
          mark.manual = true
          mark.location = input.location
          mark.quote = input.quote
          mark.prefix = input.prefix
          mark.suffix = input.suffix
          mark.section = input.section
        default: throw invalid
        }
      }
      mark.revision = UUID().uuidString
      try mark.validate()
      let encoded = try mark.encoded()
      try db.run(
        "INSERT OR REPLACE INTO marks(id,path,item) VALUES(?,?,?)", [mark.id, key, encoded])
      committed = Row(path: key, mark: mark)
      return encoded
    }
    history?.record(.init(scope: scope, id: input.id, prior: previous, after: committed))
    return result
  }
}

// Backups and library transfers use the same records as the reader, including
// unresolved notes. No SQLite side files or Markdown files need to be copied.
extension AnnotationStore {
  private static let snapshotError = ReaderError.message("标注数据不完整，或包含重复记录和无效路径。")
  private static let orderedRows = "SELECT id,path,item FROM marks ORDER BY id"

  private static func checked(_ rows: [[String: String]]) throws -> [[String]] {
    var ids = Set<String>()
    return try rows.map { row in
      guard row.count == 2, let path = row["path"], AnnotationLocations.validPath(path),
        let item = row["item"], !item.contains("\0"),
        let mark = try? Annotation.decode(item), !mark.revision.isEmpty,
        ids.insert(mark.id).inserted
      else { throw snapshotError }
      return [mark.id, path.precomposedStringWithCanonicalMapping, item]
    }.sorted { $0[0] < $1[0] }
  }

  static func validateSnapshot(_ rows: [[String: String]]) throws {
    _ = try checked(rows)
  }

  private static func exists(_ url: URL) throws -> Bool {
    var info = stat()
    if lstat(url.path, &info) == 0 {
      guard info.st_mode & S_IFMT == S_IFREG else { throw snapshotError }
      return true
    }
    guard errno == ENOENT else { throw ReaderError.message("无法读取本机标注库，请检查权限。") }
    return false
  }

  // The old folder may already be gone. Only an existing library key can be
  // used for this read-only operation, never an arbitrary path from a backup.
  static func snapshot(support: URL, key: String) throws -> [[String: String]] {
    guard key.utf8.count == 64,
      key.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
    else { throw snapshotError }
    return try snapshot(at: database(support: support, key: key))
  }

  private static func snapshot(at url: URL) throws -> [[String: String]] {
    guard try exists(url) else { return [] }
    let db = try AnnotationDatabase(url, readOnly: true)
    let records = try db.run(orderedRows)
    let rows = records.map { ["path": $0[1], "item": $0[2]] }
    guard try checked(rows) == records else { throw snapshotError }
    return rows
  }

  func snapshot() throws -> [[String: String]] {
    try Self.snapshot(at: file)
  }

  func replaceSnapshot(_ rows: [[String: String]], expecting existing: [[String: String]]) throws {
    let next = try Self.checked(rows)
    let prior = try Self.checked(existing)
    let changed = ReaderError.message("标注库已变化，请重新预览后再试。")
    if try !Self.exists(file) {
      guard prior.isEmpty else { throw changed }
      if next.isEmpty { return }
    }
    let db = try AnnotationDatabase(file)
    try db.transaction {
      // Compare complete records before applying a previously previewed backup.
      guard try db.run(Self.orderedRows) == prior else { throw changed }
      try db.run("DELETE FROM marks")
      for row in next {
        try db.run("INSERT INTO marks(id,path,item) VALUES(?,?,?)", row)
      }
    }
  }
}
