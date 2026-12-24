import Foundation

@main
enum LibraryChecks {
  static func main() throws {
    let base = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
      .appendingPathComponent("case-" + UUID().uuidString)
    try fm.createDirectory(at: base, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: base) }
    let lib = Library(base, filters: defaultFilters)
    let temp = fm.temporaryDirectory.appendingPathComponent("watch-" + UUID().uuidString)
    try fm.createDirectory(at: temp, withIntermediateDirectories: false)
    defer { try? fm.removeItem(at: temp) }
    let tempRoot = Library(temp, filters: []).root
    let watched = FolderEventRoot(tempRoot)
    let physical = realpath(temp.path, nil)!
    defer { free(physical) }
    let attachment = ".assets/演示 1.html"
    for name in [String(cString: physical), tempRoot.path] {
      precondition(watched.relativePath(name + "/" + attachment) == attachment)
      precondition(watched.relativePath(name + "-other/" + attachment) == nil)
    }
    print("OK: folder events use either spelling of the root, even for removed attachments")
    let files = [
      ".private.md", "asset/image.svg", "asset/skip.md", "Assets/Other.html", "images/图片 1.png",
      "想法.assets/skip.md", "文章/思路.MD", "文章/assets/内页.md", "文章/附录.html", "我的笔记.markdown",
      "articles/notes 1.md", "地理/图片#100%.md", "m/Docs.htm", "深层/图库.asset/skip.mdown",
      "node_modules/site.md", ".assets/示意图/插图.png", "文章/.asset/test.SVG", ".assets/hidden.md",
      ".git/photo.png", ".assets/.secret/test.png", ".assets/site.js", ".assets/.private.png",
    ]
    func write(_ path: String, _ text: String = "") throws {
      let url = base.appendingPathComponent(path)
      try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data(text.utf8).write(to: url)
    }
    for name in files { try write(name, "# " + name) }
    try fm.createSymbolicLink(
      at: base.appendingPathComponent("Link.md"),
      withDestinationURL: base.appendingPathComponent("文章/思路.MD"))
    try fm.createSymbolicLink(
      at: base.appendingPathComponent("Alias"),
      withDestinationURL: base.appendingPathComponent("文章"))
    try fm.createSymbolicLink(
      at: base.appendingPathComponent(".assets/link.png"),
      withDestinationURL: base.appendingPathComponent("images/图片 1.png"))
    try write(".assets/演示 实验.htm", "<canvas></canvas>")
    try write("文章/.asset/数据.HTML", "<p>test</p>")
    try write(".git/hidden.html")
    try fm.createSymbolicLink(
      at: base.appendingPathComponent(".assets/link.html"),
      withDestinationURL: base.appendingPathComponent("文章/附录.html"))
    let result = try lib.list()
    let expected = [
      "文章/思路.MD", "文章/附录.html", "我的笔记.markdown", "articles/notes 1.md", "地理/图片#100%.md",
      "m/Docs.htm",
    ]
    print("List:", result.sorted())
    precondition(Set(result) == Set(expected))
    for item in expected {
      let src = try lib.read(item)
      precondition(src == "# " + item)
    }
    for item in [
      "../outsider.md", ".private.md", "images/图片 1.png", "Link.md", "Alias/思路.MD", "/etc/passwd",
      "asset//image.svg",
    ] {
      precondition((try? lib.resolve(item)) == nil)
    }
    let asset = try lib.resolve("asset/image.svg", notesOnly: false)
    precondition(fm.fileExists(atPath: asset.path))
    for item in [".assets/示意图/插图.png", "文章/.asset/test.SVG"] {
      let image = try lib.resolve(item, notesOnly: false)
      precondition(image.path == lib.root.appendingPathComponent(item).path)
      precondition((try? lib.resolve(item)) == nil)
    }
    for item in [
      ".assets/hidden.md", ".assets/site.js", ".assets/link.png", ".assets/.secret/test.png",
      ".assets/.private.png", ".git/photo.png", ".assets/../images/图片 1.png", "./images/图片 1.png",
    ] {
      precondition((try? lib.resolve(item, notesOnly: false)) == nil)
    }
    precondition((try? lib.read(".assets/hidden.md")) == nil)
    for path in [".assets/演示 实验.htm", "文章/.asset/数据.HTML"] {
      precondition((try? lib.read(path)) == nil)
      precondition((try? lib.resolve(path, notesOnly: false)) == nil)
      precondition((try? lib.read(path, htmlAttachment: true))?.hasPrefix("<") == true)
    }
    for path in [".assets/link.html", ".git/hidden.html", "文章/思路.MD", ".assets/site.js",
      "Alias/附录.html", "文章/../文章/附录.html", ".asset/.private.html", "/tmp/doc.htm"] {
      precondition((try? lib.read(path, htmlAttachment: true)) == nil)
    }
    print("OK: hidden HTML attachments are only readable through the dedicated local loader")
    let custom = Library(base, filters: defaultFilters + ["文章", "art*"])
    let filtered = try custom.list()
    precondition(filtered.count == 3)
    let visible = Set(result)
    try write("文章/思路.MD", "🌙中文 CaseSensitive 有内容")
    let search = try lib.search("casesensitive", paths: ["文章/思路.MD", "asset/skip.md", "文章/附录.html"], visible: visible)
    let hits = search["hits"] as! [[String: String]]
    precondition(hits.count == 1 && hits.first?["match"] == "CaseSensitive")
    precondition(hits.first?["before"] == "🌙中文 " && hits.first?["after"] == " 有内容")
    let excluded = try lib.search("#", paths: ["文章/附录.html", "asset/skip.md", "Link.md"], visible: visible)
    precondition((excluded["hits"] as? [[String: String]])?.isEmpty == true)
    precondition((try? lib.search("a", paths: Array(repeating: "a.md", count: 49), visible: visible)) == nil)
    let testSupport = base.appendingPathComponent(".testSupport")
    let storage = ReadingStore(support: testSupport, root: base)
    try storage.save("first")
    try storage.save("second")
    precondition(ReadingStore(support: testSupport, root: base).load() == "second")
    precondition(ReadingStore(support: testSupport, root: base.appendingPathComponent("文章")).load() == "")
    precondition((try? storage.save(String(repeating: "甲", count: 400000))) == nil)
    precondition(storage.load() == "second")
    print("OK: body search, hidden sources, snapshot persistence and isolation")
    // Neither file moves nor an editor's replace-on-save operation should
    // send the reader to an unrelated item in its history.
    do {
      let path = "刷新/原分类/笔记.md"
      try write(path, "# 原文")
      let original = try lib.resolve(path)
      let open = OpenNoteLocation(path: path, url: original)
      let renamed = "刷新/原分类/已改名.md"
      try fm.moveItem(at: original, to: base.appendingPathComponent(renamed))
      let names = try lib.list()
      precondition(open.destination(in: lib, files: names) == renamed)
      precondition(open.destination(in: lib, files: ["其他/已改名.md"]) == nil)
      let active = OpenNoteLocation(path: renamed, url: try lib.resolve(renamed))
      try fm.moveItem(at: base.appendingPathComponent("刷新/原分类"),
                      to: base.appendingPathComponent("刷新/新分类"))
      let moved = "刷新/新分类/已改名.md"
      try Data("# 新文".utf8).write(to: base.appendingPathComponent(moved), options: .atomic)
      let rescanned = try lib.list()
      precondition(active.destination(in: lib, files: rescanned) == moved)
      precondition(active.destination(in: lib, files: [renamed, moved]) == nil)
      try fm.removeItem(at: base.appendingPathComponent("刷新"))
      precondition(active.destination(in: lib, files: ["其他/已改名.md"]) == nil)
      print("OK: same note after rename and atomic rewrite, limited to visible notes in the library")
    }
    let unfiltered = try Library(base, filters: []).list()
    precondition(unfiltered.count > result.count && !unfiltered.contains(".assets/hidden.md"))
    let folder = base.appendingPathComponent("大量测试")
    try fm.createDirectory(at: folder, withIntermediateDirectories: true)
    let blob = Data("# 测试条目\n\n用于检验文章读取。".utf8)
    for n in 0..<10000 {
      try blob.write(to: folder.appendingPathComponent("笔记-\(n).md"))
    }
    print("test files generated")
    for _ in 0...2 {
      let start = ProcessInfo.processInfo.systemUptime
      let paths = try lib.list()
      print(
        "indexed", paths.count, "files in",
        Int((ProcessInfo.processInfo.systemUptime - start) * 1000), "ms")
      precondition(paths.count == 10006)
    }
    let indexed = try lib.list()
    let visibleBatch = Set(indexed)
    let began = ProcessInfo.processInfo.systemUptime
    var cursor = 0
    while cursor < indexed.count {
      let paths = Array(indexed[cursor..<min(cursor + 48, indexed.count)])
      let result = try lib.search("这段文字在测试目录中不存在", paths: paths, visible: visibleBatch)
      let checked = result["processed"] as! Int
      precondition(checked > 0 && checked <= paths.count)
      precondition((result["hits"] as! [[String: String]]).isEmpty)
      cursor += checked
    }
    print("text search", cursor, "paths in", Int((ProcessInfo.processInfo.systemUptime - began) * 1000), "ms")
    print("OK")
  }
}
