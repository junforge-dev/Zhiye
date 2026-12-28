#if PREVIEW_TEST
  import AppKit
  import WebKit

  // Keep clipboard checks independent from the user’s general pasteboard.
  let validationBoard = NSPasteboard.withUniqueName()

  // Only the validation target injects this observer. All reader and demo code
  // runs unchanged, through the same sandbox and one-use URL as the app.
  let demoProbe = #"""
    (() => {
      if (self === top) {
        window.qa = {
          frames: () => Array.from(document.querySelectorAll('.demo-stage iframe')),
          run(command, i=0) {this.frames()[i].contentWindow.postMessage({command},'*')},
          data(i=0) {return this.frames()[i]?.sample || {}},
        }
        addEventListener('message', e => {
          const f = qa.frames().find(el => el.contentWindow === e.source)
          if (f && e.data?.sample) f.sample = e.data.sample
        })
        return
      }
      if (location.protocol !== 'paperdemo:') return
      const key = Math.random().toString(36)
      const input = document.querySelector('#delay-lab input')
      const wait = ms => new Promise(resolve => setTimeout(resolve,ms))
      let domBlocked = false, nativeBlocked = false, networkBlocked = false
      try { void top.document.title } catch { domBlocked = true }
      function sample(command) {
        const paths = document.querySelectorAll('svg path')
        parent.postMessage({sample: {
          command, key, domBlocked, nativeBlocked, networkBlocked,
          theme: document.documentElement.dataset.theme,
          slider: input ? [input.getBoundingClientRect().left,input.getBoundingClientRect().top,
            input.clientWidth,input.clientHeight] : null,
          value: input?.value, result: document.querySelector('.dl-result')?.textContent,
          equal: paths.length===2 && paths[0].getAttribute('d')===paths[1].getAttribute('d'),
          width: innerWidth, height: innerHeight, content: document.body.scrollHeight,
          overflow: document.documentElement.scrollWidth > innerWidth+1,
          label:document.querySelector('output')?.textContent
        }},'*')
      }
      addEventListener('message',async e => {
        const command = e.data?.command
        if (e.source !== parent || !command) return
        if (['0','1','2'].includes(command) && input) {
          input.value=command
          input.dispatchEvent(new Event('input',{bubbles:true}))
        }
        if (command === 'escape') document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
        if (command === 'block') {
          try {await fetch('data:text/plain,blocked')} catch {networkBlocked = true}
        }
        if (command === 'more') document.body.style.paddingBottom='180px'
        if (command === 'less') document.body.style.paddingBottom=''
        await wait(140)
        sample(command)
      })
      ;(async () => {
        try { await window.webkit.messageHandlers.paper.postMessage({action:'scan'}) }
        catch { nativeBlocked=true }
        await wait(280)
        sample('initial')
      })()
    })()
    """#

  extension PaperApp {
    @MainActor func runDemoChecks() async throws {
      try "".write(to: logURL, atomically: true, encoding: .utf8)
      let testRoot = try checkedFixture(current.root)
      func pause(_ ms: Int = 300) async throws {
        try await Task.sleep(nanoseconds: UInt64(ms) * 1_000_000)
      }
      func check(_ condition: Bool, _ what: String) throws {
        guard condition else { throw ReaderError.message("FAIL: " + what) }
        output("PASS " + what)
      }
      func js(_ code: String) async throws {
        _ = try await web.evaluateJavaScript(code + "; void 0")
      }
      func expect(_ code: String, _ what: String, wait: Int = 0) async throws {
        for attempt in 0...wait {
          if try await web.evaluateJavaScript("Boolean(" + code + ")") as? Bool == true {
            try check(true, what)
            return
          }
          if attempt < wait { try await pause(100) }
        }
        if let result = try? await web.evaluateJavaScript(
          "JSON.stringify({problems,enabled:window.paperInlineDemos,page:document.querySelector('article')?.dataset.page,frame:qa.frames()[0]?.src,sample:qa.data(),text:document.querySelector('.demo-slot')?.innerText.slice(0,250)})"
        ) {
          output(String(describing: result))
        }
        try? await capture("demo-failure")
        try check(false, what)
      }
      func click(_ selector: String) async throws {
        if selector.hasPrefix(".swatches ") {
          try await expect("!!document.querySelector('\(selector)')", "theme chooser is visible", wait: 25)
        }
        try await js("document.querySelector('\(selector)').click()")
        try await pause(260)
      }
      func file(_ name: String) async throws {
        try await js(
          "Array.from(document.querySelectorAll('.tree-row')).find(x=>x.textContent==='\(name)').click()"
        )
        try await expect(
          "document.querySelector('article[data-ready]')?.dataset.page==='\(name)'",
          "open Markdown file \(name)", wait: 90)
      }
      func probe(_ command: String, _ i: Int = 0) async throws {
        try await js("qa.run('\(command)',\(i))")
        try await expect(
          "qa.data(\(i)).command==='\(command)'", "demo response \(command)", wait: 20)
      }
      let monitor =
        NSScreen.screens.first {
          $0.localizedName == ProcessInfo.processInfo.environment["ZHIYE_TEST_SCREEN"]
        } ?? NSScreen.screens.first!
      func fit(_ width: CGFloat, _ height: CGFloat) async throws {
        let area = monitor.visibleFrame
        window.setContentSize(
          NSSize(width: min(width, area.width - 10), height: min(height, area.height - 10)))
        positionReaderWindow()
        // AppKit applies the resize before WebKit receives its updated viewport.
        // Wait for the responsive toolbar as well as the native window.
        try await pause(100)
        try await expect(
          "Math.abs(innerWidth - \(Int(web.bounds.width))) < 2 && !!document.querySelector('.aa')",
          "reader toolbar ready at window width \(Int(web.bounds.width))", wait: 50)
        try await pause(100)
        try check(
          window.screen == monitor && area.contains(window.frame),
          "window on \(monitor.localizedName) \(window.frame)")
      }
      try await fit(1370, 1000)
      if let requested=ProcessInfo.processInfo.environment["ZHIYE_TEST_SCREEN"],
        requested != monitor.localizedName {
        window.orderBack(nil)
      } else { window.orderFrontRegardless() }
      try await expect(
        "Array.from(document.querySelectorAll('.tree-row')).some(x=>x.textContent==='波形与延迟.md')",
        "bundled .md sample in tree", wait: 40)
      if CommandLine.arguments.contains("--check-share-reload") {
        let note = testRoot.appendingPathComponent("波形与延迟.md")
        let folder = testRoot.appendingPathComponent(".assets")
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let vector = """
          <svg xmlns="http://www.w3.org/2000/svg" width="760" height="315" viewBox="0 0 760 315">
          <rect width="760" height="315" fill="#edf6f4"/>
          <path d="M35 256 Q200 60 365 220 T710 84" fill="none" stroke="#008474" stroke-width="6"/>
          <text x="40" y="66" font-size="29" fill="#102927">信号与时间</text>
          <script>window.executedSVG = true</script></svg>
          """
        let body = "# 采样与波形 $\\frac{1}{T}$\n\n" + (1...3).map { "![示意图](.assets/图%20\($0).svg)" }.joined(separator: "\n\n")
        for i in 1...3 {
          try vector.write(to: folder.appendingPathComponent("图 \(i).svg"), atomically: true, encoding: .utf8)
        }
        try body.write(to: note, atomically: true, encoding: .utf8)
        try await file("波形与延迟.md")
        try await js("""
          window.contextRow = Array.from(document.querySelectorAll('.tree-row')).find(x=>x.textContent==='网页收藏.html')
          const bounds = contextRow.getBoundingClientRect()
          contextRow.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,
            clientX:bounds.left+bounds.width/2,clientY:bounds.top+bounds.height/2}))
          """)
        try await expect("!!document.querySelector('.context [role=menuitem]')", "sidebar file menu", wait: 30)
        try await capture("file-menu")
        try await js("""
          Array.from(document.querySelectorAll('.context [role=menuitem]')).find(x=>x.innerText.includes('复制文件路径')).click()
          """)
        try await pause()
        try check(validationBoard.string(forType: .string) == testRoot.appendingPathComponent("技术手记/网页收藏.html").path, "copied the clicked file's absolute path")
        try await expect("document.querySelector('article[data-ready]')?.dataset.page==='波形与延迟.md'", "active document unchanged")
        try await js("""
          window.sizes = new Set()
          window.probeShare = new MutationObserver(() => {
            const box = document.querySelector('.pub[open]')
            if (box) sizes.add(box.offsetHeight)
          })
          probeShare.observe(document.body, {subtree:true, childList:true,attributes:true})
          """)
        try await click(".share-note")
        try await expect("!!document.querySelector('.pub-primary:not(:disabled)')", "snapshot ready", wait: 60)
        try await expect("document.activeElement === document.querySelector('dialog.pub')", "initial focus on dialog, not close")
        try await js("window.shareBox = document.querySelector('.pub'); window.originalInput = shareBox.querySelector('.pub-title input')")
        try await expect("originalInput.value === '采样与波形 〔公式〕'", "share title hides inline TeX")
        for i in [1, 4, 3] {
          try await click(".pub-days button:nth-child(\(i))")
        }
        try await js("probeShare.disconnect()")
        try await expect("originalInput.isConnected && sizes.size === 1 && shareBox.open", "one visible height from opening through expiry changes")
        try await expect("shareBox.querySelector('.pub-days button:nth-child(3)').ariaPressed==='true'", "expiry preserved")
        try await expect("shareBox.innerText.includes('3 张图片') && !shareBox.querySelector('.pub-alert')", "all three SVG files accepted")
        try await expect("!/预览|重读|略去|未包含/.test(shareBox.innerText) && !window.executedSVG", "no preview, reread or omission controls")
        try await capture("share-simple")
        try await click("[aria-label=关闭分享]")
        return
      }
      if CommandLine.arguments.contains("--check-refresh") {
        try await checkRefresh(root: testRoot, js: js, expect: expect)
        return
      }
      if CommandLine.arguments.contains("--check-annotations") {
        try await checkAnnotations(root: testRoot, js: js, expect: expect, click: click, fit: fit)
        return
      }
      if CommandLine.arguments.contains("--check-formats") {
        try await checkFormats(root: testRoot, js: js, expect: expect, click: click, fit: fit)
        return
      }
      try await file("波形与延迟.md")
      try await expect(
        "document.querySelectorAll('.demo-slot').length===1 && !qa.frames().length && document.querySelectorAll('article h2').length===2",
        "a single inert demo between Markdown sections")
      try await capture("demo-idle")
      try await expect(
        "document.querySelectorAll('.demo-cap button').length===1 && document.querySelector('.demo-cap .demo-play') && !document.querySelector('.demo-source,[title=查看源码]')",
        "idle demo offers only run, without a source control")
      try await click(".demo-play")
      try await expect(
        "qa.data().value==='1' && qa.data().result.includes('90°') && !document.querySelector('.demo-loading,.demo-error')",
        "original wave example loads in the sandbox", wait: 48)
      try await expect(
        "qa.data().domBlocked && qa.data().nativeBlocked && !document.querySelector('#delay-lab')",
        "frame cannot access reader DOM or native library")
      try await expect(
        "Math.abs(qa.data().height-qa.data().content)<=2 && !qa.data().overflow",
        "frame fits content without nested scrolling")
      try await capture("demo-inline")
      // Deliver pointer events directly to this test WKWebView. Never move the
      // actual system pointer, make the app active or use absolute coordinates.
      let slider =
        try await web.evaluateJavaScript(
          """
          (()=>{const [left,top,w,h]=qa.data().slider, rect=qa.frames()[0].getBoundingClientRect()
            return [rect.x+left,rect.y+top+h/2,w]})()
          """) as! [CGFloat]
      func point(_ type: NSEvent.EventType, _ progress: CGFloat) {
        let p = CGPoint(x: slider[0] + slider[2] * progress, y: window.frame.height - slider[1])
        guard
          let e = NSEvent.mouseEvent(
            with: type, location: p, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseUp ? 0 : 1)
        else { return }
        switch type {
        case .leftMouseDown: web.mouseDown(with: e)
        case .leftMouseDragged: web.mouseDragged(with: e)
        case .leftMouseUp: web.mouseUp(with: e)
        default: break
        }
      }
      point(.leftMouseDown, 0.5)
      try await pause(80)
      for step in 1...6 {
        point(.leftMouseDragged, 0.5 + 0.05 * CGFloat(step))
        try await pause(45)
      }
      point(.leftMouseUp, 0.8)
      try await probe("drag")
      try await expect(
        "Number(qa.data().value)>1.4 && Number(qa.data().value)<1.9",
        "native pointer drag reaches the real waveform slider")
      try await probe("0")
      try await expect("qa.data().equal && qa.data().result.includes('重合')", "zero delay overlaps")
      try await probe("2")
      try await expect(
        "!qa.data().equal && qa.data().result.includes('180°')", "two milliseconds reverses phase")
      try await js(
        """
        window.scrollPane=document.querySelector('.scroller')
        scrollPane.scrollTop=160
        window.originY=scrollPane.scrollTop
        window.before=qa.data()
        """)
      try await click("[title=放大演示]")
      try await probe("large")
      try await expect(
        "document.querySelector('.demo-window:modal') && qa.data().width>before.width && qa.data().key===before.key && qa.data().value==='2'",
        "enlarge in place with the same live input")
      try await capture("demo-large")
      try await probe("escape")
      try await expect(
        "!document.querySelector(':modal') && qa.data().key===before.key && qa.data().value==='2' && Math.abs(originY-scrollPane.scrollTop)<2",
        "escape returns to the same reading position and frame")
      try await probe("more")
      try await expect("qa.data().height>=before.height+178", "expand when the demo gains content")
      try await probe("less")
      try await expect(
        "Math.abs(qa.data().height-before.height)<=2", "shrink when the demo loses content")
      try await click(".aa")
      try await click(".swatches .dark")
      try await click(".aa")
      try await probe("dark")
      try await expect("qa.data().theme==='dark' && qa.data().key===before.key", "live dark theme")
      try await capture("demo-dark")
      try await click(".aa")
      try await click(".swatches .cream")
      try await click(".aa")
      try await probe("cream")
      try await expect(
        "qa.data().theme==='cream' && qa.data().key===before.key", "live cream theme")
      try await fit(480, 820)
      try await js("document.querySelector('.demo-slot').scrollIntoView({block:'center'})")
      try await probe("narrow")
      try await expect(
        "!qa.data().overflow && Math.abs(qa.data().height-qa.data().content)<=2 && document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth+1",
        "narrow live demo fits the page")
      try await capture("demo-narrow")
      try await fit(1370, 1000)
      try await click(".aa")
      try await click(".swatches .light")
      try await click(".aa")
      try await click("[title=重新运行]")
      try await expect(
        "qa.data().key && qa.data().key!==before.key && qa.data().value==='1'",
        "rerun starts a fresh frame", wait: 25)
      try await probe("0")
      try await js("window.before=qa.data()")
      let note = testRoot.appendingPathComponent("波形与延迟.md")
      let original = try String(contentsOf: note, encoding: .utf8)
      let textEdit =
        original.replacingOccurrences(of: "把两条波形叠在一起", with: "外部保存后的标题")
        + "\n\n结尾补充了一段话。\n"
      try textEdit.write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('article h2').textContent==='外部保存后的标题' && document.querySelector('article').textContent.includes('结尾补充')",
        "atomic prose edits update both sides of a live frame", wait: 42)
      try await probe("saved")
      try await expect(
        "qa.data().key===before.key && qa.data().value==='0'",
        "text-only edits preserve interaction")
      try await click(".refresh-library")
      try await probe("refreshed")
      try await expect(
        "qa.data().key===before.key && qa.data().value==='0'",
        "manual rescan preserves unchanged interaction")
      try await click("[title=放大演示]")
      let codeEdit = textEdit.replacingOccurrences(of: "value=\"1\"", with: "value=\"2\"")
      try codeEdit.write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "!qa.frames().length && !document.querySelector(':modal') && document.querySelector('.demo-play')",
        "external code change stops and unmounts enlarged frame", wait: 42)
      try await click(".demo-play")
      try await expect(
        "qa.data().value==='2' && qa.data().key!==before.key",
        "new code takes effect only after a new click", wait: 25)
      try await probe("block")
      try await expect(
        "qa.data().networkBlocked && document.querySelector('.demo-error')",
        "connect-src denied, with inline explanation", wait: 12)
      try await click("[title=停止演示]")
      try await expect(
        "!qa.frames().length && document.querySelector('.demo-play') && !document.querySelector('.demo-error')",
        "stop removes the document and its error")
      let lead = """
        ---
        title: 测试
        ---

        # 交互与正文

        ```html
        <script>throw new Error('只读代码')</script>
        ```

        <div class="demo-slot"><div class="demo-window">普通标签</div></div>

        ```zhiye-demo 第一段
        <output id="same">第一页</output>
        ```
        """
      let gap = String(repeating: "\n\n这是一段位于演示之间的普通文字。", count: 39)
      let end = """
        ## 接着读

        ```zhiye-demo 第二段
        <output id="same">第二页</output>
        ```

        结尾仍然是 Markdown。

        ```zhiye-demo 未闭合
        <script>throw new Error('未写完')</script>
        """
      try (lead + gap + "\n\n" + end).write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('article h1')?.textContent==='交互与正文' && document.querySelectorAll('.demo-slot').length===2 && document.querySelectorAll('.codeframe').length===2 && !qa.frames().length",
        "only complete marked demos run, including after frontmatter", wait: 40)
      try await js("scrollPane.scrollTop=0")
      try await click(".demo-consent button")
      try await expect(
        "qa.data().label==='第一页' && qa.frames().length===1",
        "run all defers below-fold demos", wait: 20)
      try await js("scrollPane.scrollTop=scrollPane.scrollHeight")
      try await expect(
        "qa.data(1).label==='第二页' && qa.frames().length===2 && qa.data().key!==qa.data(1).key && !document.querySelector('#same')",
        "independent demos can reuse DOM IDs", wait: 20)
      try await js("window.keys=qa.frames().map(f=>f.sample.key)")
      try (lead + gap + "\n\n段落中间也可以修改。\n\n" + end).write(
        to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('article').textContent.includes('段落中间也可以修改') && qa.frames().every((f,i)=>f.sample?.key===keys[i]) && qa.frames().length===2",
        "multiple attached documents survive edits between them", wait: 40)
      try await file("使用说明.md")
      try await expect(
        "!qa.frames().length && !document.querySelector('.demo-slot')",
        "leaving the note unmounts running demos")
      try await file("波形与延迟.md")
      try await expect(
        "!qa.frames().length && document.querySelectorAll('.demo-play').length===2",
        "no persistent script permission")
      try original.write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('.demo-name')?.textContent.includes('高频')", "restore initial note",
        wait: 40)
      send("find")
      try await pause(220)
      func find(_ text: String, result: String) async throws {
        try await js(
          """
          (() => {
            const input = document.querySelector('#find')
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'\(text)')
            input.dispatchEvent(new Event('input',{bubbles:true}))
          })()
          """)
        try await expect(
          "document.querySelector('.find small')?.textContent==='\(result)'",
          "find \(text) → \(result)", wait: 13)
      }
      try await find("高频分量多走了多久", result: "1 / 1")
      try await find("delay-lab", result: "未找到")
      try await find("正弦波相加", result: "1 / 1")
      try await click(".find-tools button:last-child")
      try await click(".outline-btn")
      try await expect(
        "document.querySelector('.outline')?.textContent.includes('两条波形') && document.querySelector('.outline')?.textContent.includes('足够明显')",
        "section outline works across live previews")
      try await click(".outline-btn")
      try check(
        window.attachedSheet == nil && window.screen == monitor,
        "validation ends on selected display without modal sheets")
      let item = NSApp.mainMenu?.item(withTitle: "编辑")?.submenu?.item(withTitle: "复制交互演示模板")
      guard let item, let action = item.action else {
        throw ReaderError.message("template menu missing")
      }
      try check(
        NSApp.sendAction(action, to: item.target, from: item),
        "user can copy template from Edit menu")
      try await pause(340)
      let fragment = validationBoard.string(forType: .string) ?? ""
      try check(
        fragment.contains("```zhiye-demo ") && fragment.hasSuffix("```\n\n"),
        "template includes Markdown fences")
      try ("# 从模板开始\n" + fragment + "后面可以接着写。").write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('.demo-name')?.textContent.includes('边长') && !qa.frames().length",
        "template can be pasted directly into Markdown", wait: 40)
      try await click(".demo-play")
      try await expect(
        "qa.data().label?.includes('16 cm²') && !document.querySelector('.demo-error')",
        "app template produces a working result", wait: 20)
      try await expect(
        "document.querySelectorAll('.demo-cap button').length===3 && !document.querySelector('.demo-source,.demo-slot pre,[title=查看源码]')",
        "running demo shows rerun, enlarge and stop only")
      try check(
        validationBoard.string(forType: .string) == fragment,
        "running a demo does not change clipboard contents")
      try check(
        NSApp.windows.filter { $0.isVisible && $0.canBecomeMain }.allSatisfy {
          $0.screen == monitor
        }, "no unexpected windows on other screens")
      let pair =
        lead + "\n\n## 阅读锚点\n\n在这段文字旁启动两段演示。\n\n"
        + end.components(separatedBy: "```zhiye-demo 未闭合")[0] + gap
      try pair.write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('article h2')?.textContent==='阅读锚点'", "scroll fixture loaded",
        wait: 38)
      try await js(
        """
        window.scrollPane=document.querySelector('.scroller')
        window.edge=()=>document.querySelector('article h2').getBoundingClientRect().top
        scrollPane.scrollTop+=edge()-scrollPane.getBoundingClientRect().top-18
        """)
      try await pause(240)
      try await expect(
        "Math.abs(edge()-scrollPane.getBoundingClientRect().top-18)<2 && document.querySelector('.demo-slot').getBoundingClientRect().bottom<edge()",
        "previous card starts just out of view")
      try await js(
        """
        window.anchorY=edge()
        document.querySelectorAll('.demo-consent button')[1].click()
        """)
      try await expect(
        "qa.frames().length===2 && qa.frames().every(f=>f.sample?.key)",
        "both nearby demos have started", wait: 28)
      if let result = try await web.evaluateJavaScript("JSON.stringify([anchorY,edge()])") {
        output("Anchor before/after " + String(describing: result))
      }
      try await expect(
        "Math.abs(anchorY-edge())<2",
        "a demo loading above the reading position does not move the paragraph")

      let invalid = """
        # 代码出错时

        ```zhiye-demo
        <script>throw new Error('invalid')</script>
        ```

        正文依然可读。
        """
      try invalid.write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('.demo-name')?.textContent==='交互演示' && !qa.frames().length",
        "demo without a caption uses a default label", wait: 42)
      try await click(".demo-play")
      try await expect(
        "document.querySelector('.demo-error')?.textContent.includes('演示运行出错') && document.querySelector('article').textContent.includes('正文依然可读')",
        "script failures stay inside the card and have a readable message", wait: 18)
      // A long Markdown file can restore a saved place while it still has
      // more chunks to attach. Scroll early, before the very last chunk.
      let paragraphs = (1...2300).map { n in
        "第 \(n) 段。" + String(repeating: "在演示和文字之间继续阅读。", count: 6)
      }
      let longNote = "# 排版过程中的滚动\n\n" + paragraphs.joined(separator: "\n\n") + "\n\n" + original
      try longNote.write(to: note, atomically: true, encoding: .utf8)
      try await expect(
        "document.querySelector('article h1')?.textContent==='排版过程中的滚动' && !!document.querySelector('.demo-play')",
        "long interactive document loaded", wait: 95)
      try await js("document.querySelector('.scroller').scrollTop=5200")
      try await pause(450)
      try await file("使用说明.md")
      try await js(
        """
        window.readWhileLoading = new MutationObserver(() => {
          const a=document.querySelector('article:not([data-ready])'), pane=document.querySelector('.scroller')
          if (a?.dataset.page!=='波形与延迟.md' || a.childElementCount<550 || pane.scrollHeight<24500) return
          readWhileLoading.disconnect()
          window.earlyPosition=pane.scrollTop
          pane.scrollTop=18400
        })
        readWhileLoading.observe(document.querySelector('main'),{childList:true,subtree:true})
        """)
      try await file("波形与延迟.md")
      try await expect(
        "Math.abs(window.earlyPosition-5200)<3 && Math.abs(document.querySelector('.scroller').scrollTop-18400)<3",
        "manual scroll while rendering wins over the saved position")
      try await expect("!window.problems.length", "no application JS errors")
    }
  }
#endif
