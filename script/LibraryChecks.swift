import Foundation

@main
enum LibraryChecks {
  static func main() throws {
    let base = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
      .appendingPathComponent("case-" + UUID().uuidString)
    try fm.createDirectory(at: base, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: base) }
    let lib = Library(base, filters: defaultFilters)
    let files = [
      ".private.md", "asset/image.svg", "asset/skip.md", "Assets/Other.html", "images/图片 1.png",
      "想法.assets/skip.md", "文章/思路.MD", "文章/assets/内页.md", "文章/附录.html", "我的笔记.markdown",
      "articles/notes 1.md", "地理/图片#100%.md", "m/Docs.htm", "深层/图库.asset/skip.mdown",
      "node_modules/site.md",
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
    let custom = Library(base, filters: defaultFilters + ["文章", "art*"])
    let filtered = try custom.list()
    precondition(filtered.count == 3)
    let unfiltered = try Library(base, filters: []).list()
    precondition(unfiltered.count > result.count)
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
    print("OK")
  }
}
