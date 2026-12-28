import Cocoa
import WebKit

final class PaperApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate,
  WKScriptMessageHandlerWithReply, NSMenuItemValidation
{
  var window: ReaderWindow!
  private var pinItem: NSMenuItem?
  private var hasDocument = false
  private var markdown = false
  private var canGoBack = false
  private var canGoForward = false
  private var layout: [String: Any] { prefs.dictionary(forKey: "layout") ?? [:] }
  var web: ReaderWebView!
  private let handler = ResourceHandler()
  private let publisher = ShareBridge()
  private let demos = DemoDocuments()
  private let prefs = UserDefaults.standard
  private let monitor = FolderMonitor()
  private let worker = DispatchQueue(label: "local.zhiye.index", qos: .userInitiated)
  private let noteReader = DispatchQueue(label: "local.zhiye.current-note", qos: .userInitiated)
  private var openNote: OpenNoteLocation?
  private var supportFolder: URL!
  private(set) var reviews: ReviewBridge!
  private var reviewing = false
  private let annotationQueue = DispatchQueue(label: "local.zhiye.annotations", qos: .userInitiated)
  private var annotationWrites = 0
  private var annotationHistory = AnnotationHistory()
  private var inkEditing = false
  private var inkUndo = false
  private var inkRedo = false
  private var reviewUndo = false
  private var undoItem: NSMenuItem?
  private var redoItem: NSMenuItem?
  private var readingWrites = 0
  private var study: StudyMenu?
  private var visibleNotes = Set<String>()
  private let searchQueue = DispatchQueue(label: "local.zhiye.search", qos: .utility)
  var current: Library { handler.library! }
  private var filters: [String] { prefs.stringArray(forKey: "filters") ?? defaultFilters }
  private var indexFile: URL { Bundle.main.resourceURL!.appendingPathComponent("web/index.html") }

  // Keep automated launches independent of the user's saved window frame.
  private let testScreen: NSScreen? = {
    guard let name = ProcessInfo.processInfo.environment["ZHIYE_TEST_SCREEN"], !name.isEmpty
    else { return nil }
    return NSScreen.screens.first { $0.localizedName == name } ?? NSScreen.screens.first
  }()

  func positionReaderWindow() {
    if let area = testScreen?.visibleFrame {
      window.setFrameOrigin(
        NSPoint(
          x: area.midX - window.frame.width / 2,
          y: area.midY - window.frame.height / 2))
    } else {
      window.center()
    }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    let builtin = Bundle.main.resourceURL!.appendingPathComponent("examples")
    #if PREVIEW_TEST
      prefs.removePersistentDomain(forName: Bundle.main.bundleIdentifier!)
      let support = checksFolder.appendingPathComponent("Fixtures-" + UUID().uuidString)
    #else
      let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent(Bundle.main.bundleIdentifier!)
    #endif
    supportFolder = support
    reviews = ReviewBridge(support: support) { [weak self] kind, value in
      self?.send(kind, value)
    }
    if let path = prefs.string(forKey: "folder") {
      setLibrary(URL(fileURLWithPath: path))
    } else {
      let demo = support.appendingPathComponent("示例笔记")
      do {
        try fm.createDirectory(at: support, withIntermediateDirectories: true)
        if !fm.fileExists(atPath: demo.path) { try fm.copyItem(at: builtin, to: demo) }
        setLibrary(demo)
      } catch { setLibrary(builtin) }
    }
    let config = WKWebViewConfiguration()
    #if PREVIEW_TEST
      let probe =
        "window.problems=[]; window.onerror=(msg,url,line)=>window.problems.push([msg,url,line]); window.onunhandledrejection=e=>window.problems.push(String(e.reason))"
      config.userContentController.addUserScript(
        WKUserScript(source: probe, injectionTime: .atDocumentStart, forMainFrameOnly: true))
      if CommandLine.arguments.contains("--check-demos")
        || CommandLine.arguments.contains("--check-formats")
        || CommandLine.arguments.contains("--check-refresh")
        || CommandLine.arguments.contains("--check-annotations")
      {
        config.userContentController.addUserScript(
          WKUserScript(source: demoProbe, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
      }
    #endif
    config.websiteDataStore = .nonPersistent()
    config.setURLSchemeHandler(handler, forURLScheme: "paperres")
    config.setURLSchemeHandler(demos, forURLScheme: DemoDocuments.scheme)
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "paper")
    web = ReaderWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    let size = (testScreen ?? NSScreen.main)?.visibleFrame.size ?? CGSize(width: 1350, height: 900)
    window = ReaderWindow(
      contentRect: NSRect(
        x: 0, y: 0, width: min(size.width * 0.95, 1370), height: min(size.height - 62, 926)),
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false
    )
    window.contentView = web
    window.title = "纸页"
    window.setUpTitlebar()
    updateTheme(prefs.dictionary(forKey: "style")?["theme"] as? String)
    window.delegate = self
    window.htmlWheel = { [weak self] down in self?.send("htmlScroll", down ? "down" : "up") }
    window.minSize = NSSize(width: 450, height: 390)
    window.isReleasedWhenClosed = false
    positionReaderWindow()
    if testScreen == nil { window.setFrameAutosaveName("PaperReaderWindow") }
    window.displayIfNeeded()
    let chrome = window.chrome
    let boot =
      "window.paperSharing = true; window.paperAnnotations = true; window.paperReviews = true; window.paperInlineDemos = true; window.paperChrome = {leading: \(chrome["leading"]!), height: \(chrome["height"]!)}"
    config.userContentController.addUserScript(
      WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    menu()
    #if PREVIEW_TEST
      window.orderBack(nil)
    #else
      if testScreen != nil {
        window.orderFront(nil)
      } else {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
      }
    #endif
    web.loadFileURL(indexFile, allowingReadAccessTo: indexFile.deletingLastPathComponent())
  }

  private func updateTheme(_ theme: String?) {
    window.applyTheme(theme)
    // WebKit inherits the window's appearance, including system changes.
    web.syncUnderlay()
  }

  func windowWillEnterFullScreen(_ notification: Notification) {
    window.setFullScreenChrome(true)
  }
  func windowDidEnterFullScreen(_ notification: Notification) { updateChrome() }
  func windowDidExitFullScreen(_ notification: Notification) { restoreWindowedChrome() }
  func windowDidFailToEnterFullScreen(_ window: NSWindow) { restoreWindowedChrome() }
  private func restoreWindowedChrome() {
    window.setFullScreenChrome(false)
    updateChrome()
  }
  private func updateChrome() {
    if let data = try? JSONSerialization.data(withJSONObject: window.chrome),
      let value = String(data: data, encoding: .utf8)
    {
      send("chrome", value)
    }
  }

  private func menu() {
    let main = NSMenu()
    NSApp.mainMenu = main
    func group(_ name: String) -> NSMenu {
      let item = main.addItem(withTitle: name, action: nil, keyEquivalent: "")
      let m = NSMenu(title: name)
      item.submenu = m
      return m
    }
    let app = group("纸页")
    app.addItem(
      withTitle: "关于纸页", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "隐藏纸页", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(
      withTitle: "退出纸页", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let files = group("文件")
    func command(_ group: NSMenu, _ title: String, _ key: String, _ id: String) {
      let item = group.addItem(
        withTitle: title, action: #selector(menuAction(_:)), keyEquivalent: key)
      item.target = self
      item.representedObject = id
    }
    command(files, "打开文件夹…", "o", "choose")
    command(files, "在访达中显示", "j", "reveal")
    command(files, "刷新笔记库", "r", "reload")
    command(files, "收藏或取消收藏", "d", "favorite")
    files.addItem(.separator())
    let dataMenu = NSMenu(title: "学习数据")
    files.addItem(withTitle: "学习数据", action: nil, keyEquivalent: "").submenu = dataMenu
    command(dataMenu, "备份学习数据…", "", "studyBackup")
    command(dataMenu, "从备份恢复…", "", "studyRestore")
    command(dataMenu, "从旧笔记库迁移…", "", "studyMove")
    dataMenu.addItem(.separator())
    command(dataMenu, "撤销上次恢复或迁移…", "", "studyUndo")
    files.addItem(.separator())
    files.addItem(
      withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    let edit = group("编辑")
    undoItem = edit.addItem(
      withTitle: "撤销", action: NSSelectorFromString("undo:"), keyEquivalent: "z")
    redoItem = edit.addItem(
      withTitle: "重做", action: NSSelectorFromString("redo:"), keyEquivalent: "z")
    redoItem?.keyEquivalentModifierMask = [.command, .shift]
    edit.addItem(.separator())
    for (name, key, selector) in [
      ("剪切", "x", "cut:"), ("复制", "c", "copy:"), ("粘贴", "v", "paste:"),
      ("全选", "a", "selectAll:"),
    ] {
      edit.addItem(withTitle: name, action: NSSelectorFromString(selector), keyEquivalent: key)
    }
    edit.addItem(.separator())
    command(edit, "高亮", "1", "inkHighlight")
    command(edit, "下划线", "2", "inkUnderline")
    command(edit, "波浪线", "3", "inkWave")
    command(edit, "批注…", "4", "inkComment")
    edit.addItem(.separator())
    command(edit, "复制交互演示模板", "", "copyDemo")
    edit.addItem(.separator())
    command(edit, "在本页查找…", "f", "find")
    command(edit, "搜索 Markdown 正文…", "f", "searchText")
    edit.items.last?.keyEquivalentModifierMask = [.command, .shift]
    let review = group("复习")
    command(review, "添加复习…", "n", "reviewAdd")
    review.items.last?.keyEquivalentModifierMask = [.command, .shift]
    command(review, "打开复习", "r", "reviewToggle")
    review.items.last?.keyEquivalentModifierMask = [.command, .shift]
    review.addItem(.separator())
    command(review, "复习提醒…", "", "reviewReminder")
    let view = group("显示")
    command(view, "搜索笔记", "k", "search")
    command(view, "切换侧边栏", "b", "sidebar")
    command(view, "恢复默认侧栏宽度", "", "resetSidebar")
    command(view, "固定标题栏", "t", "pinTitle")
    pinItem = view.items.last
    pinItem?.keyEquivalentModifierMask = [.command, .shift]
    pinItem?.state = layout["fixedTitle"] as? Bool == false ? .off : .on
    view.addItem(.separator())
    command(view, "后退", "[", "back")
    command(view, "前进", "]", "forward")
    command(view, "阅读排版", ",", "typesetting")
    view.addItem(
      withTitle: "切换全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f"
    ).keyEquivalentModifierMask = [.control, .command]
    let windows = group("窗口")
    windows.addItem(
      withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    NSApp.windowsMenu = windows
  }
  // Restore the standard responder chain as soon as an input takes focus.
  // WebKit owns undo, redo and marked text inside editors, including IME.
  private var canMark: Bool { markdown && !reviewing && !inkEditing }

  private func routeUndo() {
    for (item, name, id, selector) in [
      (undoItem, "撤销", "inkUndo", "undo:"), (redoItem, "重做", "inkRedo", "redo:"),
    ] {
      guard let item else { continue }
      let annotating = canMark && (id == "inkUndo" ? inkUndo : inkRedo)
      let undoReview = id == "inkUndo" && reviewing && reviewUndo
      let title = name + (annotating ? "标注" : undoReview ? "复习操作" : "")
      guard item.title != title else { continue }
      item.title = title
      item.target = annotating || undoReview ? self : nil
      item.action = annotating || undoReview ? #selector(menuAction(_:)) : NSSelectorFromString(selector)
      item.representedObject = undoReview ? "reviewUndo" : annotating ? id : nil
    }
  }

  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    switch item.representedObject as? String {
    case "inkHighlight", "inkUnderline", "inkWave", "inkComment": return canMark
    case "inkUndo": return canMark && inkUndo
    case "inkRedo": return canMark && inkRedo
    case "reviewUndo": return reviewing && reviewUndo
    case "reviewToggle":
      item.title = reviewing ? "返回阅读" : "打开复习"
      return true
    case "typesetting": return markdown
    case "studyBackup", "studyRestore", "studyMove": return study == nil
    case "studyUndo":
      return study == nil
        && fm.fileExists(
          atPath: StudyTransfer(support: supportFolder, library: current).undoFile.path)
    case "back": return canGoBack
    case "forward": return canGoForward
    case "reveal", "find", "favorite": return hasDocument
    default: return true
    }
  }

  @objc private func menuAction(_ sender: NSMenuItem) {
    if let cmd = sender.representedObject as? String { send(cmd) }
  }
  func send(_ kind: String, _ value: String = "") {
    web?.callAsyncJavaScript(
      "window.paperEvent?.(kind, value)", arguments: ["kind": kind, "value": value], in: nil,
      in: .page, completionHandler: nil)
  }
  private func setLibrary(_ url: URL) {
    annotationHistory = AnnotationHistory()
    inkUndo = false
    inkRedo = false
    routeUndo()
    let lib = Library(url, filters: filters)
    var names = prefs.dictionary(forKey: "studyNames") as? [String: String] ?? [:]
    names[ReadingStore.libraryKey(lib.root)] = lib.root.pathComponents.suffix(2).joined(
      separator: "/")
    prefs.set(names, forKey: "studyNames")
    handler.resetPage()
    demos.reset()
    handler.library = lib
    openNote = nil
    visibleNotes.removeAll()
    monitor.watch(lib.root) { [weak self] paths, refresh in
      guard self?.current.id == lib.id else { return }
      var event: [String: Any] = ["paths": paths, "refresh": refresh, "id": lib.id]
      if let page = self?.handler.affectedPage(paths) { event["html"] = page }
      if let json = try? JSONSerialization.data(withJSONObject: event),
        let text = String(data: json, encoding: .utf8)
      {
        self?.send("changed", text)
      }
    }
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    guard
      reviews?.saving == true || annotationWrites > 0 || study?.committing == true
        || readingWrites > 0
    else { return .terminateNow }
    Task {
      // The time limit below applies to notification services. Never exit
      // between committing the three local study stores and the undo file.
      while study?.committing == true {
        try? await Task.sleep(nanoseconds: 30_000_000)
      }
      // Give an in-flight atomic write and its notification reconciliation a
      // chance to finish. A stalled OS service must not prevent shutdown.
      for _ in 0..<100 {
        if !reviews.saving && annotationWrites == 0 && study?.committing != true
          && readingWrites == 0
        {
          break
        }
        try? await Task.sleep(nanoseconds: 30_000_000)
      }
      sender.reply(toApplicationShouldTerminate: study?.committing != true)
    }
    return .terminateLater
  }

  func userContentController(
    _ uc: WKUserContentController, didReceive msg: WKScriptMessage,
    replyHandler reply: @escaping (Any?, String?) -> Void
  ) {
    guard msg.frameInfo.isMainFrame,
      msg.frameInfo.request.url?.standardizedFileURL == indexFile.standardizedFileURL,
      let obj = msg.body as? [String: Any], let action = obj["action"] as? String
    else {
      reply(nil, "无效请求")
      return
    }
    let lib = current
    let path = obj["path"] as? String ?? ""
    if let expected = obj["id"] as? String, expected != lib.id {
      reply(nil, "目录已切换")
      return
    }
    do {
      if study?.committing == true
        && ["writeReading", "reviewSave", "annotationSave", "choose", "filters"].contains(action)
      {
        throw ReaderError.message("正在合并学习数据，请稍后再试。")
      }
      switch action {
      case "share":
        guard obj["id"] as? String == lib.id, visibleNotes.contains(path), openNote?.path == path,
          !reviewing else { throw ReaderError.message("当前笔记已变更，请重新打开分享面板。") }
        publisher.handle(obj, library: lib, path: path, reply: reply)
      case "study":
        guard let command = obj["command"] as? String, obj["id"] as? String == lib.id,
          study == nil, window.attachedSheet == nil
        else { throw ReaderError.message("请先完成当前操作。") }
        let menu = StudyMenu(
          work: StudyTransfer(support: supportFolder, library: lib), window: window,
          visible: visibleNotes,
          names: prefs.dictionary(forKey: "studyNames") as? [String: String] ?? [:]
        ) { [weak self] in
          guard let self else { return false }
          return self.current.id == lib.id && self.annotationWrites == 0 && self.readingWrites == 0
            && !self.reviews.saving
        }
        study = menu
        Task { @MainActor in
          defer { self.study = nil }
          do {
            let result = try await menu.run(command)
            if result["reading"] != nil {
              self.annotationHistory = AnnotationHistory()
              self.inkUndo = false
              self.inkRedo = false
              self.routeUndo()
            }
            reply(result, nil)
          } catch is DecodingError {
            reply(nil, "学习数据格式有误，已保留本机记录。")
          } catch { reply(nil, error.localizedDescription) }
        }
      case "reviewControls":
        reviewUndo = obj["undo"] as? Bool == true
        routeUndo()
        reply(true, nil)
      case "inkControls":
        inkEditing = obj["editing"] as? Bool == true
        inkUndo = obj["undo"] as? Bool == true
        inkRedo = obj["redo"] as? Bool == true
        routeUndo()
        reply(true, nil)
      case "annotationLoad", "annotationPending", "annotationSave", "annotationHistory":
        guard obj["id"] as? String == lib.id, visibleNotes.contains(path),
          !documentTypes.contains((path as NSString).pathExtension.lowercased())
        else { throw ReaderError.message("请选择当前笔记库里的 Markdown 笔记。") }
        let store = AnnotationStore(
          support: supportFolder, library: lib, history: annotationHistory)
        let mode = obj["mode"] as? String ?? "state"
        let writing =
          action == "annotationSave" || (action == "annotationHistory" && mode != "state")
        if writing && study?.committing == true {
          throw ReaderError.message("正在合并学习数据，请稍后再试。")
        }
        if writing { annotationWrites += 1 }
        annotationQueue.async {
          let result: Result<Any, Error> = Result {
            if action == "annotationHistory" { return try store.historyAction(path, mode: mode) }
            if action == "annotationSave" { return try store.save(path, obj) }
            if action == "annotationPending" { return try store.pending(path) }
            return try store.load(path)
          }
          DispatchQueue.main.async {
            if writing { self.annotationWrites -= 1 }
            switch result {
            case .success(let value): reply(value, nil)
            case .failure(let error): reply(nil, error.localizedDescription)
            }
          }
        }
      case "reviewLoad", "reviewSave", "reviewStatus", "reviewRequest":
        reviews.handle(action, obj, reply: reply)
      case "scan":
        let location = openNote
        let last = prefs.string(forKey: "last") ?? ""
        let storage = ReadingStore(support: supportFolder, root: lib.root)
        let style = prefs.dictionary(forKey: "style") ?? [:]
        let viewLayout = layout
        let isDemo = prefs.string(forKey: "folder") == nil
        worker.async {
          var unavailable: [String] = []
          let result = Result { try lib.list { unavailable.append($0) } }
          let unreadable = unavailable
          let destination = try? location?.destination(in: lib, files: result.get())
          let reading = storage.load()
          DispatchQueue.main.async {
            let error: String
            let files: [String]
            switch result {
            case .success(let paths):
              files = paths
              if self.current.id == lib.id, self.current.filters == lib.filters {
                self.visibleNotes = Set(paths)
              }
              error = ""
            case .failure(let e):
              files = []
              error = e.localizedDescription
            }
            reply(
              [
                "id": lib.id, "root": lib.root.path, "reviewKey": ReadingStore.libraryKey(lib.root),
                "name": isDemo ? "示例笔记" : lib.root.lastPathComponent, "demo": isDemo,
                "files": files, "last": last, "reading": reading, "style": style,
                "movedFrom": destination == nil ? "" : (location?.path ?? ""),
                "movedTo": destination ?? "",
                "unreadable": unreadable,
                "layout": viewLayout,
                "filters": lib.filters,
                "error": error,
              ], nil)
          }
        }
      case "writeReading":
        guard let state = obj["state"] as? String else {
          reply(false, nil)
          return
        }
        if obj["forgetLast"] as? Bool == true { prefs.removeObject(forKey: "last") }
        let storage = ReadingStore(support: supportFolder, root: lib.root)
        readingWrites += 1
        worker.async {
          let result = Result { try storage.save(state) }
          DispatchQueue.main.async {
            self.readingWrites -= 1
            switch result {
            case .success: reply(true, nil)
            case .failure(let error): reply(nil, error.localizedDescription)
            }
          }
        }
      case "searchText":
        let visible = visibleNotes
        let paths = obj["paths"] as? [String] ?? []
        let query = obj["query"] as? String ?? ""
        searchQueue.async {
          let result = Result { try lib.search(query, paths: paths, visible: visible) }
          DispatchQueue.main.async {
            switch result {
            case .success(let response): reply(response, nil)
            case .failure(let error): reply(nil, error.localizedDescription)
            }
          }
        }
      case "htmlLoaded":
        reply(handler.loaded(path, version: obj["version"] as? Int ?? -1), nil)
      case "read", "readEmbedded":
        let attachment = action == "readEmbedded"
        var target = path
        if attachment {
          guard obj["id"] as? String == lib.id, visibleNotes.contains(path),
            !documentTypes.contains((path as NSString).pathExtension.lowercased()),
            let source = obj["attachment"] as? String
          else {
            reply(nil, "当前笔记已变更，请重新打开")
            return
          }
          target = source
        }
        // Never queue the open document behind a full directory traversal.
        (attachment ? worker : noteReader).async { [target] in
          let result = Result { try lib.read(target, htmlAttachment: attachment) }
          let location = !attachment && (try? result.get()) != nil
            ? OpenNoteLocation(path: target, url: lib.root.appendingPathComponent(target)) : nil
          DispatchQueue.main.async {
            if let location, self.current.id == lib.id, self.openNote?.path == target {
              self.openNote = location
            }
            switch result {
            case .success(let text): reply(text, nil)
            case .failure(let error): reply(nil, error.localizedDescription)
            }
          }
        }
      case "inlineDemo":
        guard obj["id"] as? String == lib.id, visibleNotes.contains(path),
          !documentTypes.contains((path as NSString).pathExtension.lowercased()),
          let document = obj["document"] as? String
        else {
          reply(nil, "当前笔记已变更，请重新打开")
          return
        }
        reply(demos.stage(document), nil)
      case "remember":
        openNote = OpenNoteLocation(path: path, url: try lib.resolve(path))
        demos.reset()
        if !documentTypes.contains((path as NSString).pathExtension.lowercased()) {
          handler.resetPage()
        }
        prefs.set(path, forKey: "last")
        if !reviewing { window.title = URL(fileURLWithPath: path).lastPathComponent + " — 纸页" }
        reply(true, nil)
      case "layout":
        if let change = obj["layout"] as? [String: Any] {
          var next = layout
          for key in ["sidebarWidth", "outlineWidth"] {
            if let width = change[key] as? Int { next[key] = max(0, min(540, width)) }
          }
          if let fixed = change["fixedTitle"] as? Bool {
            next["fixedTitle"] = fixed
            pinItem?.state = fixed ? .on : .off
          }
          for key in ["dockOutline", "outlineFolded"] {
            if let value = change[key] as? Bool { next[key] = value }
          }
          prefs.set(next, forKey: "layout")
        }
        reply(true, nil)
      case "titleLayout":
        let showingReview = obj["reviewing"] as? Bool == true
        if reviewing != showingReview {
          reviewing = showingReview
          let last = prefs.string(forKey: "last") ?? ""
          window.title =
            reviewing
            ? "复习 — 纸页"
            : (last.isEmpty ? "纸页" : URL(fileURLWithPath: last).lastPathComponent + " — 纸页")
        }
        hasDocument = obj["hasDocument"] as? Bool == true
        canGoBack = obj["canGoBack"] as? Bool == true
        canGoForward = obj["canGoForward"] as? Bool == true
        markdown = obj["markdown"] as? Bool == true
        routeUndo()
        window.dragZones = (obj["zones"] as? [[Double]] ?? []).compactMap { r in
          guard r.count == 4, r[2] > 0, r[3] > 0 else { return nil }
          return CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
        }
        if !window.styleMask.contains(.fullScreen) {
          window.hideControls(obj["hideButtons"] as? Bool == true)
        }
        window.trackHTML = obj["trackHTML"] as? Bool == true
        window.htmlStart = obj["start"] as? Double ?? 0
        reply(true, nil)
      case "style":
        if let settings = obj["style"] as? [String: Any] {
          prefs.set(settings, forKey: "style")
          updateTheme(settings["theme"] as? String)
        }
        reply(true, nil)
      case "filters":
        if let rules = obj["filters"] as? [String] {
          prefs.set(rules, forKey: "filters")
          // Filtering is a view change. Keep the current root, resource URLs and history.
          handler.library?.filters = rules
          visibleNotes.removeAll()
        }
        reply(true, nil)
      case "choose":
        let panel = NSOpenPanel()
        panel.title = "打开笔记文件夹"
        panel.prompt = "打开"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: window) { response in
          guard response == .OK, let url = panel.url else {
            reply(false, nil)
            return
          }
          self.prefs.set(url.path, forKey: "folder")
          self.prefs.removeObject(forKey: "last")
          self.setLibrary(url)
          reply(true, nil)
        }
      case "typora":
        let file = try lib.resolve(path)
        guard !documentTypes.contains(file.pathExtension.lowercased()),
          let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "abnerworks.Typora")
        else {
          throw ReaderError.message("未找到 Typora，可在访达中打开原文件")
        }
        NSWorkspace.shared.open([file], withApplicationAt: app, configuration: .init()) { _, e in
          if let e { reply(nil, e.localizedDescription) } else { reply(true, nil) }
        }
      case "reveal":
        let file = try lib.resolve(path)
        NSWorkspace.shared.activateFileViewerSelecting([file])
        reply(true, nil)
      case "find":
        let config = WKFindConfiguration()
        config.backwards = obj["backwards"] as? Bool ?? false
        config.wraps = true
        web.find(obj["text"] as? String ?? "", configuration: config) { match in
          reply(match.matchFound, nil)
        }
      case "copy":
        guard let text = obj["text"] as? String else {
          reply(false, nil)
          return
        }
        #if PREVIEW_TEST
          let board = validationBoard
        #else
          let board = NSPasteboard.general
        #endif
        board.clearContents()
        reply(board.setString(text, forType: .string), nil)
      case "external":
        guard let url = URL(string: path),
          ["https", "http"].contains(url.scheme?.lowercased() ?? "")
        else { throw URLError(.unsupportedURL) }
        reply(NSWorkspace.shared.open(url), nil)
      default: reply(nil, "未知操作")
      }
    } catch { reply(nil, error.localizedDescription) }
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = action.request.url else {
      decisionHandler(.cancel)
      return
    }
    // An embedded demo cannot navigate to another note or open a browser.
    // Initial frame loads are only permitted from the trusted reader page.
    if url.scheme == DemoDocuments.scheme {
      let initial =
        action.targetFrame?.isMainFrame == false && action.sourceFrame.isMainFrame
        && action.sourceFrame.request.url?.standardizedFileURL == indexFile.standardizedFileURL
        && demos.contains(url)
      decisionHandler(initial ? .allow : .cancel)
      return
    }
    if action.sourceFrame.request.url?.scheme == DemoDocuments.scheme {
      decisionHandler(.cancel)
      return
    }
    if action.targetFrame?.isMainFrame == true && url.isFileURL
      && url.standardizedFileURL == indexFile.standardizedFileURL
    {
      decisionHandler(.allow)
      return
    }
    if action.navigationType == .linkActivated {
      if url.scheme == "paperres", url.host == current.id,
        noteTypes.contains(url.pathExtension.lowercased())
      {
        if url.path == action.sourceFrame.request.url?.path && url.fragment != nil {
          decisionHandler(.allow)
          return
        }
        send("navigate", String(url.path.dropFirst()))
      } else if ["https", "http"].contains(url.scheme?.lowercased() ?? "") {
        NSWorkspace.shared.open(url)
      }
      decisionHandler(.cancel)
      return
    }
    if action.targetFrame?.isMainFrame == false
      && (url.absoluteString == "about:blank"
        || (url.scheme == "paperres" && url.host == current.id
          && documentTypes.contains(url.pathExtension.lowercased())))
    {
      decisionHandler(.allow)
      return
    }
    decisionHandler(.cancel)
  }

  #if PREVIEW_TEST
    func setTestLibrary(_ url: URL) {
      precondition(url.deletingLastPathComponent().path == supportFolder.path)
      setLibrary(url)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { startValidation() }
  #endif
}

let application = NSApplication.shared
let delegate = PaperApp()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
