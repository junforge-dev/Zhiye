import Foundation

@main
struct AnnotationStoreChecks {
  static func main() throws {
    try historyChecks()
    let temp = fm.temporaryDirectory.appendingPathComponent("AnnotationChecks-\(UUID().uuidString)")
    defer { try? fm.removeItem(at: temp) }
    let root = temp.appendingPathComponent("笔记")
    let support = temp.appendingPathComponent("本机")
    try fm.createDirectory(at: root, withIntermediateDirectories: true)
    let lib = Library(root, filters: [])
    let store = AnnotationStore(support: support, library: lib)
    let path = "重要概念.md"
    let file = root.appendingPathComponent(path)
    let raw = "\u{FEFF}# 标题\r\n\r\n🔬 窗宽与**窗位**，重复窗位。\r\n"
    let tagged = "zy-" + String(repeating: "b", count: 32)
    let requestItem = Annotation(
      id: tagged, style: "comment", note: "需要思考的内容 🔎",
      original: "窗位", quote: "窗位", prefix: "窗宽与", suffix: "，重复窗位。", section: "标题",
      manual: true, location: "r/abcd-123/12/d", revision: "")
    let create: [String: Any] = [
      "mode": "create", "source": raw, "item": try requestItem.encoded(),
    ]
    func check(_ condition: Bool, _ title: String) throws {
      guard condition else { throw ReaderError.message("FAIL \(title)") }
      print("PASS \(title)")
    }
    func reject(_ title: String, _ body: () throws -> Void) throws {
      do { try body() } catch {
        print("PASS rejected \(title)")
        return
      }
      throw ReaderError.message("FAIL accepted \(title)")
    }
    func write(_ str: String) throws { try Data(str.utf8).write(to: file, options: .atomic) }
    func data() throws -> Data { try Data(contentsOf: file) }
    func checkState(_ url: URL) throws -> [String] {
      let attributes = try fm.attributesOfItem(atPath: url.path)
      return [
        String(describing: attributes[.systemFileNumber]),
        String(describing: (attributes[.modificationDate] as? Date)?.timeIntervalSince1970),
        String(describing: attributes[.posixPermissions]),
        String(describing: attributes[.referenceCount]),
      ]
    }
    try write(raw)
    try check(
      try store.load(path).isEmpty && store.pending(path).isEmpty
        && store.snapshot().isEmpty && !fm.fileExists(atPath: store.file.path),
      "reading a note does not create a database or touch a note")
    try check(
      try Data(lib.read(path).utf8) == Data(raw.utf8), "source round trip preserves UTF8 BOM")
    try write("另一份新内容")
    try reject("stale selection") { _ = try store.save(path, create) }
    try check(
      try data() == Data("另一份新内容".utf8) && store.load(path).isEmpty,
      "conflict keeps the new note and rolls back the selection")
    try write(raw)
    var legacy = requestItem
    legacy.manual = false
    legacy.location = nil
    for mode in ["observe", "claim", "restore", "insert"] {
      var old = create
      old["mode"] = mode
      try reject("obsolete operation \(mode)") { _ = try store.save(path, old) }
    }
    for name in ["start", "end"] {
      var old = create
      old[name] = 4
      try reject("source offset \(name)") { _ = try store.save(path, old) }
    }
    try reject("creation of a legacy source-based annotation") {
      _ = try store.save(path, ["mode": "create", "source": raw, "item": try legacy.encoded()])
    }
    for location in [
      "zy-" + String(repeating: "a", count: 32), "r/ab-cd/-1", "r/ab-cd/99/wrong", "r/ab-cd/45\n",
    ] {
      var invalid = requestItem
      invalid.location = location
      try reject("invalid local position") {
        _ = try store.save(path, ["mode": "create", "source": raw, "item": try invalid.encoded()])
      }
    }
    for name in ["test.html", ".hidden.md", "other.txt"] {
      try Data(raw.utf8).write(to: root.appendingPathComponent(name))
      try reject("ineligible file \(name)") { _ = try store.save(name, create) }
    }
    try reject("parent path") { _ = try store.save("../重要概念.md", create) }
    let link = root.appendingPathComponent("软链接.md")
    try fm.createSymbolicLink(at: link, withDestinationURL: file)
    try reject("symlink") { _ = try store.save(link.lastPathComponent, create) }
    try check(
      try data() == Data(raw.utf8) && !fm.fileExists(atPath: store.file.path),
      "rejected requests leave both the original and the database untouched")
    let hard = root.appendingPathComponent("同一文件.md")
    try fm.linkItem(at: file, to: hard)
    let state = try checkState(file)
    let stored = try store.save(path, create)
    try check(
      try data() == Data(raw.utf8) && checkState(file) == state && checkState(hard) == state
        && store.load(path) == [stored] && store.load(hard.lastPathComponent).isEmpty,
      "a new comment preserves bytes, mtime, permissions, hard links and file identity")
    try reject("duplicate local key") { _ = try store.save(path, create) }
    var current = try Annotation.decode(stored)
    current.style = "wave"
    current.note = "新批注"
    current.quote = "不可偷偷移动"
    current.location = "r/1-2/0"
    let edited = try store.save(path, ["mode": "edit", "item": try current.encoded()])
    let after = try Annotation.decode(edited)
    try check(
      try after.quote == requestItem.quote && after.location == requestItem.location
        && after.style == "wave" && after.note == "新批注" && !after.revision.isEmpty
        && checkState(file) == state && data() == Data(raw.utf8),
      "style and comment edits only update database fields")
    try reject("stale edit") { _ = try store.save(path, ["mode": "edit", "item": stored]) }
    try reject("stale delete") { _ = try store.save(path, ["mode": "remove", "item": stored]) }
    let copy = "等同副本.md"
    let copied = root.appendingPathComponent(copy)
    let taggedText = "# 标签\n\n<span id=\"\(tagged)\">窗位</span>"
    try Data(taggedText.utf8).write(to: copied)
    try check(
      try store.load(copy).isEmpty && store.pending(copy).isEmpty,
      "old HTML tags cannot transfer ownership")
    try reject("relink while old path exists") {
      _ = try store.save(
        copy, ["mode": "relink", "source": taggedText, "item": edited, "from": path])
    }
    let originalBackup = try store.snapshot()
    let rewritten = "新版本重新选择正文"
    try write(rewritten)
    var replacement = after
    replacement.quote = "重新选择正文"
    replacement.location = "r/dcba-123/3"
    var relink: [String: Any] = [
      "mode": "relink", "source": raw, "item": try replacement.encoded(),
    ]
    try reject("relink over a concurrent edit") { _ = try store.save(path, relink) }
    relink["source"] = rewritten
    let relinked = try store.save(path, relink)
    let final = try Annotation.decode(relinked)
    try check(
      try final.quote == replacement.quote && final.original == requestItem.original
        && final.note == after.note && final.location == replacement.location
        && data() == Data(rewritten.utf8),
      "manual reselection preserves the comment and original excerpt without rewriting")
    try reject("stale backup preview") { try store.replaceSnapshot([], expecting: originalBackup) }
    let renamed = "重新命名.markdown"
    let moved = root.appendingPathComponent(renamed)
    try fm.moveItem(at: file, to: moved)
    try fm.createSymbolicLink(at: file, withDestinationURL: temp.appendingPathComponent("缺失.md"))
    try check(
      try store.pending(renamed).isEmpty, "a broken symlink is not considered a missing file")
    try fm.removeItem(at: file)
    try check(
      try store.load(renamed).isEmpty && store.load(copy).isEmpty
        && store.pending(renamed) == store.snapshot(),
      "no implicit reassignment by filename, quote, inode or legacy ID")
    relink["item"] = relinked
    try reject("cross-note relocation without the previous path") {
      _ = try store.save(renamed, relink)
    }
    relink["from"] = path
    relink["source"] = "过时的原文"
    try reject("cross-note relocation after an outside edit") {
      _ = try store.save(renamed, relink)
    }
    relink["source"] = rewritten
    let transferred = try Annotation.decode(store.save(renamed, relink))
    try check(
      try transferred.original == final.original && transferred.note == final.note
        && store.pending(renamed).isEmpty && store.load(copy).isEmpty
        && Data(contentsOf: moved) == Data(rewritten.utf8)
        && Data(contentsOf: copied) == Data(taggedText.utf8),
      "only explicit reselection moves a record and all source bytes remain intact")
    let libraryKey = ReadingStore.libraryKey(lib.root)
    let transfer = try store.snapshot()
    try AnnotationStore.validateSnapshot(transfer)
    try reject("duplicate IDs during preview") {
      try AnnotationStore.validateSnapshot(transfer + transfer)
    }
    let newRoot = temp.appendingPathComponent("新笔记目录")
    try fm.moveItem(at: root, to: newRoot)
    let destination = AnnotationStore(support: support, library: Library(newRoot, filters: []))
    try check(
      try AnnotationStore.snapshot(support: support, key: libraryKey) == transfer
        && destination.snapshot().isEmpty && !fm.fileExists(atPath: destination.file.path),
      "read-only export works by historical key while the new library remains isolated")
    try reject("arbitrary source key") {
      _ = try AnnotationStore.snapshot(support: support, key: "../x")
    }
    try reject("duplicate records in transfer") {
      try destination.replaceSnapshot(transfer + transfer, expecting: [])
    }
    for invalid in ["../逃逸.md", ".private/文件.md", "文件.html", "/tmp/note.md"] {
      try reject("invalid transfer path \(invalid)") {
        try destination.replaceSnapshot([["path": invalid, "item": relinked]], expecting: [])
      }
    }
    try reject("invalid transfer item") {
      try destination.replaceSnapshot([["path": renamed, "item": "{}"]], expecting: [])
    }
    try check(
      !fm.fileExists(atPath: destination.file.path),
      "rejected transfers do not initialize a database")
    try destination.replaceSnapshot(transfer, expecting: [])
    try check(
      try destination.snapshot() == transfer && store.snapshot() == transfer
        && destination.load(renamed).count == 1,
      "explicit transfer preserves the source, target manual location and relative path")

    // Existing archives can contain records without text offsets.
    legacy.revision = UUID().uuidString
    let old = [["path": copy, "item": try legacy.encoded()]]
    try destination.replaceSnapshot(old, expecting: transfer)
    let legacyFile = newRoot.appendingPathComponent(copy)
    let legacyState = try checkState(legacyFile)
    try check(
      try destination.load(copy).count == 1 && destination.snapshot() == old,
      "opening an old database or backup never migrates the Markdown")
    var legacyEdit = legacy
    legacyEdit.note = "只改批注"
    let savedLegacy = try destination.save(
      copy, ["mode": "edit", "item": try legacyEdit.encoded()])
    _ = try destination.save(copy, ["mode": "remove", "item": savedLegacy])
    try check(
      try Data(contentsOf: legacyFile) == Data(taggedText.utf8)
        && checkState(legacyFile) == legacyState,
      "old HTML remains byte-identical through edits and deletion")
    let folder = newRoot.appendingPathComponent("知识库")
    try fm.createDirectory(at: folder, withIntermediateDirectories: true)
    let name = "知识库/读音e\u{301}.md"
    let otherFile = newRoot.appendingPathComponent(name)
    let utf16 = raw.data(using: .utf16)!
    try utf16.write(to: otherFile)
    try fm.setAttributes([.posixPermissions: 0o444], ofItemAtPath: otherFile.path)
    let before = try checkState(otherFile)
    let source = try destination.library.read(name)
    _ = try destination.save(
      name, ["mode": "create", "item": try requestItem.encoded(), "source": source])
    try check(
      try destination.load(name.precomposedStringWithCanonicalMapping).count == 1
        && checkState(otherFile) == before && Data(contentsOf: otherFile) == utf16,
      "read-only UTF-16 and canonically equivalent Unicode paths")
    var batch = [[String: String]]()
    for n in 0..<401 {
      let item = Annotation(
        id: String(format: "zy-%032x", n), style: "highlight", note: "", original: "文字",
        quote: "文字", prefix: "", suffix: "", section: "", manual: true, location: "r/abc-123/0",
        revision: UUID().uuidString)
      batch.append(["path": "失去的笔记 \(n).md", "item": try item.encoded()])
    }
    try destination.replaceSnapshot(batch, expecting: destination.snapshot())
    try check(
      try destination.pending(renamed).count == 401 && destination.load(renamed).isEmpty
        && destination.snapshot() == batch,
      "all 401 orphaned paths survive SQL batching with no reassignment")
    let lower = "case.md"
    let upper = "CASE.md"
    let lowerURL = newRoot.appendingPathComponent(lower)
    try destination.replaceSnapshot([["path": lower, "item": edited]], expecting: batch)
    try Data(taggedText.utf8).write(to: lowerURL)
    try fm.moveItem(at: lowerURL, to: newRoot.appendingPathComponent(upper))
    try check(
      try destination.load(upper).isEmpty && destination.pending(upper).count == 1,
      "a case-only rename remains available for manual recovery")
  }

