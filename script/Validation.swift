#if PREVIEW_TEST
  import AppKit
  import WebKit

  let checksFolder = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().appendingPathComponent("qa")
  let logURL = checksFolder.appendingPathComponent("validation.log")
  var checksStarted = false
  func output(_ value: String) {
    let existing = (try? String(contentsOf: logURL, encoding: .utf8)) ?? ""
    try? (existing + value + "\n").write(to: logURL, atomically: true, encoding: .utf8)
  }

  extension PaperApp {
    @MainActor func startValidation() {
      guard !checksStarted else { return }
      checksStarted = true
      Task { @MainActor in
        do {
          try await runChecks()
          try "ok".write(
            to: checksFolder.appendingPathComponent("validation-end.txt"), atomically: true,
            encoding: .utf8)
        } catch {
          output(String(describing: error))
          try? "failed".write(
            to: checksFolder.appendingPathComponent("validation-end.txt"), atomically: true,
            encoding: .utf8)
        }
        NSApp.terminate(nil)
      }
    }
    @MainActor func capture(_ name: String) async throws {
      let conf = WKSnapshotConfiguration()
      conf.afterScreenUpdates = true
      conf.snapshotWidth = NSNumber(value: web.bounds.width / (window.backingScaleFactor))
      let image = try await web.takeSnapshot(configuration: conf)
      let data = NSBitmapImageRep(data: image.tiffRepresentation!)!.representation(
        using: .png, properties: [:])!
      try data.write(to: checksFolder.appendingPathComponent(name + ".png"))
    }
    @MainActor func runChecks() async throws {
      try "".write(to: logURL, atomically: true, encoding: .utf8)
      func pause(_ ms: Int = 300) async throws {
        try await Task.sleep(nanoseconds: UInt64(ms) * 1_000_000)
      }
      func js(_ code: String) async throws {
        let value = try await web.evaluateJavaScript(code)
        if let value { output("\(value)") }
      }
      func click(_ selector: String) async throws {
        try await js("document.querySelector('\(selector)').click()")
        try await pause()
      }
      func clickFile(_ name: String) async throws {
        try await js(
          "Array.from(document.querySelectorAll('.tree-row')).find(x=>x.textContent==='\(name)').click()"
        )
        try await pause(550)
      }
      window.setContentSize(NSSize(width: 1536, height: 1024))
      window.center()
      window.orderFrontRegardless()
      try await pause(900)
      try await js(
        "JSON.stringify([location.href,document.title,document.body.innerText.slice(0,820),window.problems,innerWidth,innerHeight])"
      )
      try await capture("wk-desktop")
      func check(_ condition: Bool, _ what: String) throws {
        guard condition else { throw ReaderError.message("FAIL: " + what) }
        output("PASS " + what)
      }
      func checkJS(_ code: String, _ what: String) async throws {
        let result = try await web.evaluateJavaScript("Boolean(" + code + ")")
        try check(result as? Bool == true, what)
      }
      func center(_ selector: String) async throws -> CGPoint {
        let raw = try await web.evaluateJavaScript(
          "(()=>{const r=document.querySelector('\(selector)').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()"
        )
        let coords = raw as! [Double]
        return CGPoint(x: coords[0], y: coords[1])
      }
      func mouse(_ type: NSEvent.EventType, _ p: CGPoint) {
        let position = CGPoint(x: p.x, y: window.frame.height - p.y)
        if let event = NSEvent.mouseEvent(
          with: type, location: position, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseUp ? 0 : 1)
        {
          switch type {
          case .mouseMoved: web.mouseMoved(with: event)
          case .leftMouseDown: web.mouseDown(with: event)
          case .leftMouseDragged: web.mouseDragged(with: event)
          case .leftMouseUp: web.mouseUp(with: event)
          default: window.sendEvent(event)
          }
        }
      }
      func pointerClick(_ selector: String) async throws {
        let p = try await center(selector)
        mouse(.leftMouseDown, p)
        try await pause(35)
        mouse(.leftMouseUp, p)
        try await pause(240)
      }
      func pointerDrag(_ delta: CGFloat) async throws {
        let start = try await center(".sidebar-grip")
        mouse(.leftMouseDown, start)
        try await pause(80)
        for i in 1...8 {
          mouse(.leftMouseDragged, CGPoint(x: start.x + delta * Double(i) / 8, y: start.y))
          try await pause(35)
        }
        mouse(.leftMouseUp, CGPoint(x: start.x + delta, y: start.y))
        try await pause(220)
      }
      func nativeWindow(_ name: String) async throws {
        // Optional whole-window capture. Restrict it to this verification window.
        guard window.windowNumber > 0 else { return }
        output("SNAP \(window.windowNumber) \(name)")
        try await pause(480)
      }
      output("chrome \(window.chrome), drag zones \(window.dragZones)")
      try check(
        window.titleVisibility == .hidden && window.styleMask.contains(.fullSizeContentView),
        "unified window")
      try await checkJS(
        "document.querySelector('.crumb-current').textContent==='读书笔记' && document.querySelectorAll('header').length===1",
        "one path, deduplicated title")
      try await checkJS(
        "document.querySelector('main').dataset.fixed==='true'", "pinned by default")
      try check(window.dragZones.count == 2, "window drag areas")
      let barCenter = try await center(".outline-btn")
      for kind in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
        let button = window.standardWindowButton(kind)!
        let rect = button.convert(button.bounds, to: nil)
        let hit = web.superview!.hitTest(CGPoint(x: rect.midX, y: rect.midY))
        try check(
          abs(window.frame.height - rect.midY - barCenter.y) < 3 && hit === button,
          "window button centered and clickable")
      }
      for selector in [
        ".sidebar-top button", ".open-folder", ".refresh-library", ".aa", ".outline-btn",
        "header .external", ".favorite-note",
        ".sidebar-grip",
      ] {
        let pt = try await center(selector)
        let target = web.superview!.hitTest(CGPoint(x: pt.x, y: window.frame.height - pt.y))
        try check(
          (target === web || target?.isDescendant(of: web) == true)
            && !window.dragZones.contains(where: { $0.contains(pt) }), "hit target \(selector)")
      }
      try await checkJS(
        "!document.querySelector('.brand,aside footer,.pin-title,.settings-menu,.library-menu') && !document.querySelector('aside').innerText.includes('纸页') && document.querySelectorAll('.open-folder').length===1 && document.querySelectorAll('button[aria-label=隐藏目录]').length===1",
        "no redundant commands, app title or settings footer")
      try await nativeWindow("desktop")
      try await pointerDrag(80)
      try await js(
        "JSON.stringify(['drag', document.querySelector('aside').offsetWidth,window.problems])"
      )
      try await checkJS("document.querySelector('aside').offsetWidth===400", "native divider drag")
      try check(
        UserDefaults.standard.dictionary(forKey: "layout")?["sidebarWidth"] as? Int == 400,
        "persist sidebar width")
      try await capture("wk-wider")
      try await nativeWindow("wide")
      send("pinTitle")
      try await pause(200)
      web.reload()
      try await pause(550)
      for _ in 0..<20 {
        if (try? await web.evaluateJavaScript("!!document.querySelector('article[data-ready]')"))
          as? Bool == true
        {
          break
        }
        try await pause(100)
      }
      try await checkJS(
        "document.querySelector('aside').offsetWidth===400 && document.querySelector('main').dataset.fixed==='false'",
        "restored layout from preferences on reload")
      send("pinTitle")
      try await pause(150)
      send("resetSidebar")
      try await pause()
      try await checkJS(
        "document.querySelector('aside').offsetWidth===320", "restore adaptive width")
      try await js("document.querySelector('.scroller').scrollTop=185")
      try await pause()
      try await checkJS(
        "document.querySelector('header').getBoundingClientRect().top===0 && document.querySelector('.crumb-current').textContent==='阅读的节奏.md'",
        "filename takes over after heading scrolls off")
      try await capture("wk-pinned")
      try await nativeWindow("pinned")
      let viewMenu = NSApp.mainMenu?.item(withTitle: "显示")?.submenu
      if let pin = viewMenu?.indexOfItem(withTitle: "固定标题栏"), pin >= 0 {
        viewMenu?.performActionForItem(at: pin)
      }
      try await pause()
      try await checkJS(
        "document.querySelector('main').dataset.fixed==='false'", "toggle fixed title via View menu"
      )
      try check(
        UserDefaults.standard.dictionary(forKey: "layout")?["fixedTitle"] as? Bool == false,
        "persist pin")
      mouse(.mouseMoved, CGPoint(x: 815, y: 450))
      try await pause(150)
      try await js("document.querySelector('.scroller').scrollTop=320")
      try await pause()
      try await js(
        "JSON.stringify(['bar',document.querySelector('header').matches(':hover'),document.querySelector('main').hasAttribute('data-retracted'),document.querySelector('header').getBoundingClientRect().bottom,window.problems])"
      )
      try await checkJS(
        "document.querySelector('header').getBoundingClientRect().bottom<2", "auto hide on down")
      try await js("document.querySelector('.scroller').scrollTop=165")
      try await pause()
      try await checkJS(
        "document.querySelector('header').getBoundingClientRect().top===0", "auto reveal on up")
      send("sidebar")
      try await pause()
      try await js("document.querySelector('.scroller').scrollTop=320")
      try await pause()
      try check(
        window.standardWindowButton(.closeButton)?.isHidden == true,
        "no overlaid controls while reading with both bars hidden")
      try await js("document.querySelector('.scroller').scrollTop=0")
      try await pause()
      try check(
        window.standardWindowButton(.closeButton)?.isHidden == false, "restore native controls")
      send("sidebar")
      try await pause()
      send("pinTitle")
      try await pause()
      try await js("document.querySelector('.scroller').scrollTop=0")
      try await pause()
      // Measure every animation frame, including the first one after opening.
      try await js(
        """
        (() => {
          const pane=document.querySelector('.scroller')
          const article=document.querySelector('article')
          const marker=[...article.children].find(node=>node.getBoundingClientRect().bottom>62)
          window.measurePage=()=>JSON.stringify([article.getBoundingClientRect().left,article.offsetWidth,marker.getBoundingClientRect().top,pane.scrollTop,pane.scrollHeight,document.querySelector('header').getBoundingClientRect().top])
          window.beforeTools=measurePage()
          window.motionErrors=[]
          window.framesChecked=0
          window.watchTools=true
          const capture=()=>{
            if(!window.watchTools)return
            window.framesChecked++
            const box=document.querySelector('.reading-panel')?.getBoundingClientRect()
            if(box&&!window.toolBox) window.toolBox=[box.x,box.y,box.width].join(',')
            if(window.beforeTools!==measurePage()||(box&&window.toolBox!==[box.x,box.y,box.width].join(',')))window.motionErrors.push(measurePage())
            requestAnimationFrame(capture)
          }
          capture()
        })()
        """)
      try await pointerClick(".outline-btn")
      try await checkJS(
        "document.querySelector('.reading-panel nav.outline .dock-outline') && !document.querySelector('header .dock-outline, header .pin-title')",
        "pin is inside the floating outline")
      try await capture("wk-outline-open")
      try await nativeWindow("outline-open")
      try await pointerClick(".aa")
      try await checkJS(
        "!!document.querySelector('.reading-panel .style-panel') && !document.querySelector('.outline')",
        "directly switch from outline to typography")
      try await pointerClick(".aa")
      try await pointerClick(".aa")
      try await pointerClick(".outline-btn")
      try await pointerClick(".outline-btn")
      try await pointerClick(".outline-btn")
      try await js(
        "window.watchTools=false; JSON.stringify(['panel frames',framesChecked,motionErrors.length,beforeTools,measurePage()])"
      )
      try await checkJS(
        "framesChecked>20 && !motionErrors.length && beforeTools===measurePage()",
        "no page or panel movement while toggling and switching")
      try await js("window.lineWidth=document.querySelector('article').offsetWidth; void 0")
      try await pointerClick(".dock-outline")
      try await js(
        "window.navigationNode=document.querySelector('.inline-outline');window.outlineY=navigationNode.getBoundingClientRect().top;void 0"
      )
      try await checkJS(
        "navigationNode.dataset.pinned==='true' && lineWidth===document.querySelector('article').offsetWidth && navigationNode.getBoundingClientRect().left>document.querySelector('article').getBoundingClientRect().right+15",
        "pin uses existing margins without rewrapping on desktop")
      try await checkJS(
        "document.querySelector('.reading-spread .inline-outline .here')?.innerText==='阅读的节奏'",
        "pin inside reading area")
      try await capture("wk-docked")
      try await nativeWindow("docked")
      try await click(".outline-list button:nth-child(2)")
      try await checkJS(
        "document.querySelector('.inline-outline .here').textContent==='给自己留一点空白'", "track outline")
      try await capture("wk-section")
      try await nativeWindow("section")
      try await checkJS(
        "Math.abs(navigationNode.getBoundingClientRect().top-outlineY)<1",
        "outline stays in place while reading")
      try await js("window.pinnedPage=measurePage();void 0")
      try await pointerClick(".outline .outline-head button:last-child")
      try await checkJS(
        "pinnedPage===measurePage() && !document.querySelector('nav.outline')",
        "collapse pinned outline without moving body")
      try await pointerClick(".outline-btn")
      try await checkJS(
        "pinnedPage===measurePage() && document.querySelector('nav.inline-outline')",
        "restore pinned outline without moving body")
      try await pointerClick(".dock-outline")
      try await checkJS(
        "!!document.querySelector('.reading-panel .outline') && document.querySelector('main').dataset.outlineSpace==='false'",
        "unpin restores centered reading")
      try await pointerClick(".outline-head button:last-child")
      try await js("document.querySelector('.scroller').scrollTop=0")
      try await pause()
      send("find")
      try await pause(150)
      try await js(
        """
            (()=>{const field=document.querySelector('#find')
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(field,"阅读")
            field.dispatchEvent(new Event('input',{bubbles:true}))
            })()
        """)
      try await pause()
      try await js("JSON.stringify(['find',document.querySelector('.find small')?.textContent])")
      try await capture("wk-find")
      try await click(".find-tools button:last-child")
      try await js(
        "JSON.stringify([document.querySelector('article')?.dataset.ready,document.querySelector('h1')?.innerText,document.querySelectorAll('strong').length])"
      )
      try await click("button.aa")
      try await capture("wk-style")
      try await click(".swatches .dark")
      try await click(".aa")
      try await capture("wk-dark")
      try await click(".aa")
      try await click(".panel-head button")
      try await click(".aa")
      // The only history item is inside the folder we are about to hide.
      try await clickFile("使用说明.md")
      let backCommand = viewMenu?.item(withTitle: "后退")
      try check(backCommand.map { validateMenuItem($0) } == true, "enable native history")
      try await click(".section-title button:last-child")
      try await js(
        """
        (()=>{const el=document.querySelector('dialog textarea')
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,el.value+String.fromCharCode(10)+'读书笔记')
          el.dispatchEvent(new Event('input',{bubbles:true}))
        })()
        """)
      try await pause(100)
      try await click("dialog .default")
      try await checkJS(
        "document.querySelector('button.history').disabled && document.querySelector('article h1').textContent==='纸页使用说明'",
        "skip hidden history without changing the visible note")
      try check(
        backCommand.map { !validateMenuItem($0) } == true, "disable unreachable native history")
      try await click(".section-title button:last-child")
      try await click("dialog .quiet")
      try await click("dialog .default")
      try check(
        backCommand.map { validateMenuItem($0) } == true, "restore history after clearing filter")
      send("back")
      try await pause()
      try await checkJS(
        "document.querySelector('article h1').textContent==='阅读的节奏'", "jump to unhidden history")
      try await clickFile("Markdown 语法.md")
      try await capture("wk-syntax")
      try await js("document.querySelector('.scroller').scrollTop=1600")
      try await pause(650)
      try await capture("wk-math")
      try await js(
        "JSON.stringify([document.querySelector('article img')?.outerHTML,document.querySelector('article img')?.naturalWidth,document.querySelectorAll('.katex').length,document.querySelectorAll('.katex-error').length,document.querySelectorAll('article mark').length])"
      )
      try await checkJS(
        "document.querySelectorAll('article .katex').length===3 && !!document.querySelector('article .katex-display') && !document.querySelector('.katex-error') && document.querySelectorAll('article mark').length===2",
        "inline math, display formula and highlights")
      try await clickFile("网页收藏.html")
      try await capture("wk-html")
      let typesetting = NSApp.mainMenu?.item(withTitle: "显示")?.submenu?.item(withTitle: "阅读排版")
      try check(
        typesetting.map({ !validateMenuItem($0) }) == true, "disable irrelevant typesetting in HTML"
      )

      send("pinTitle")
      try await pause()
      try check(window.trackHTML, "HTML gesture tracking enabled on demand")
      window.htmlWheel?(true)
      try await pause()
      try await checkJS(
        "document.querySelector('iframe').getBoundingClientRect().top===0", "auto hide on HTML")
      window.htmlWheel?(false)
      try await pause()
      send("pinTitle")
      try await pause()
      try check(!window.trackHTML, "pinned HTML no gesture tracking")
      try await pointerDrag(60)
      try await checkJS(
        "document.querySelector('aside').offsetWidth===380 && document.querySelector('iframe')?.getBoundingClientRect().top===52",
        "resize across HTML frame")
      send("resetSidebar")
      try await pause()
      try await click(".interactive")
      try await click("dialog .default")
      try await capture("wk-interactive")
      let isolated = current.root
      precondition(isolated.path.hasPrefix(checksFolder.path + "/Fixtures-"))
      let tempCSS = isolated.appendingPathComponent("其他文件.css")
      try await js("window.activeFrame=document.querySelector('iframe');void 0")
      try "body {}".write(to: tempCSS, atomically: true, encoding: .utf8)
      try await pause(950)
      try await checkJS(
        "activeFrame===document.querySelector('iframe') && activeFrame.sandbox.contains('allow-scripts')",
        "ignore unrelated resource updates")
      let stylesheet = isolated.appendingPathComponent("技术手记/assets/page.css")
      let rules = try String(contentsOf: stylesheet, encoding: .utf8)
      try (rules + " body{letter-spacing:.02em}").write(
        to: stylesheet, atomically: true, encoding: .utf8)
      try await pause(1050)
      try await checkJS(
        "activeFrame!==document.querySelector('iframe') && !document.querySelector('iframe').sandbox.contains('allow-scripts')",
        "refresh linked HTML styles and restore static preview")
      try await js("window.activeFrame=document.querySelector('iframe');void 0")
      try await pointerClick(".refresh-library")
      try await checkJS(
        "activeFrame!==document.querySelector('iframe') && document.querySelector('.toast')?.textContent.includes('笔记库已刷新')",
        "manual refresh reloads HTML")
      try await pause(1300)
      try await clickFile("阅读的节奏.md")
      try await js(
        "window.beforeFilter=document.querySelector('article');window.fileTree=document.querySelector('.tree');void 0"
      )
      try await click(".section-title button:last-child")
      try await capture("wk-filters")
      try await click("dialog .default")
      try await pause(200)
      try await checkJS(
        "beforeFilter===document.querySelector('article') && fileTree===document.querySelector('.tree') && !document.querySelector('button.history')?.disabled",
        "filter does not reset article, file tree or history")
      try await js("JSON.stringify(window.problems)")
      try await click("article a")
      try await js("document.querySelector('h1').innerText")
      try await click("header button.history")
      try await js("document.querySelector('h1').innerText")
      window.setContentSize(NSSize(width: 1280, height: 800))
      try await pause(500)
      try await capture("wk-laptop")
      window.setContentSize(NSSize(width: 480, height: 800))
      try await pause(500)
      try await capture("wk-narrow")
      try await nativeWindow("narrow")
      try await js(
        "JSON.stringify([document.querySelector('article').clientWidth,document.querySelector('article').scrollWidth,window.problems])"
      )
      window.setContentSize(NSSize(width: 1280, height: 800))
      try await pause()
      let testRoot = current.root
      precondition(testRoot.path.hasPrefix(checksFolder.path + "/Fixtures-"))
      let testArticle = testRoot.appendingPathComponent("读书笔记/阅读的节奏.md")
      let original = try String(contentsOf: testArticle, encoding: .utf8)
      try await js("document.querySelector('.scroller').scrollTop=245")
      try await pause(120)
      try await js(
        "window.eventsSeen=[];window.savedEvent=window.paperEvent;window.paperEvent=(type,value)=>{window.eventsSeen.push([type,value]);window.savedEvent(type,value)};void 0"
      )
      let reading = original.replacingOccurrences(of: "# 阅读的节奏", with: "# 外部保存测试\n\n插入一段新文字。")
      try reading.write(to: testArticle, atomically: true, encoding: .utf8)
      try await pause(1300)
      try await js(
        "JSON.stringify(['atomic update',window.eventsSeen,document.querySelector('h1').innerText,document.querySelector('.scroller').scrollTop])"
      )
      try await checkJS(
        "document.querySelector('h1')?.innerText==='外部保存测试' && document.querySelector('.scroller').scrollTop>245",
        "atomic save with retained paragraph")
      try await js(
        """
        window.seenHeadings=[]
        window.replacements=new MutationObserver(()=>seenHeadings.push(document.querySelector('article h1')?.textContent||'empty'))
        replacements.observe(document.querySelector('article'),{childList:true})
        """)
      try "".write(to: testArticle, atomically: false, encoding: .utf8)
      try await pause(675)
      try await checkJS(
        "document.querySelector('h1')?.innerText==='外部保存测试'",
        "keep previous content through short truncate")
      for i in 1...5 {
        try ("# 连续保存" + String(i) + "\n\n完整内容").write(
          to: testArticle, atomically: false, encoding: .utf8)
        try await pause(70)
      }
      try await pause(1200)
      try await js("replacements.disconnect();JSON.stringify(['edits',seenHeadings])")
      try await checkJS(
        "document.querySelector('h1')?.innerText==='连续保存5' && !seenHeadings.includes('empty') && seenHeadings.length===1",
        "coalesce a burst of five external writes")
      let second = testRoot.appendingPathComponent("读书笔记/新增一篇.md")
      try "# 新增一篇\n\n刷新测试".write(to: second, atomically: false, encoding: .utf8)
      try await pause(1250)
      try await js("JSON.stringify(['new file',document.querySelector('.tree').innerText])")
      try await checkJS(
        "document.querySelector('.tree').innerText.includes('新增一篇.md')", "autodetect new document")
      try fm.removeItem(at: second)
      try original.write(to: testArticle, atomically: false, encoding: .utf8)
      try await pause(1450)
      try await js(
        "JSON.stringify(['remove + in-place update',document.querySelector('.tree').innerText,document.querySelector('h1').innerText])"
      )
      try await checkJS(
        "!document.querySelector('.tree').innerText.includes('新增一篇.md') && document.querySelector('h1')?.innerText==='阅读的节奏'",
        "remove note and refresh in-place edits")
      // Ignore the monitor temporarily to demonstrate a true manual rescan.
      try await js(
        "window.originalReceiver=window.paperEvent;window.paperEvent=(k,v)=>{if(k!=='changed')originalReceiver(k,v)};void 0"
      )
      try "# 新建资料".write(to: second, atomically: false, encoding: .utf8)
      try reading.write(to: testArticle, atomically: true, encoding: .utf8)
      try await pause(900)
      try await checkJS(
        "!document.querySelector('.tree').innerText.includes('新增一篇.md') && document.querySelector('h1')?.innerText==='阅读的节奏'",
        "monitor bypassed for manual rescan")
      try await pointerClick(".refresh-library")
      try await checkJS(
        "document.querySelector('.tree').innerText.includes('新增一篇.md') && document.querySelector('h1')?.innerText==='外部保存测试' && document.querySelector('.toast')?.textContent.includes('笔记库已刷新')",
        "one click rescans the folder and refreshes the open document")
      try await capture("wk-refresh")
      try fm.removeItem(at: second)
      try original.write(to: testArticle, atomically: false, encoding: .utf8)
      let fileMenu = NSApp.mainMenu?.item(withTitle: "文件")?.submenu
      if let reload = fileMenu?.indexOfItem(withTitle: "刷新笔记库"), reload >= 0 {
        fileMenu?.performActionForItem(at: reload)
      }
      try await pause(350)
      try await checkJS(
        "!document.querySelector('.tree').innerText.includes('新增一篇.md') && document.querySelector('h1')?.innerText==='阅读的节奏'",
        "native refresh command matches refresh button")
      try await pause(1350)
      try await js("window.paperEvent=window.originalReceiver;void 0")
      try await js("document.querySelector('.scroller').scrollTop=0")
      try await clickFile("Markdown 语法.md")
      try await capture("wk-alerts")
      try await js("document.querySelector('.scroller').scrollTop=612")
      try await pause(200)
      try await capture("wk-table")
      try await click(".aa")
      try await click(".swatches .dark")
      try await click(".aa")
      try await js("document.querySelector('.scroller').scrollTop=0")
      try await pause(200)
      try await capture("wk-alerts-dark")
      try await click(".aa")
      try await click(".swatches .cream")
      try await click(".segments .serif")
      try await click(".aa")
      try await clickFile("阅读的节奏.md")
      try await capture("wk-cream")
      try await click(".aa")
      try await click(".panel-head button")
      try await click(".aa")
      let paths = testRoot.appendingPathComponent("技术手记/图片路径.md")
      let asset = testRoot.appendingPathComponent("技术手记/assets/book.svg")
      let spaces = testRoot.appendingPathComponent("技术手记/assets/一 本 书.svg")
      try fm.copyItem(at: asset, to: spaces)
      let absText = """
        # 图片路径

        ![原路径](assets/book.svg)

        ![空格](assets/一 本 书.svg)

        ![绝对](\(asset.path))

        ![文件](\(asset.absoluteString))

        <img src="\(spaces.absoluteString)" alt="HTML">
        """
      try absText.write(to: paths, atomically: true, encoding: .utf8)
      try await pause(1100)
      try await clickFile("图片路径.md")
      try await capture("wk-image-paths")
      try await pause(300)
      try await js(
        "JSON.stringify(['local images',Array.from(document.querySelectorAll('article img')).map(img=>[img.alt,img.naturalWidth,img.src])])"
      )
      try await capture("wk-image-paths")
      try await click("article img")
      try await js(
        "JSON.stringify(['zoom',document.querySelector('dialog.photo img')?.naturalWidth])")
      try await click("dialog.photo button:last-child")
      let large = testRoot.appendingPathComponent("技术手记/长文.md")
      var paragraphs = ["# 大篇幅测试"]
      for n in 1...2200 {
        if n % 20 == 1 { paragraphs.append("## 章节 \(n)") }
        paragraphs.append(
          "第 \(n) 段。保留**清晰的段落节奏**，让文字在页面上自然展开。这是一段为性能测试准备的文字，用来观察长篇笔记中的滚动与渲染表现，也包含了 `code`、==高亮==和一条[笔记链接](../使用说明.md)。"
        )
      }
      let full = paragraphs.joined(separator: "\n\n")
      try full.write(to: large, atomically: true, encoding: .utf8)
      output("length \(full.count) characters")
      try await pause(1400)
      window.orderFrontRegardless()
      try await pause(400)
      try await js("JSON.stringify(['visibility',document.visibilityState])")
      try await js(
        """
        (()=>{let t=performance.now(),frames=[],prior=t,first=0;
        window.result='waiting'
        function frame(){
          const now=performance.now()
          frames.push(Math.round(now-prior)); prior=now
          if(!first&&document.querySelector('h1')?.textContent==='大篇幅测试')first=Math.round(now-t)
          if(first && document.querySelector('article')?.dataset.ready==='true'){
            window.result=[first,Math.round(now-t),frames.length,Math.max(...frames),document.querySelectorAll('article p').length]
          }else if(now-t<20000)requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
        Array.from(document.querySelectorAll('.tree-row')).find(x=>x.textContent==='长文.md').click()
        })()
        """)
      try await pause(2400)
      try await js(
        "JSON.stringify(['long article',window.result,window.problems,document.visibilityState,document.querySelectorAll('article p').length])"
      )
      try await capture("wk-long")
      try await js(
        """
        (()=>{let pane=document.querySelector('.scroller')
        let times=[],old=performance.now()
        function frame(){
          const now=performance.now();times.push(now-old);old=now
          pane.scrollTop+=160
          if(times.length<65)requestAnimationFrame(frame)
          else window.framesResult=[times.length,Math.round(Math.max(...times)),Math.round(times.reduce((a,b)=>a+b,0)/times.length),pane.scrollTop]
        }
        requestAnimationFrame(frame)})()
        """)
      try await pause(2000)
      try await js("JSON.stringify(['scroll',window.framesResult,window.problems])")
      try await checkJS(
        "document.querySelectorAll('article p').length===2200", "complete long note")
      try await js(
        """
        window.atEdge=Array.from(document.querySelectorAll('article>*')).find(el=>el.getBoundingClientRect().bottom>62)
        window.edgeY=atEdge.getBoundingClientRect().top
        """)
      try await pointerDrag(110)
      try await js(
        "JSON.stringify(['anchor',edgeY,atEdge.getBoundingClientRect().top,document.querySelector('aside').offsetWidth])"
      )
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2 && document.querySelector('aside').offsetWidth===392",
        "long note retains its place after resize")
      send("resetSidebar")
      try await pause()
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2", "reset retains reading position")
      try await js(
        "window.measureLong=()=>JSON.stringify([atEdge.getBoundingClientRect().top,atEdge.getBoundingClientRect().left,atEdge.offsetWidth,document.querySelector('.scroller').scrollTop]);window.beforeLong=measureLong();void 0"
      )
      try await pointerClick(".outline-btn")
      try await pointerClick(".aa")
      try await pointerClick(".outline-btn")
      try await checkJS(
        "beforeLong===measureLong()", "long document has stable geometry when switching tools")
      try await pointerClick(".dock-outline")
      try await checkJS(
        "document.querySelectorAll('.outline-list button').length===111 && Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "retain position with 111 headings")
      send("sidebar")
      try await pause()
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "retain position without file sidebar")
      send("sidebar")
      try await pause()
      try await click(".outline-head button:last-child")
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "retain position after closing outline")
      try await clickFile("阅读的节奏.md")
      try await js(
        "JSON.stringify(['switch',document.querySelector('h1')?.textContent,window.problems])")
      try await checkJS("window.problems.length===0", "no uncaught errors")
      try await checkJS("document.querySelectorAll('.library-views button').length === 3", "three fixed library views")
      try await click(".favorite-note")
      try await click(".show-favorites")
      try await checkJS(
        "document.querySelectorAll('.tree-row').length===1 && !!document.querySelector('.saved-star')",
        "favorite visible once with full path")
      try await click(".show-recent")
      try await checkJS(
        "document.querySelector('.tree-row .entry').textContent==='阅读的节奏.md' && document.querySelectorAll('.tree-row[aria-selected=true]').length===1",
        "recent list is deduplicated and most recent first")
      try await click(".show-files")
      send("searchText")
      try await pause()
      try await js("""
        (()=>{const input=document.querySelector('#query')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'旧车票')
        input.dispatchEvent(new Event('input',{bubbles:true}))})()
        """)
      try await pause(850)
      try await checkJS(
        "document.querySelector('.snippet mark')?.textContent==='旧车票' && document.querySelectorAll('.result').length===1",
        "Markdown body query finds a snippet without a filename match")
      try await click(".tree-row.result")
      try await pause()
      try await checkJS(
        "document.querySelector('article h1').textContent==='重读与回忆' && document.querySelector('#find')?.value==='旧车票' && !!document.querySelector('.find small').textContent",
        "open body hit with in-page search")
      try await checkJS(
        "!document.querySelector('.inline-outline') || document.querySelector('.find').getBoundingClientRect().right < document.querySelector('.inline-outline').getBoundingClientRect().left",
        "find panel clears pinned outline without a layout change")
      try await capture("wk-body-search")
      try await click(".search button")
      try await clickFile("长文.md")
      try await pause(1200)
      try await js("document.querySelector('.scroller').scrollTop=18400")
      try await pause(600)
      try await checkJS("document.querySelector('.scroller').scrollTop>17000", "long article moved to mid-page")
      try await clickFile("阅读的节奏.md")
      try await clickFile("长文.md")
      try await pause(1300)
      try await checkJS("Math.abs(document.querySelector('.scroller').scrollTop-18400)<4", "resume when revisiting through the tree")
      web.reload()
      try await pause(2000)
      for _ in 0..<25 {
        if (try? await web.evaluateJavaScript("!!document.querySelector('article[data-ready]')")) as? Bool == true { break }
        try await pause(160)
      }
      try await checkJS(
        "document.querySelector('article h1').textContent==='大篇幅测试' && Math.abs(document.querySelector('.scroller').scrollTop-18400)<6",
        "persist and restore position after a fresh web session")
      try await click(".show-favorites")
      try await checkJS("document.querySelector('.tree-row .entry')?.textContent==='阅读的节奏.md'", "favorite survives reload")
      try await click(".show-recent")
      try await click(".clear-recent")
      try await click("dialog button:first-of-type")
      try await checkJS("!!document.querySelector('.clear-recent')", "cancel history clearing")
      try await click(".clear-recent")
      try await click("dialog button.default")
      try await checkJS("!document.querySelector('.tree-row')", "clear recent list")
      try await click(".show-favorites")
      try await click(".tree-row")
      try await checkJS("document.querySelector('.favorite-note').getAttribute('aria-pressed')==='true'", "clearing history preserves favorites")
      send("favorite")
      try await pause()
      try await checkJS("!document.querySelector('.tree-row') && !window.problems.length", "remove favorite via native command")
      try await click(".show-files")
      if CommandLine.arguments.contains("--check-fullscreen") {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        try await pause(320)
        try await nativeWindow("active")
        window.toggleFullScreen(nil)
        try await pause(1500)
        try check(window.styleMask.contains(.fullScreen), "macOS full screen")
        try await nativeWindow("full")
        try await checkJS(
          "getComputedStyle(document.querySelector('.app')).getPropertyValue('--traffic').trim()==='0px' && document.querySelector('header').getBoundingClientRect().top===0",
          "full screen header")
        window.toggleFullScreen(nil)
        try await pause(1500)
        try check(!window.styleMask.contains(.fullScreen), "exit full screen")
        try await checkJS(
          "parseFloat(getComputedStyle(document.querySelector('.app')).getPropertyValue('--traffic'))>75",
          "restore top inset")
      }
    }
  }
#endif
