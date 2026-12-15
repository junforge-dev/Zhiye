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
  var web: WKWebView!
  private let handler = ResourceHandler()
  private let prefs = UserDefaults.standard
  private let monitor = FolderMonitor()
  private let worker = DispatchQueue(label: "local.zhiye.index", qos: .userInitiated)
  private var supportFolder: URL!
  private var visibleNotes = Set<String>()
  private let searchQueue = DispatchQueue(label: "local.zhiye.search", qos: .utility)
  var current: Library { handler.library! }
  private var filters: [String] { prefs.stringArray(forKey: "filters") ?? defaultFilters }
  private var indexFile: URL { Bundle.main.resourceURL!.appendingPathComponent("web/index.html") }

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
    #endif
    config.websiteDataStore = .nonPersistent()
    config.setURLSchemeHandler(handler, forURLScheme: "paperres")
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "paper")
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    let size = NSScreen.main?.visibleFrame.size ?? CGSize(width: 1350, height: 900)
    window = ReaderWindow(
      contentRect: NSRect(
        x: 0, y: 0, width: min(size.width * 0.95, 1370), height: min(size.height - 62, 926)),
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false
    )
    window.contentView = web
    window.title = "纸页"
    window.setUpTitlebar()
    window.delegate = self
    window.htmlWheel = { [weak self] down in self?.send("htmlScroll", down ? "down" : "up") }
    window.minSize = NSSize(width: 450, height: 390)
    window.isReleasedWhenClosed = false
    window.center()
    window.setFrameAutosaveName("PaperReaderWindow")
    window.displayIfNeeded()
    let chrome = window.chrome
    let boot = "window.paperChrome = {leading: \(chrome["leading"]!), height: \(chrome["height"]!)}"
    config.userContentController.addUserScript(
      WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    menu()
    #if PREVIEW_TEST
      window.orderBack(nil)
    #else
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
    #endif
    web.loadFileURL(indexFile, allowingReadAccessTo: indexFile.deletingLastPathComponent())
  }

  func windowWillEnterFullScreen(_ notification: Notification) { window.hideControls(false) }
  func windowDidEnterFullScreen(_ notification: Notification) { updateChrome() }
  func windowDidExitFullScreen(_ notification: Notification) { updateChrome() }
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
    files.addItem(
      withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    let edit = group("编辑")
    for (name, key, selector) in [
      ("撤销", "z", "undo:"), ("剪切", "x", "cut:"), ("复制", "c", "copy:"), ("粘贴", "v", "paste:"),
      ("全选", "a", "selectAll:"),
    ] {
      edit.addItem(withTitle: name, action: NSSelectorFromString(selector), keyEquivalent: key)
    }
    edit.addItem(.separator())
    command(edit, "在本页查找…", "f", "find")
    command(edit, "搜索 Markdown 正文…", "f", "searchText")
    edit.items.last?.keyEquivalentModifierMask = [.command, .shift]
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
  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    switch item.representedObject as? String {
    case "typesetting": return markdown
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
    let lib = Library(url, filters: filters)
    handler.resetPage()
    handler.library = lib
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
      switch action {
      case "scan":
        let last = prefs.string(forKey: "last") ?? ""
        let storage = ReadingStore(support: supportFolder, root: lib.root)
        let style = prefs.dictionary(forKey: "style") ?? [:]
        let viewLayout = layout
        let isDemo = prefs.string(forKey: "folder") == nil
        worker.async {
          let result = Result { try lib.list() }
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
                "id": lib.id, "root": lib.root.path,
                "name": isDemo ? "示例笔记" : lib.root.lastPathComponent, "demo": isDemo,
                "files": files, "last": last, "reading": reading, "style": style, "layout": viewLayout,
                "filters": lib.filters,
                "error": error,
              ], nil)
          }
        }
      case "writeReading":
        guard let state = obj["state"] as? String else { reply(false, nil); return }
        if obj["forgetLast"] as? Bool == true { prefs.removeObject(forKey: "last") }
        let storage = ReadingStore(support: supportFolder, root: lib.root)
        worker.async {
          let result = Result { try storage.save(state) }
          DispatchQueue.main.async {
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
      case "read":
        worker.async {
          let result = Result { try lib.read(path) }
          DispatchQueue.main.async {
            switch result {
            case .success(let text): reply(text, nil)
            case .failure(let error): reply(nil, error.localizedDescription)
            }
          }
        }
      case "remember":
        _ = try lib.resolve(path)
        if !documentTypes.contains((path as NSString).pathExtension.lowercased()) {
          handler.resetPage()
        }
        prefs.set(path, forKey: "last")
        window.title = URL(fileURLWithPath: path).lastPathComponent + " — 纸页"
        reply(true, nil)
      case "layout":
        if let change = obj["layout"] as? [String: Any] {
          var next = layout
          if let width = change["sidebarWidth"] as? Int {
            next["sidebarWidth"] = max(0, min(540, width))
          }
          if let fixed = change["fixedTitle"] as? Bool {
            next["fixedTitle"] = fixed
            pinItem?.state = fixed ? .on : .off
          }
          if let dock = change["dockOutline"] as? Bool { next["dockOutline"] = dock }
          prefs.set(next, forKey: "layout")
        }
        reply(true, nil)
      case "titleLayout":
        hasDocument = obj["hasDocument"] as? Bool == true
        canGoBack = obj["canGoBack"] as? Bool == true
        canGoForward = obj["canGoForward"] as? Bool == true
        markdown = obj["markdown"] as? Bool == true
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
        if let settings = obj["style"] as? [String: Any] { prefs.set(settings, forKey: "style") }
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
        NSPasteboard.general.clearContents()
        reply(NSPasteboard.general.setString(text, forType: .string), nil)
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
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { startValidation() }
  #endif
}

let application = NSApplication.shared
let delegate = PaperApp()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
