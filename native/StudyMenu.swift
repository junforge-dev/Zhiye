import AppKit

// All file selection and confirmation belongs to the host, never a note.
@MainActor
final class StudyMenu {
  private let work: StudyTransfer
  private let window: NSWindow
  private let visible: Set<String>
  private let names: [String: String]
  private let stillHere: () -> Bool
  var committing = false

  init(
    work: StudyTransfer, window: NSWindow, visible: Set<String>, names: [String: String],
    stillHere: @escaping () -> Bool
  ) {
    self.work = work
    self.window = window
    self.visible = visible
    self.names = names
    self.stillHere = stillHere
  }

  private func save() async throws -> [String: String] {
    let panel = NSSavePanel()
    panel.allowedContentTypes = [StudyFile.contentType]
    panel.prompt = "保存备份"
    panel.message = "包含当前笔记库的标注、收藏、续读位置和本机全部复习。笔记与附件需另存。"
    let date = Date().formatted(.iso8601.year().month().day())
    panel.nameFieldStringValue =
      "纸页-" + work.library.root.lastPathComponent + "-" + date + ".zhiyedata"
    guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url else { return [:] }
    guard stillHere() else { throw ReaderError.message("目录已切换，请重试。") }
    try await Task.detached(priority: .userInitiated) { [work] in
      try work.backup().write(to: url)
    }.value
    return ["message": "学习数据已备份 · " + url.lastPathComponent]
  }

  private func source() async throws -> (StudySnapshot, String)? {
    let list = try await Task.detached(priority: .userInitiated) { [work, visible] in
      try work.sources(visible: visible)
    }.value
    guard !list.isEmpty else { throw ReaderError.message("这台 Mac 上没有其他笔记库的学习记录。") }
    let labels = list.map { names[$0.key] ?? ($0.example as NSString).lastPathComponent }
    let counts = Dictionary(grouping: labels, by: { $0 })
    let titles = list.enumerated().map { i, item in
      var label = labels[i]
      if (counts[label]?.count ?? 0) > 1 || names[item.key] == nil, let date = item.modified {
        label += " · " + date.formatted(date: .numeric, time: .shortened)
      }
      return label + " · " + String(item.matching) + " / " + String(item.total) + " 篇同路径"
    }
    var index = 0
    if list.count > 1 {
      let chooser = NSAlert()
      chooser.messageText = "选择旧笔记库"
      chooser.informativeText = "当前目录为「" + work.library.root.lastPathComponent + "」。下一步可以核对迁移内容。"
      let options = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 340, height: 30))
      options.setAccessibilityLabel("旧笔记库")
      for (i, title) in titles.enumerated() { options.addItem(withTitle: "\(i+1). " + title) }
      chooser.accessoryView = options
      chooser.addButton(withTitle: "预览")
      chooser.addButton(withTitle: "取消")
      guard await chooser.beginSheetModal(for: window) == .alertFirstButtonReturn else {
        return nil
      }
      index = options.indexOfSelectedItem
    }
    guard list.indices.contains(index) else { return nil }
    let selected = list[index]
    let data = try await Task.detached(priority: .userInitiated) { [work] in
      try work.origin(selected.key)
    }.value
    return (data, titles[index] + "\n例如 " + selected.example)
  }

  private func open() async throws -> (StudySnapshot, String)? {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [StudyFile.contentType]
    panel.allowsMultipleSelection = false
    panel.canChooseDirectories = false
    panel.prompt = "预览"
    panel.message = "选择纸页备份，预览将合并到当前笔记库的学习数据。"
    guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url else { return nil }
    let file = try await Task.detached(priority: .userInitiated) { try StudyFile.read(url) }.value
    return (file.snapshot, file.name + " · " + url.lastPathComponent)
  }

  static func summary(_ plan: StudyPlan, source: String, undo: Bool) -> String {
    if undo {
      return "恢复到上一次合并前的标注、收藏、续读和复习记录。不会改动笔记文件。"
    }
    var lines = [source, ""]
    let counts = [
      (plan.newMarks, "条标注"), (plan.newFavorites, "篇收藏"),
      (plan.newRecent, "条续读记录"), (plan.newReviews, "项复习"),
    ]
    .filter { $0.0 > 0 }.map { "\($0.0) \($0.1)" }
    if !counts.isEmpty { lines.append("补入 " + counts.joined(separator: "、") + "。") }
    if plan.redirected > 0 { lines.append("\(plan.redirected) 项复习的关联将指向当前笔记库。") }
    if plan.missing > 0 { lines.append("有 \(plan.missing) 篇笔记暂时不可见，相关记录仍会保留。") }
    if plan.skippedRecent > 0 { lines.append("续读最多保留 100 篇，本次跳过 \(plan.skippedRecent) 篇。") }
    lines += ["", "同一记录保留本机修改。笔记文件不变，可从本菜单撤销。"]
    return lines.joined(separator: "\n")
  }

  func run(_ command: String) async throws -> [String: String] {
    if command == "studyBackup" { return try await save() }
    let undo = command == "studyUndo"
    let plan: StudyPlan
    var title = ""
    if undo {
      plan = try await Task.detached(priority: .userInitiated) { [work] in try work.previewUndo() }
        .value
    } else {
      let input: (StudySnapshot, String)?
      if command == "studyMove" {
        input = try await source()
      } else if command == "studyRestore" {
        input = try await open()
      } else {
        return [:]
      }
      guard let (snapshot, label) = input else { return [:] }
      title = label
      plan = try await Task.detached(priority: .userInitiated) { [work, visible] in
        try work.preview(snapshot, visible: visible)
      }.value
    }
    guard plan.changed else {
      return [
        "message": plan.skippedRecent > 0
          ? "续读已满 100 篇，跳过 \(plan.skippedRecent) 篇。其他记录已是最新。" : "当前笔记库没有需要合并的记录。"
      ]
    }
    let name = names[work.key] ?? work.library.root.lastPathComponent
    let confirm = NSAlert()
    confirm.messageText = undo ? "撤销「\(name)」上次的恢复或迁移？" : "将学习数据合并到「\(name)」？"
    confirm.informativeText = Self.summary(plan, source: title, undo: undo)
    confirm.addButton(withTitle: undo ? "撤销上次合并" : "合并到当前库")
    confirm.addButton(withTitle: "取消")
    guard await confirm.beginSheetModal(for: window) == .alertFirstButtonReturn else { return [:] }
    guard stillHere() else { throw ReaderError.message("当前笔记库已变化，请重新预览。") }
    committing = true
    defer { committing = false }
    let updated = try await Task.detached(priority: .userInitiated) { [work] in
      let reading = try plan.after.reading.json()
      try work.apply(plan, undo: undo)
      return reading
    }.value
    return ["message": undo ? "已撤销上次合并" : "学习数据已合并，可在「文件 → 学习数据」中撤销。", "reading": updated]
  }
}
