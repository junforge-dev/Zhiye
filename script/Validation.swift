#if PREVIEW_TEST
  import AppKit
  import WebKit

  let checksFolder = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().appendingPathComponent("qa")
    .standardizedFileURL.resolvingSymlinksInPath()
  let logURL = checksFolder.appendingPathComponent("validation.log")

  // Match Library's canonical root even when macOS launches us via /var -> /private/var.
  // Refuse to write if the fixture could not be copied or the app fell back to a different root.
  func checkedFixture(_ root: URL) throws -> URL {
    let path = root.standardizedFileURL.resolvingSymlinksInPath()
    let parent = path.deletingLastPathComponent()
    let name = parent.lastPathComponent
    guard parent.deletingLastPathComponent().path == checksFolder.path,
      name.hasPrefix("Fixtures-"), UUID(uuidString: String(name.dropFirst("Fixtures-".count))) != nil,
      path.lastPathComponent == "示例笔记"
    else { throw ReaderError.message("FAIL: refusing to write outside the isolated test library") }
    return path
  }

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
          if CommandLine.arguments.contains("--check-reviews") {
            try await runReviewChecks()
          } else if CommandLine.arguments.contains("--check-demos") || CommandLine.arguments.contains("--check-formats") || CommandLine.arguments.contains("--check-annotations") || CommandLine.arguments.contains("--check-refresh") {
            try await runDemoChecks()
          } else {
            try await runChecks()
          }
          try "ok".write(
            to: checksFolder.appendingPathComponent("validation-end.txt"), atomically: true,
            encoding: .utf8)
        } catch {
          output(String(describing: error))
          try? "failed".write(
            to: checksFolder.appendingPathComponent("validation-end.txt"), atomically: true,
            encoding: .utf8)
        }
        validationBoard.releaseGlobally()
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
      positionReaderWindow()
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
      // A background WebView can coalesce timers. Wait for the observable
      // result instead of reissuing the action or assuming a fixed latency.
      func waitForUI(_ code: String, _ what: String, attempts: Int = 22) async throws {
        let start = Date()
        for _ in 0..<attempts {
          if try await web.evaluateJavaScript("Boolean(" + code + ")") as? Bool == true {
            let delay = Int(Date().timeIntervalSince(start) * 1000)
            output("UI settled in \(delay) ms")
            return try check(true, what)
          }
          try await pause(50)
        }
        try await js("""
          JSON.stringify({frame:window.activeFrame!==document.querySelector('iframe'),
            clicks:window.observedRefresh,
            status:document.querySelector('.toast')?.innerText,
            modal:!!document.querySelector('dialog:modal'),
            busy:document.querySelector('.refresh-library')?.disabled,
            results:document.querySelectorAll('.result').length,
            snippet:document.querySelector('.snippet mark')?.textContent,
            errors:window.problems})
          """)
        try await capture("wk-wait-failed")
        try check(false, what)
      }
      func center(_ selector: String) async throws -> CGPoint {
        let raw = try await web.evaluateJavaScript(
          "(()=>{const r=document.querySelector('\(selector)').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()"
        )
        let coords = raw as! [Double]
        return CGPoint(x: coords[0], y: coords[1])
      }
      func mouse(_ type: NSEvent.EventType, _ p: CGPoint, _ flags: NSEvent.ModifierFlags = []) {
        let position = CGPoint(x: p.x, y: window.frame.height - p.y)
        if let event = NSEvent.mouseEvent(
          with: type, location: position, modifierFlags: flags,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseUp || type == .rightMouseUp ? 0 : 1)
        {
          switch type {
          case .mouseMoved: web.mouseMoved(with: event)
          case .leftMouseDown: web.mouseDown(with: event)
          case .rightMouseDown: web.rightMouseDown(with: event)
          case .rightMouseUp: web.rightMouseUp(with: event)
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
      func pointerDrag(_ delta: CGFloat, grip: String = ".sidebar-grip") async throws {
        let start = try await center(grip)
        mouse(.mouseMoved, start)
        try await pause(60)
        mouse(.leftMouseDown, start)
        try await waitForUI(
          "document.querySelector('\(grip)')?.dataset.dragging==='true'",
          "pointer captured on \(grip)")
        for i in 1...8 {
          mouse(.leftMouseDragged, CGPoint(x: start.x + delta * Double(i) / 8, y: start.y))
          try await pause(35)
        }
        mouse(.leftMouseUp, CGPoint(x: start.x + delta, y: start.y))
        try await waitForUI(
          "!document.querySelector('\(grip)')?.dataset.dragging && !document.body.classList.contains('resizing')",
          "pointer released on \(grip)")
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
      let otherRow = try await center("[title=\"读书笔记/如何做摘录.md\"]")
      let articleUnchanged = "document.querySelector('article h1').textContent==='阅读的节奏'"
      mouse(.rightMouseDown, otherRow)
      try await pause(80)
      mouse(.rightMouseUp, otherRow)
      try await pause(480)
      try await checkJS("document.querySelector('.context') && " + articleUnchanged,
        "right mouse release keeps menu open without changing the note")
      let lowerRow = try await center("[title=\"读书笔记/重读与回忆.md\"]")
      let outside = CGPoint(x: 70, y: lowerRow.y)
      mouse(.leftMouseDown, outside)
      mouse(.leftMouseUp, outside)
      try await pause()
      try await checkJS("!document.querySelector('.context') && " + articleUnchanged,
        "first outside click dismisses without opening the row underneath")
      mouse(.leftMouseDown, otherRow, .control)
      try await pause(80)
      mouse(.leftMouseUp, otherRow, .control)
      try await pause(420)
      try await checkJS("document.querySelector('.context') && " + articleUnchanged,
        "Control-click does not leak through as a primary click")
      try await capture("wk-context")
      try await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
      try await pause(100)
      try await checkJS("!document.querySelector('.context')", "Escape dismisses context menu")
      send("search")
      try await pause(160)
      if let input = web.inputContext?.client {
        let prior = NSRange(location: NSNotFound, length: 0)
        input.setMarkedText("zhailu", selectedRange: NSRange(location: 6, length: 0), replacementRange: prior)
        try await pause(180)
        try await checkJS(
          "document.activeElement.value==='zhailu' && !document.querySelector('.tree-empty')",
          "native marked text leaves existing results in place")
        input.insertText("摘录", replacementRange: prior)
        try await pause()
        try await checkJS(
          "document.activeElement.value==='摘录' && document.querySelectorAll('.tree-row').length===1 && " + articleUnchanged,
          "native commit filters by Chinese characters without opening a note")
        try await click(".search button")
      }
      try await js("""
        (()=>{const x=document.querySelector('#query')
        const change=value=>{
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,value)
          x.dispatchEvent(new InputEvent('input',{bubbles:true,data:value}))
        }
        x.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
        change('zhai')
        x.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'摘录'}))
        change('摘录')
        x.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter',keyCode:229}))
        })()
        """)
      try await pause()
      try await checkJS(
        "document.activeElement.id==='query' && document.activeElement.value==='摘录' && document.querySelectorAll('.tree-row').length===1 && " + articleUnchanged,
        "IME confirmation keeps focus, committed characters and filename results")
      try await click(".tree-row")
      try await checkJS(
        "document.querySelector('#query').value==='摘录' && document.querySelector('article h1')?.textContent==='如何做摘录'",
        "opening a filename result keeps the query")
      try await click(".search button")
      try await clickFile("阅读的节奏.md")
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
      // WebKit can schedule the first transition frame late for an inactive,
      // occluded test window. Still require the header to leave the viewport.
      for _ in 0..<12 {
        if try await web.evaluateJavaScript("document.querySelector('header').getBoundingClientRect().bottom<2") as? Bool == true { break }
        try await pause(50)
      }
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
      try await checkJS(
        "document.querySelector('.dock-outline[aria-pressed=false] svg') && !document.querySelector('.dock-outline').textContent.trim()",
        "icon-only outline pin has accessible state")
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
        "navigationNode.dataset.pinned==='true' && lineWidth>=document.querySelector('article').offsetWidth && navigationNode.getBoundingClientRect().left>document.querySelector('article').getBoundingClientRect().right+15",
        "pin leaves a gutter between the text and the visible outline")
      try await checkJS(
        "document.querySelector('.reading-spread .inline-outline .here')?.innerText==='阅读的节奏'",
        "pin inside reading area")
      try await checkJS(
        "document.querySelector('.dock-outline[aria-pressed=true] svg') && !document.querySelector('.dock-outline').textContent.trim()",
        "icon-only unpin has accessible state")
      try await js("""
        window.dockWidth=navigationNode.offsetWidth
        window.sheetWidth=document.querySelector('.reading-sheet').offsetWidth
        void 0
        """)
      try await pointerDrag(-48, grip: ".outline-grip")
      try await checkJS(
        "navigationNode.offsetWidth===dockWidth+48 && Math.abs(document.querySelector('.reading-sheet').offsetWidth-sheetWidth+48)<=1",
        "dragging the right divider left expands the dock and narrows the sheet")
      let widths = UserDefaults.standard.dictionary(forKey: "layout")
      let dockWidth = try await web.evaluateJavaScript("navigationNode.offsetWidth") as? Int
      try check(
        dockWidth != nil && widths?["outlineWidth"] as? Int == dockWidth
          && widths?["sidebarWidth"] as? Int == 0,
        "persist both pane widths independently")
      try await js("""
        navigationNode.querySelector('.outline-grip').dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        void 0
        """)
      try await pause()
      try await checkJS("navigationNode.offsetWidth===dockWidth", "restore automatic dock width")
      try await capture("wk-docked")
      try await nativeWindow("docked")
      try await js("""
        window.detourArticle = document.querySelector('article')
        window.detourPane = document.querySelector('.scroller')
        window.startingY = detourPane.scrollTop
        void 0
        """)
      try await click(".outline-list .outline-jump[title=给自己留一点空白]")
      try await checkJS(
        "document.querySelector('.inline-outline .here').textContent==='给自己留一点空白'", "track outline")
      try await capture("wk-section")
      try await nativeWindow("section")
      try await waitForUI(
        "document.querySelector('.history-back').title.includes('回到原处') && Number(document.querySelector('.reading-progress').getAttribute('aria-valuenow'))>0",
        "a chapter jump reveals a return action and updates reading progress")
      try await js("window.sectionY=detourPane.scrollTop")
      try await click(".history-back")
      try await waitForUI(
        "Math.abs(detourPane.scrollTop-startingY)<2 && detourArticle===document.querySelector('article')",
        "return to the source paragraph without replacing the note")
      try await click(".history-forward")
      try await waitForUI(
        "Math.abs(detourPane.scrollTop-sectionY)<2 && detourArticle===document.querySelector('article')",
        "forward to the original outline destination")
      try await checkJS(
        "Math.abs(navigationNode.getBoundingClientRect().top-outlineY)<1",
        "outline stays in place while reading")
      try await js(
        """
        window.paperWidth=()=>document.querySelector('article').offsetWidth
        window.centered=()=>{
          const pane=document.querySelector('.scroller')
          const rect=document.querySelector('article').getBoundingClientRect()
          return Math.abs(rect.left+rect.right-2*pane.getBoundingClientRect().left-pane.clientWidth)<2
        }
        window.pinnedWidth=paperWidth()
        void 0
        """)
      try await pointerClick(".outline .outline-head > button[aria-label=关闭目录]")
      try await checkJS(
        "!document.querySelector('nav.outline') && centered() && paperWidth()===lineWidth && document.querySelector('main').dataset.outlineSpace==='false'",
        "collapse returns all space to the centered reading sheet")
      try await pointerClick(".outline-btn")
      try await checkJS(
        "pinnedWidth===paperWidth() && document.querySelector('nav.inline-outline')",
        "restore pinned outline and its original reading width")
      try await pointerClick(".aa")
      try await js(
        """
        window.widthChoices=Array.from(document.querySelectorAll('.option'))
          .find(option=>option.firstElementChild.textContent==='版心').querySelectorAll('button')
        window.widths=[]
        void 0
        """)
      for i in [0, 1, 2, 1] {
        try await js("widthChoices[\(i)].click()")
        try await pause()
        try await js("widths.push(paperWidth())")
      }
      try await checkJS(
        "widths[0]<widths[1] && widths[1]<widths[2] && widths[3]===pinnedWidth",
        "all three column settings work while docked")
      try await pointerClick(".aa")
      try await pointerClick(".dock-outline")
      try await checkJS(
        "!!document.querySelector('.reading-panel .outline') && document.querySelector('main').dataset.outlineSpace==='false'",
        "unpin restores centered reading")
      try await pointerClick(".outline-head > button[aria-label=关闭目录]")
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
      try await js("""
        window.noteRef=document.querySelector('sup.footnote-ref a')
        window.notePane=document.querySelector('.scroller')
        window.noteY=notePane.scrollTop
        noteRef.focus({preventScroll:true})
        noteRef.dispatchEvent(new FocusEvent('focusin',{bubbles:true}))
        void 0
        """)
      try await waitForUI(
        "document.querySelector('.footnote-peek')?.innerText.includes('示例脚注') && notePane.scrollTop===noteY",
        "footnote preview does not shift the article", attempts: 60)
      try await capture("wk-footnote")
      try await click("sup.footnote-ref a")
      try await waitForUI(
        "notePane.scrollTop>noteY+100 && !document.querySelector('.footnote-peek')",
        "follow the footnote and dismiss its preview")
      try await click(".history-back")
      try await waitForUI("Math.abs(notePane.scrollTop-noteY)<2", "return from a footnote")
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
      let isolated = try checkedFixture(current.root)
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
      try await js("""
        window.observedRefresh=0
        document.querySelector('.refresh-library').addEventListener('click',()=>window.observedRefresh++,{once:true})
        """)
      try await pointerClick(".refresh-library")
      try await waitForUI(
        "window.observedRefresh===1 && activeFrame!==document.querySelector('iframe') && document.querySelector('iframe')?.src!==activeFrame.src && document.querySelector('.toast')?.textContent.includes('笔记库已刷新')",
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
      let testRoot = try checkedFixture(current.root)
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
      try await js("""
        window.observedRefresh=0
        document.querySelector('.refresh-library').addEventListener('click',()=>window.observedRefresh++,{once:true})
        """)
      try await pointerClick(".refresh-library")
      try await waitForUI(
        "window.observedRefresh===1 && document.querySelector('.tree').innerText.includes('新增一篇.md') && document.querySelector('h1')?.innerText==='外部保存测试' && document.querySelector('.toast')?.textContent.includes('笔记库已刷新')",
        "one click rescans the folder and refreshes the open document")
      try await capture("wk-refresh")
      try await checkJS(
        "document.querySelector('.revision-label')?.textContent.includes('1 处更新')",
        "manual refresh advertises one contiguous text change")
      try await click(".revision button:last-child")
      try await checkJS("!document.querySelector('.revision')", "dismiss reviewed changes")
      let revised = reading.replacingOccurrences(of: "插入一段新文字。", with: "这段说明刚刚有了新的例子。")
        + "\n\n## 补充说明\n\n这里是新增的段落。\n"
      try revised.write(to: testArticle, atomically: true, encoding: .utf8)
      try await pointerClick(".refresh-library")
      try await waitForUI(
        "document.querySelector('.revision-label')?.textContent.includes('2 处更新')",
        "new baseline and two non-adjacent updates")
      try await js("""
        window.beforeChangeHeight=document.querySelector('article').offsetHeight
        window.changePane=document.querySelector('.scroller')
        changePane.scrollTop=(changePane.scrollHeight-changePane.clientHeight)/2
        window.beforeReview=changePane.scrollTop
        void 0
        """)
      try await pause(120)
      try await click(".revision-label")
      try await checkJS(
        "document.querySelector('[data-change-edge]')?.textContent.includes('新的例子')",
        "find first changed paragraph")
      try await click(".revision [aria-label=下一处更新]")
      try await checkJS(
        "document.querySelector('[data-change-edge]')?.textContent.includes('补充说明') && document.querySelector('.scroller').scrollTop>0",
        "jump to second change")
      try await capture("wk-revisions")
      try await js("window.afterReview=changePane.scrollTop")
      send("back")
      try await waitForUI(
        "Math.abs(beforeReview-changePane.scrollTop)<2 && Math.abs(beforeReview-afterReview)>10",
        "one native back command returns from a series of revisions")
      send("forward")
      try await waitForUI(
        "Math.abs(afterReview-changePane.scrollTop)<2",
        "forward restores the last visited revision")
      try await click(".revision button:last-child")
      try await checkJS(
        "!document.querySelector('[data-change-edge],.revision') && document.querySelector('article').offsetHeight===beforeChangeHeight",
        "clear change bars without shifting the page")
      let savedRevision = try String(contentsOf: testArticle, encoding: .utf8)
      try check(savedRevision == revised, "change navigation never writes to Markdown")
      try await pointerClick(".refresh-library")
      try await waitForUI(
        "!document.querySelector('.refresh-library').disabled && !document.querySelector('.revision')",
        "re-reading the same text produces no update badge")
      try fm.removeItem(at: second)
      try original.write(to: testArticle, atomically: false, encoding: .utf8)
      let fileMenu = NSApp.mainMenu?.item(withTitle: "文件")?.submenu
      if let reload = fileMenu?.indexOfItem(withTitle: "刷新笔记库"), reload >= 0 {
        fileMenu?.performActionForItem(at: reload)
      }
      try await waitForUI(
        "!document.querySelector('.tree').innerText.includes('新增一篇.md') && document.querySelector('h1')?.innerText==='阅读的节奏' && !document.querySelector('.refresh-library').disabled && document.querySelector('.toast')?.textContent.includes('笔记库已刷新')",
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
      let hidden = testRoot.appendingPathComponent(".assets/插图")
      try fm.createDirectory(at: hidden, withIntermediateDirectories: true)
      let diagram = hidden.appendingPathComponent("示意图.png")
      func replaceImage(_ width: Int) throws {
        let bitmap = NSBitmapImageRep(
          bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: 30, bitsPerSample: 8,
          samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
          bytesPerRow: 0, bitsPerPixel: 32)!
        try bitmap.representation(using: .png, properties: [:])!.write(to: diagram, options: .atomic)
      }
      try replaceImage(90)
      try fm.copyItem(at: asset, to: hidden.appendingPathComponent("插图 #2 (3).svg"))
      try fm.copyItem(at: asset, to: hidden.appendingPathComponent("_下划线.svg"))
      let absText = """
        # 图片路径

        ![原路径](assets/book.svg)

        ![空格](assets/一 本 书.svg)

        ![绝对](\(asset.path))

        ![文件](\(asset.absoluteString))

        <img src="\(spaces.absoluteString)" alt="HTML">

        ![隐藏附件](../.assets/插图/示意图.png)

        ![图例](../.assets/插图/插图 #2 (3).svg "标题")

        ![下划线](..\\.assets\\插图\\_下划线.svg)

        <img alt="相对路径" src="..\\.assets\\插图\\插图 #2 (3).svg">
        """
      try absText.write(to: paths, atomically: true, encoding: .utf8)
      try await waitForUI(
        "Array.from(document.querySelectorAll('.tree-row')).some(x=>x.textContent==='图片路径.md')",
        "new image note appears in the live file tree", attempts: 100)
      try await clickFile("图片路径.md")
      try await js("document.querySelectorAll('article img').forEach(img=>img.loading='eager')")
      try await pause(500)
      try await js(
        "JSON.stringify(['local images',Array.from(document.querySelectorAll('article img')).map(img=>[img.alt,img.naturalWidth,img.src])])"
      )
      try await checkJS(
        "document.querySelectorAll('article img').length===9 && [...document.querySelectorAll('article img')].every(i=>i.naturalWidth>0) && document.querySelector('article img[alt=图例]').title==='标题'",
        "Typora paths in Markdown and img tags decode with spaces, hash, parentheses and backslashes")
      try await checkJS("document.querySelector('img[alt=隐藏附件]').naturalWidth===90",
        "relative PNG from a hidden attachment folder")
      try await capture("wk-image-paths")
      try await js("window.otherImage=document.querySelector('img[alt=原路径]').src;void 0")
      try replaceImage(120)
      try await pause(1400)
      try await checkJS("document.querySelector('img[alt=隐藏附件]').naturalWidth===120",
        "externally replaced image in .assets refreshes without editing Markdown")
      try await checkJS("document.querySelector('img[alt=原路径]').src===otherImage",
        "image-only update leaves unrelated attachments untouched")
      try fm.removeItem(at: diagram)
      try await pause(1300)
      try await checkJS(
        "document.querySelector('[data-image-error]')?.textContent.includes('隐藏附件') && document.querySelector('[data-image-error]').title.includes('.assets/插图/示意图.png')",
        "missing file shows an accessible label and expected relative path")
      try replaceImage(100)
      try await pause(1300)
      try await checkJS(
        "!document.querySelector('[data-image-error]') && document.querySelector('img[alt=隐藏附件]').naturalWidth===100",
        "recreated image automatically replaces the placeholder")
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
      func traceLayout(_ label: String) async throws {
        try await js("""
          JSON.stringify(['\(label)', document.visibilityState, atEdge.tagName,
            atEdge.getBoundingClientRect().top, atEdge.getBoundingClientRect().height,
            document.querySelector('.scroller').scrollTop, document.querySelector('header').getBoundingClientRect().bottom,
            document.querySelector('article').getBoundingClientRect().width, document.querySelector('main').dataset.outlineSpace])
          """)
      }
      try await traceLayout("before drag")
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
      try await traceLayout("after dock")
      try await checkJS(
        "document.querySelectorAll('.outline-list .outline-jump').length===111 && Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "retain position with 111 headings")
      send("sidebar")
      try await pause()
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "retain position without file sidebar")
      try await traceLayout("sidebar hidden")
      send("sidebar")
      try await pause()
      try await traceLayout("sidebar restored")
      for _ in 0..<4 {
        send("sidebar")
        try await pause()
        send("sidebar")
        try await pause()
      }
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "repeated sidebar resizing does not accumulate rounding error")
      try await click(".outline-head > button[aria-label=关闭目录]")
      try await traceLayout("outline folded")
      try await checkJS(
        "Math.abs(edgeY-atEdge.getBoundingClientRect().top)<2",
        "retain position after closing outline")
      try await clickFile("阅读的节奏.md")
      try await js(
        "JSON.stringify(['switch',document.querySelector('h1')?.textContent,window.problems])")
      try await checkJS("window.problems.length===0", "no uncaught errors")
      try await checkJS("document.querySelectorAll('.library-views button').length === 4 && document.querySelector('.show-reviews')?.getAttribute('aria-label')==='复习'", "four fixed library views")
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
      for phrase in ["书角卷了起来", "搁下筷子", "旧车票"] {
        try await js("""
          (()=>{const input=document.querySelector('#query')
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'\(phrase)')
            input.dispatchEvent(new Event('input',{bubbles:true}))})()
          """)
        try await waitForUI(
          "document.querySelector('.snippet mark')?.textContent==='\(phrase)' && document.querySelectorAll('.result').length===1",
          "Markdown body query finds a snippet without a filename match", attempts: 64)
      }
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
        "!document.querySelector('.inline-outline') && document.querySelector('main').dataset.outlineSpace==='false'",
        "a folded right pane stays folded after reload")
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
        try await click(".aa")
        try await click(".swatches .dark")
        try await click(".aa")
        let toolbar = window.toolbar
        let originalFrame = window.frame
        let previous = NSWorkspace.shared.frontmostApplication
        defer {
          if NSApp.isActive, let previous, !previous.isTerminated,
            previous.processIdentifier != ProcessInfo.processInfo.processIdentifier {
            NSApp.yieldActivation(to: previous)
            _ = previous.activate(options: [])
          }
        }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        try await pause(320)
        try await nativeWindow("active")
        window.toggleFullScreen(nil)
        try await pause(1500)
        try check(window.styleMask.contains(.fullScreen), "macOS full screen")
        try await nativeWindow("full")
        try check(
          window.toolbar == nil && abs(web.frame.maxY - window.frame.height) < 1,
          "no empty native toolbar or WebKit top inset")
        let controls = window.standardWindowButton(.zoomButton)
        try check(
          controls?.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            && (web.underPageBackgroundColor.usingColorSpace(.sRGB)?.redComponent ?? 1) < 0.2,
          "native full screen controls and underlay follow the dark reader")
        try await checkJS(
          "getComputedStyle(document.querySelector('.app')).getPropertyValue('--traffic').trim()==='0px' && document.querySelector('header').getBoundingClientRect().top===0",
          "full screen header")
        window.toggleFullScreen(nil)
        try await pause(1500)
        try check(!window.styleMask.contains(.fullScreen), "exit full screen")
        try check(window.toolbar === toolbar && abs(originalFrame.width - window.frame.width) < 2
          && abs(originalFrame.height - window.frame.height) < 2, "restore windowed chrome and size")
        try await checkJS(
          "parseFloat(getComputedStyle(document.querySelector('.app')).getPropertyValue('--traffic'))>75",
          "restore top inset")
      }
    }
  }
#endif
