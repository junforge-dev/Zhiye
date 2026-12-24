import Foundation

private let changed = ReaderError.message("本机记录已变化，请重新预览。已保留现有数据。")

struct StudySource {
  let key: String
  let example: String
  let matching: Int
  let total: Int
  let modified: Date?
}

struct StudyTransfer {
  let support: URL
  let library: Library
  var key: String { ReadingStore.libraryKey(library.root) }
  private var reviews: ReviewStore { ReviewStore(support: support) }
  private var reading: ReadingStore { ReadingStore(support: support, root: library.root) }
  private var annotations: AnnotationStore { AnnotationStore(support: support, library: library) }
  var undoFile: URL {
    support.appendingPathComponent("BeforeTransfer", isDirectory: true).appendingPathComponent(
      key + ".json")
  }

  func snapshot() throws -> StudySnapshot {
    let snapshot = StudySnapshot(
      library: key, marks: try annotations.snapshot(),
      reading: try StudyReading.load(reading), reviews: try reviews.load())
    try snapshot.validate()
    return snapshot
  }

  func backup() throws -> StudyFile {
    let title = library.root.lastPathComponent.components(separatedBy: .controlCharacters).joined()
    return StudyFile(name: title, snapshot: try snapshot())
  }

  // This list is built only in response to the menu command. Old readers used
  // a digest of the root path and stored no directory of past libraries.
  func sources(visible: Set<String>) throws -> [StudySource] {
    let topics = try reviews.load()
    var keys = Set(topics.items.compactMap { $0.link?.library })
    for (folder, ext) in [("Annotations", "sqlite3"), ("Reading", "json")] {
      let directory = support.appendingPathComponent(folder)
      guard fm.fileExists(atPath: directory.path) else { continue }
      for url in try fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
      where url.pathExtension == ext {
        let id = url.deletingPathExtension().lastPathComponent
        if ReadingStore.isLibraryKey(id) { keys.insert(id) }
      }
    }
    var candidates: [StudySource] = []
    var error: Error?
    for id in keys where id != key {
      do {
        let prior = try origin(id, topics: topics)
        let paths = prior.paths
        let matching = paths.intersection(visible)
        guard let file = (matching.isEmpty ? paths : matching).sorted().first else { continue }
        let modified = [
          ReadingStore(support: support, key: id).file,
          support.appendingPathComponent("Annotations").appendingPathComponent(id + ".sqlite3"),
        ].compactMap {
          try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        }.max()
        candidates.append(
          StudySource(
            key: id, example: file, matching: matching.count,
            total: paths.count, modified: modified))
      } catch let cause { error = cause }
    }
    if candidates.isEmpty, let error { throw error }
    return candidates.sorted {
      if $0.matching != $1.matching { return $0.matching > $1.matching }
      if $0.modified == $1.modified { return $0.key < $1.key }
      return ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast)
    }
  }

  func origin(_ id: String, topics: ReviewData? = nil) throws -> StudySnapshot {
    guard ReadingStore.isLibraryKey(id), id != key else { throw changed }
    let state = try topics ?? reviews.load()
    let result = StudySnapshot(
      library: id,
      marks: try AnnotationStore.snapshot(support: support, key: id),
      reading: try StudyReading.load(ReadingStore(support: support, key: id)),
      reviews: state)
    try result.validate()
    return result
  }

  func preview(_ source: StudySnapshot, visible: Set<String>) throws -> StudyPlan {
    try StudyPlan.merging(source, into: snapshot(), visible: visible)
  }

  // Undo only imported records. User edits, ratings and relocations must win.
  func previewUndo() throws -> StudyPlan {
    let limit = StudyFile.limit * 3
    guard let size = try undoFile.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= limit
    else {
      throw changed
    }
    let plan = try JSONDecoder().decode(StudyPlan.self, from: Data(contentsOf: undoFile))
    try plan.before.validate()
    try plan.after.validate()
    guard plan.before.library == key, plan.after.library == key else { throw changed }
    let current = try snapshot()
    var result = current
    let old = try plan.before.markIndex()
    let restored = try plan.after.markIndex()
    var local = try current.markIndex()
    for (id, row) in restored where old[id] == nil {
      if let actual = local[id] {
        // Older releases could update the path without changing a revision.
        let now = try Annotation.decode(actual["item"] ?? "")
        let original = try Annotation.decode(row["item"] ?? "")
        guard now.revision == original.revision, now.original == original.original,
          now.note == original.note, now.style == original.style, now.manual == original.manual
        else { throw ReaderError.message("恢复的标注已经编辑，已保留本机修改，无法整批撤销。") }
        local[id] = nil
      }
    }
    result.marks = local.keys.sorted().compactMap { local[$0] }
    if plan.before.reviews != plan.after.reviews {
      guard current.reviews == plan.after.reviews else {
        throw ReaderError.message("复习清单已有新修改。为保留你的进度，无法整批撤销。")
      }
      result.reviews = ReviewData(
        version: 1, revision: UUID().uuidString,
        items: plan.before.reviews.items, reminder: plan.before.reviews.reminder)
    }
    let favoriteAdds = Set(plan.after.reading.favorites).subtracting(plan.before.reading.favorites)
    result.reading.favorites.removeAll { favoriteAdds.contains($0) }
    result.reading.recent = result.reading.recent.compactMap { visit in
      guard plan.after.reading.recent.contains(visit) else { return visit }
      return plan.before.reading.recent.first { $0.path == visit.path }
    }
    return StudyPlan(
      before: current, after: result, redirected: plan.redirected, missing: 0, skippedRecent: 0)
  }

  // Read-only until the user has seen and confirmed the plan. Store a private
  // recovery copy outside the vault before changing any of the three stores.
  func apply(_ plan: StudyPlan, undo: Bool = false) throws {
    try reviews.withWriter(wait: false) { save in
      try commit(plan, undo: undo, save: save)
    }
  }

  private func commit(_ plan: StudyPlan, undo: Bool, save: (ReviewData, String) throws -> Void)
    throws
  {
    guard plan.before.library == key, plan.after.library == key, try snapshot() == plan.before
    else { throw changed }
    try plan.after.validate()
    guard plan.changed else { return }
    let directory = undoFile.deletingLastPathComponent()
    try fm.createDirectory(
      at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let temporary = directory.appendingPathComponent(UUID().uuidString + ".pending")
    let journal = try JSONEncoder().encode(plan)
    guard journal.count <= 3 * StudyFile.limit else {
      throw ReaderError.message("本机学习数据较大，无法保存恢复前副本。未作更改。")
    }
    try journal.write(to: temporary, options: .atomic)
    try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: temporary.path)
    var wroteMarks = false
    var wroteReading = false
    var wroteReviews = false
    do {
      if plan.before.marks != plan.after.marks {
        try annotations.replaceSnapshot(plan.after.marks, expecting: plan.before.marks)
        wroteMarks = true
      }
      if plan.before.reading != plan.after.reading {
        guard try StudyReading.load(reading) == plan.before.reading else { throw changed }
        try reading.save(plan.after.reading.json())
        wroteReading = true
      }
      if plan.before.reviews != plan.after.reviews {
        try save(plan.after.reviews, plan.before.reviews.revision)
        wroteReviews = true
      }
      if undo {
        try fm.removeItem(at: undoFile)
        try? fm.removeItem(at: temporary)
      } else {
        guard rename(temporary.path, undoFile.path) == 0 else {
          throw ReaderError.message("无法保存撤销记录。")
        }
      }
    } catch let failure {
      var failed = false
      if wroteReviews {
        let previous = ReviewData(
          version: 1, revision: UUID().uuidString,
          items: plan.before.reviews.items, reminder: plan.before.reviews.reminder)
        do { try save(previous, plan.after.reviews.revision) } catch { failed = true }
      }
      if wroteReading {
        do {
          guard try StudyReading.load(reading) == plan.after.reading else { throw changed }
          try reading.save(plan.before.reading.json())
        } catch { failed = true }
      }
      if wroteMarks {
        do { try annotations.replaceSnapshot(plan.before.marks, expecting: plan.after.marks) } catch
        { failed = true }
      }
      if failed {
        throw ReaderError.message("恢复中断，部分记录无法回退。已保留本机副本，请勿删除 " + temporary.path)
      }
      try? fm.removeItem(at: temporary)
      if failure.localizedDescription == "reviewConflict" { throw changed }
      throw failure
    }
  }
}