  static func historyChecks() throws {
    let root = fm.temporaryDirectory.appendingPathComponent("InkHistory-\(UUID().uuidString)")
    defer { try? fm.removeItem(at: root) }
    try fm.createDirectory(at: root, withIntermediateDirectories: true)
    let history = AnnotationHistory()
    let library = Library(root, filters: [])
    let store = AnnotationStore(support: root, library: library, history: history)
    let path = "原文.md"
    let second = "另一篇.md"
    let file = root.appendingPathComponent(path)
    let raw =
      "# 原理\n\n段落一\n\n| 甲 | 乙 |\n|---|---|\n| 123 | 456 |\n\n" + String(repeating: "字", count: 5200)
    let bytes = Data(raw.utf8)
    try bytes.write(to: file)
    try bytes.write(to: root.appendingPathComponent(second))
    let id = "zy-" + String(repeating: "2", count: 32)
    let mark = Annotation(
      id: id, style: "highlight", note: "", original: raw, quote: raw,
      prefix: "", suffix: "", section: "原理", manual: true, location: "r/abcd-efgh/0", revision: "")
    func create(_ item: Annotation = mark) throws -> String {
      try store.save(path, ["mode": "create", "source": raw, "item": try item.encoded()])
    }
    func run(_ mode: String) throws { _ = try store.historyAction(path, mode: mode) }
    func list() throws -> [Annotation] { try store.load(path).map(Annotation.decode) }
    func check(_ ok: Bool, _ name: String) throws {
      guard ok else { throw ReaderError.message("FAIL " + name) }
      print("PASS " + name)
    }
    func reject(_ name: String, _ body: () throws -> Void) throws {
      do { try body() } catch {
        print("PASS rejected " + name)
        return
      }
      throw ReaderError.message("FAIL accepted " + name)
    }
    var invalid = mark
    invalid.location = nil
    try reject("unpositioned local mark") { _ = try create(invalid) }
    try Data("外部修改".utf8).write(to: file)
    try reject("stale local range") { _ = try create() }
    try bytes.write(to: file)
    try fm.setAttributes([.posixPermissions: 0o444], ofItemAtPath: file.path)
    let one = try create()
    try check(
      try list().first?.quote == raw && Data(contentsOf: file) == bytes,
      "long cross-block mark on read-only note has no source mutation")
    try check(
      try store.historyAction(second, mode: "state")["undo"] == false,
      "history is scoped to the active file")
    var edit = try Annotation.decode(one)
    edit.style = "comment"
    edit.note = "自己的批注"
    let two = try store.save(path, ["mode": "edit", "item": try edit.encoded()])
    _ = try store.save(path, ["mode": "remove", "item": two])
    try run("undo")
    try check(try list().first?.note == edit.note, "undo deletion restores comment")
    try run("undo")
    try check(try list().first?.style == "highlight", "undo edit restores previous style")
    try run("undo")
    try check(try list().isEmpty, "undo creation removes the whole selection")
    try run("redo")
    try run("redo")
    try check(try list().first?.note == edit.note, "redo recreates comment and style")
    try run("redo")
    try check(try list().isEmpty, "redo deletion")
    try run("undo")
    guard var current = try list().first else { throw ReaderError.message("missing undone mark") }
    current.style = "wave"
    let updated = try store.save(path, ["mode": "edit", "item": try current.encoded()])
    try check(
      try store.historyAction(path, mode: "state")["redo"] == false,
      "editing invalidates the old redo branch")
    let external = AnnotationStore(support: root, library: library)
    var incoming = try Annotation.decode(updated)
    incoming.note = "另一个窗口"
    _ = try external.save(path, ["mode": "edit", "item": try incoming.encoded()])
    try reject("undo across concurrent edit") { try run("undo") }
    try check(
      try list().first?.note == incoming.note && Data(contentsOf: file) == bytes,
      "concurrent comment survives and source stays intact")
    let fresh = AnnotationStore(support: root, library: library, history: AnnotationHistory())
    try fm.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
    try fm.removeItem(at: file)
    func orphan() throws -> String {
      guard let item = try fresh.pending(second).first?["item"]
      else { throw ReaderError.message("missing detached mark") }
      return item
    }
    let item = try orphan()
    _ = try fresh.save(second, ["mode": "remove", "from": path, "item": item])
    try check(try fresh.pending(second).isEmpty, "discard a detached note")
    _ = try fresh.historyAction(second, mode: "undo")
    try check(
      try fresh.pending(second).count == 1,
      "undo discard restores the missing path")
    _ = try fresh.save(
      second,
      [
        "mode": "relink", "source": raw, "from": path,
        "item": try orphan(),
      ])
    try check(try fresh.load(second).count == 1, "manual relink to a second file")
    _ = try fresh.historyAction(second, mode: "undo")
    try check(
      try fresh.load(second).isEmpty
        && fresh.pending(second).count == 1,
      "undo relink restores original path")
    _ = try fresh.historyAction(second, mode: "redo")
    try check(try fresh.load(second).count == 1, "redo relink uses the same mark")

    // The memory budget is shared, while undo and redo remain per-document.
    guard let initial = try fresh.load(second).first
    else { throw ReaderError.message("missing relinked mark") }
    var active = try Annotation.decode(initial)
    for n in 1...101 {
      active.note = "第 \(n) 条"
      active = try Annotation.decode(
        fresh.save(second, ["mode": "edit", "item": try active.encoded()]))
    }
    for _ in 1...100 { _ = try fresh.historyAction(second, mode: "undo") }
    let historyStatus = try fresh.historyAction(second, mode: "state")
    try check(
      historyStatus["undo"] == false && historyStatus["redo"] == true,
      "only the latest 100 edits remain undoable")
    try check(
      try fresh.load(second).first.map(Annotation.decode)?.note == "第 1 条",
      "full undo chain restores the correct revision")
    try bytes.write(to: file)
    let independent = Annotation(
      id: "zy-" + String(repeating: "1", count: 32), style: "underline", note: "",
      original: "段落一", quote: "段落一", prefix: "", suffix: "", section: "原理", manual: true,
      location: "r/abc-123/4/d", revision: "")
    _ = try fresh.save(path, ["mode": "create", "source": raw, "item": try independent.encoded()])
    try check(
      try fresh.historyAction(path, mode: "state")["undo"] == true,
      "100 redo entries elsewhere cannot evict a new mark")
    _ = try fresh.historyAction(second, mode: "redo")
    _ = try fresh.historyAction(path, mode: "undo")
    try check(
      try fresh.load(path).isEmpty
        && fresh.load(second).first.map(Annotation.decode)?.note == "第 2 条",
      "undo on another document preserves the current redo lineage")
    try check(
      try Data(contentsOf: file) == bytes
        && Data(contentsOf: root.appendingPathComponent(second)) == bytes,
      "repeated edits, undo and redo leave both source files unchanged")
  }
}
