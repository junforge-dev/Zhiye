import Foundation
import UniformTypeIdentifiers

@main
struct StudyChecks {
  static func main() throws {
    let temp = fm.temporaryDirectory.appendingPathComponent("StudyCheck-" + UUID().uuidString)
    defer { try? fm.removeItem(at: temp) }
    let support = temp.appendingPathComponent("Application Support")
    func library(_ name: String) throws -> Library {
      let root = temp.appendingPathComponent(name)
      try fm.createDirectory(
        at: root.appendingPathComponent("原理"), withIntermediateDirectories: true)
      return Library(root, filters: [])
    }
    func check(_ condition: Bool, _ name: String) throws {
      guard condition else { throw ReaderError.message("FAIL " + name) }
      print("PASS " + name)
    }
    func reject(_ name: String, _ body: () throws -> Void) throws {
      do { try body() } catch {
        print("PASS rejected " + name)
        return
      }
      throw ReaderError.message("FAIL accepted " + name)
    }
    let initial = try library("原笔记库")
    let path = "原理/采样.md"
    let extra = "隐藏/图像.md"
    let source = StudyTransfer(support: support, library: initial)
    let box = temp.appendingPathComponent("学习.zhiyedata")
    let blank = try source.backup()
    try blank.write(to: box)
    let exportedType = try box.resourceValues(forKeys: [.contentTypeKey]).contentType
    try check(
      exportedType?.conforms(to: StudyFile.contentType) == true,
      "Finder accepts the exported file in the restore panel")
    try reject("export over a Markdown file") {
      try blank.write(to: initial.root.appendingPathComponent(path))
    }
    try check(
      try StudyFile.read(box).snapshot == blank.snapshot && !fm.fileExists(atPath: support.path),
      "no phantom ID, database or review on empty export")
    let id = "zy-" + String(repeating: "a", count: 32)
    let marker = "<span id=\"\(id)\">1000 ms</span>"
    let fileContent = Data("# 笔记\n\n观察延时 \(marker)。\n\n不应写进备份的无关段落。\n".utf8)
    let mark = Annotation(
      id: id, style: "comment", note: "思考为什么？", original: "1000 ms", quote: "1000 ms",
      prefix: "观察延时 ", suffix: "。", section: "笔记", manual: false, revision: UUID().uuidString)
    try fileContent.write(to: initial.root.appendingPathComponent(path))
    try AnnotationStore(support: support, library: initial)
      .replaceSnapshot([["path": path, "item": try mark.encoded()]], expecting: [])
    let reading = StudyReading(
      favorites: [path, extra],
      recent: [
        .init(path: path, position: 432, place: .init(index: 3, top: 18, fingerprint: "abc"))
      ])
    try ReadingStore(support: support, root: initial.root).save(try reading.json())
    func topic(_ library: String?) -> ReviewData.Item {
      ReviewData.Item(
        id: UUID().uuidString, title: "为什么会延迟？", created: 200, due: "2027-01-03",
        step: 3, last: "2026-12-10", rating: "clear", deferred: nil, paused: false,
        link: library.map { .init(library: $0, path: path) }, questions: ["问题一", "问题二"],
        past: [.init(day: "2026-11-26", rating: "clear"), .init(day: "2026-11-24", rating: "uncertain")])
    }
    let other = String(repeating: "d", count: 64)
    let items = [topic(source.key), topic(nil), topic(other)]
    let reviews = ReviewData(
      version: 1, revision: UUID().uuidString, items: items,
      reminder: .init(enabled: true, time: "19:30"))
    _ = try ReviewStore(support: support).save(reviews.json(), replacing: "")
    try source.backup().write(to: box)
    let backup = try StudyFile.read(box)
    let data = try String(contentsOf: box, encoding: .utf8)
    try check(try source.snapshot() == backup.snapshot, "verified complete backup round trip")
    try check(
      !data.contains(temp.path) && !data.contains("无关段落") && !data.contains("span id="),
      "no absolute folder, raw markup or unrelated note body")
    try check(
      try (fm.attributesOfItem(atPath: box.path)[.posixPermissions] as? Int) == 0o600,
      "owner-only access for exported notes and comments")

    let local = temp.appendingPathComponent("另一个位置/原笔记库")
    try fm.createDirectory(at: local.deletingLastPathComponent(), withIntermediateDirectories: true)
    try fm.moveItem(at: initial.root, to: local)
    let moved = Library(local, filters: [])
    let current = StudyTransfer(support: support, library: moved)
    let paths = Set(try moved.list())
    let before = try current.snapshot()
    try check(
      before.marks.isEmpty && before.reading.favorites.isEmpty && before.reviews == reviews,
      "moving or copying does not silently import private annotations")
    let choices = try current.sources(visible: paths)
    try check(
      choices.contains { $0.key == source.key && $0.matching == 1 && $0.total == 2 },
      "source located after old folder disappeared")
    let plan = try current.preview(current.origin(source.key), visible: paths)
    var visited = before
    visited.reading.recent = [.init(path: path, position: 0, place: nil)]
    let incidental = try StudyPlan.merging(backup.snapshot, into: visited, visible: paths)
    try check(
      incidental.newRecent == 1 && incidental.after.reading.recent.first?.position == 432,
      "opening the first note at the top does not erase a saved page position")
    visited.reading.recent = (1...100).map { .init(path: "\($0).md", position: 10, place: nil) }
    let full = try StudyPlan.merging(backup.snapshot, into: visited, visible: paths)
    try check(
      full.skippedRecent == 1 && full.newRecent == 0
        && full.after.reading.recent == visited.reading.recent,
      "full reading history keeps all local entries and reports omissions")
    var editedTopics = items
    editedTopics[0].link = .init(library: source.key, path: "另行指定.md")
    visited.reviews = ReviewData(
      version: 1, revision: UUID().uuidString, items: editedTopics, reminder: reviews.reminder)
    let stale = try StudyPlan.merging(backup.snapshot, into: visited, visible: paths)
    try check(
      stale.redirected == 0 && stale.after.reviews == visited.reviews,
      "an old backup cannot redirect a newer manual file choice")
    try check(
      try current.snapshot() == before && plan.newMarks == 1 && plan.newFavorites == 2
        && plan.newReviews == 0 && plan.redirected == 1 && plan.missing == 1,
      "preview reports missing paths without writing")
    try ReviewStore(support: support).withWriter { _ in
      try reject("busy review store before starting the merge") { try current.apply(plan) }
      try check(
        try current.snapshot() == before && !fm.fileExists(atPath: current.undoFile.path),
        "other writer cannot leave a half-imported library")
    }
    try current.apply(plan)
    let imported = try current.snapshot()
    try check(
      imported == plan.after && imported.reading == reading,
      "restore reading position and favorites")
    let linked = imported.reviews.items[0]
    try check(
      linked.link?.library == current.key && linked.link?.path == path && linked.id == items[0].id
        && linked.questions == items[0].questions && linked.due == items[0].due
        && linked.step == items[0].step,
      "transfer weak link without changing due date, questions or progress")
    try check(
      imported.reviews.items[1] == items[1] && imported.reviews.items[2] == items[2],
      "unlinked and other-library reviews remain unchanged")
    try check(
      try Data(contentsOf: local.appendingPathComponent(path)) == fileContent,
      "migration never writes Markdown")
    try check(
      try !current.preview(backup.snapshot, visible: paths).changed, "second merge is idempotent")
    try reject("stale preview after merge") { try current.apply(plan) }
    let store = AnnotationStore(support: support, library: moved)
    try check(try store.load(path).count == 1, "the original local annotation is available")
    let movedNote = "原理/移动后.md"
    try fm.moveItem(
      at: local.appendingPathComponent(path), to: local.appendingPathComponent(movedNote))
    try check(
      try store.load(movedNote).isEmpty && store.pending(movedNote).count == 1,
      "a renamed note cannot acquire a private annotation by a tag")
    let reverse = try current.previewUndo()
    try current.apply(reverse, undo: true)
    try fm.moveItem(
      at: local.appendingPathComponent(movedNote), to: local.appendingPathComponent(path))
    let afterUndo = try current.snapshot()
    try check(
      afterUndo.marks.isEmpty && afterUndo.reading == before.reading
        && afterUndo.reviews.items == items,
      "undo handles a renamed note and restores the original link")
    try check(!fm.fileExists(atPath: current.undoFile.path), "successful undo consumed")
    try check(
      try AnnotationStore.snapshot(support: support, key: source.key) == backup.snapshot.marks,
      "original store untouched")
    let otherDevice = StudyTransfer(support: temp.appendingPathComponent("新设备"), library: moved)
    let first = try otherDevice.preview(backup.snapshot, visible: paths)
    try check(
      first.newReviews == 3 && !first.after.reviews.reminder.enabled,
      "portable backup restores topics without authorizing notifications")
    try otherDevice.apply(first)
    try check(
      try otherDevice.snapshot() == first.after,
      "portable archive works without originals at the previous path")
    var edited = mark
    edited.note = "本机更新"
    _ = try AnnotationStore(support: otherDevice.support, library: moved)
      .save(path, ["mode": "edit", "item": try edited.encoded()])
    try reject("undo after editing a restored note") { _ = try otherDevice.previewUndo() }
    let repeated = try otherDevice.preview(backup.snapshot, visible: paths)
    try check(
      !repeated.changed && (repeated.after.marks.first?["item"]?.contains("本机更新") == true),
      "collision keeps newer local comment")
    var corrupt = backup.snapshot
    corrupt.marks[0]["path"] = "../其他.md"
    try reject("unsafe relative paths") { _ = try current.preview(corrupt, visible: paths) }
    corrupt = backup.snapshot
    corrupt.marks += corrupt.marks
    try reject("duplicate IDs") { _ = try current.preview(corrupt, visible: paths) }
    corrupt = backup.snapshot
    corrupt.reading.favorites = ["../note.md"]
    try reject("invalid favorite") { _ = try current.preview(corrupt, visible: paths) }
    corrupt = backup.snapshot
    corrupt.reviews = ReviewData(
      version: 1, revision: "forged", items: [], reminder: reviews.reminder)
    try reject("invalid review revision") { _ = try current.preview(corrupt, visible: paths) }
    try Data(data.utf8.prefix(80)).write(to: box)
    try reject("truncated archive") { _ = try StudyFile.read(box) }
    try check(try current.snapshot() == afterUndo, "errors leave the target intact")
    let retry = try current.preview(backup.snapshot, visible: paths)
    try fm.createDirectory(at: current.undoFile, withIntermediateDirectories: true)
    try reject("cannot finalize recovery file") { try current.apply(retry) }
    let rolled = try current.snapshot()
    try check(
      rolled.marks == afterUndo.marks && rolled.reviews.items == afterUndo.reviews.items
        && rolled.reading == afterUndo.reading, "rollback across all three stores")
    try check(
      try Data(contentsOf: local.appendingPathComponent(path)) == fileContent,
      "restore, undo and failures never alter note bytes")
  }
}
