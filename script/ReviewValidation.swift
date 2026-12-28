#if PREVIEW_TEST
  import AppKit
  import WebKit

  extension PaperApp {
    @MainActor func runReviewChecks() async throws {
      try "".write(to: logURL, atomically: true, encoding: .utf8)
      let root = try checkedFixture(current.root)
      let store = ReviewStore(support: root.deletingLastPathComponent())
      let center = reviews.alerts.center as! TestReviewCenter
      let monitor =
        NSScreen.screens.first {
          $0.localizedName == ProcessInfo.processInfo.environment["ZHIYE_TEST_SCREEN"]
        } ?? NSScreen.screens.first!
      func wait(_ ms: Int = 160) async throws {
        try await Task.sleep(nanoseconds: UInt64(ms) * 1_000_000)
      }
      func fit(_ width: CGFloat, _ height: CGFloat) async throws {
        let frame = monitor.visibleFrame
        window.setContentSize(
          NSSize(width: min(width, frame.width - 8), height: min(height, frame.height - 8)))
        positionReaderWindow()
        try await wait(330)
        try check(
          window.screen == monitor && frame.contains(window.frame),
          "layout on \(monitor.localizedName) \(window.frame)")
      }
      func check(_ ok: Bool, _ label: String) throws {
        if !ok { throw ReaderError.message("FAIL: " + label) }
        output("PASS " + label)
      }
      func js(_ code: String) async throws {
        _ = try await web.evaluateJavaScript(code + ";void 0")
      }
      // WebKit may throttle animations in a background test window.
      func captureStill(_ name: String) async throws {
        try await js(
          """
          document.getAnimations().forEach(a=>{
            if(Number.isFinite(a.effect?.getComputedTiming().endTime))a.finish()
          })
          """)
        try await wait(130)
        try await capture(name)
      }
      func ready() async throws {
        try await js(
          """
          window.q=s=>document.querySelector(s)
          window.all=s=>Array.from(document.querySelectorAll(s))
          window.fill=(selector,v)=>{
            const el=q(selector)
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v)
            el.dispatchEvent(new InputEvent('input',{bubbles:true,data:v}))
          }
          """)
      }
      func expect(_ expression: String, _ label: String, tries: Int = 30) async throws {
        for _ in 0..<tries {
          if (try? await web.evaluateJavaScript("Boolean(" + expression + ")")) as? Bool == true {
            return try check(true, label)
          }
          try await wait(90)
        }
        output(
          String(
            describing: try? await web.evaluateJavaScript(
              "JSON.stringify([window.problems,document.title,document.body.innerText.slice(0,600)])"
            )))
        try? await capture("review-failed")
        try check(false, label)
      }
      func click(_ selector: String) async throws {
        try await js("q('\(selector)').click()")
        try await wait(190)
      }
      func mouse(_ selector: String, secondary: Bool = false) async throws {
        let raw =
          try await web.evaluateJavaScript(
            """
            (()=>{const r=\(secondary && selector == "article h1" ? "getSelection().getRangeAt(0)" : "q('\(selector)')").getBoundingClientRect()
            return [r.x+r.width/2,r.y+r.height/2]})()
            """) as! [Double]
        for down in [true, false] {
          let kind: NSEvent.EventType =
            secondary
            ? (down ? .rightMouseDown : .rightMouseUp)
            : (down ? .leftMouseDown : .leftMouseUp)
          let event = NSEvent.mouseEvent(
            with: kind, location: CGPoint(x: raw[0], y: window.frame.height - raw[1]),
            modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 0, clickCount: 1, pressure: down ? 1 : 0)!
          if secondary {
            if down { web.rightMouseDown(with: event) } else { web.rightMouseUp(with: event) }
          } else if down {
            web.mouseDown(with: event)
          } else {
            web.mouseUp(with: event)
          }
          try await wait(down ? 60 : 340)
        }
      }
      try await fit(1370, 926)
      window.orderFront(nil)
      try await wait(550)
      try await ready()
      try await expect(
        "q('article[data-ready]') && all('.view-buttons button[title][aria-label]').length===4 && !q('.review-count')",
        "clean reading view and icon tabs")
      try check(
        try store.load().items.isEmpty && center.prompts == 0,
        "no sample reviews or permission requests")
      try await captureStill("review-reading")
      let original = try Data(contentsOf: root.appendingPathComponent("读书笔记/阅读的节奏.md"))
      try await js(
        "const range=document.createRange();range.selectNodeContents(q('article h1'));getSelection().removeAllRanges();getSelection().addRange(range)"
      )
      try await mouse("article h1", secondary: true)
      try await expect(
        "q('.remember-selection') && getSelection().toString().includes('阅读的节奏')",
        "native right-click on selected Markdown")
      try await captureStill("review-selection")
      try await mouse(".remember-selection")
      try await expect(
        "q('#review-name')?.value==='阅读的节奏' && q('.pick-note').title.includes('阅读的节奏.md')",
        "only editable selected text is suggested")
      try await click(".review-dialog .default")
      try await expect(
        "!q('.review-dialog') && q('.toast')?.innerText.includes('明天')",
        "selection saved then returned to reader")
      let first = try store.load()
      try check(
        first.items.count == 1 && first.items[0].title == "阅读的节奏",
        "stored a single independent prompt")
      let file = try String(contentsOf: store.file, encoding: .utf8)
      try check(
        first.items[0].link?.path == "读书笔记/阅读的节奏.md" && !file.contains(root.path)
          && !file.contains("anchor") && !file.contains("fingerprint"),
        "optional link contains no root, anchor or fingerprint")
      try check(
        try Data(contentsOf: root.appendingPathComponent("读书笔记/阅读的节奏.md")) == original,
        "Markdown is byte-for-byte unchanged")
      try await mouse(".tree-row[title*=重读]", secondary: true)
      try await expect(
        "q('.review-from-file')", "file menu offers add without changing the current note")
      try await mouse(".review-from-file")
      try await expect(
        "q('#review-name')?.value==='重读与回忆' && q('.pick-note').title.includes('重读与回忆.md') && q('article[data-ready]')?.dataset.page.includes('阅读的节奏')",
        "file menu prefills title and the clicked note")
      try await click(".review-dialog .row button")
      try await js("q('.scroller').scrollTop=252")
      try await wait(450)
      try await js("window.oldNote=q('article');window.oldOffset=q('.scroller').scrollTop")
      try await mouse(".show-reviews")
      try await expect(
        "q('.review-empty') && q('.topic-row') && q('.topic-row small').innerText==='明天'",
        "no due items on first day")
      try await click(".topic-row")
      try await click(".review-actions .review-solid")
      try await expect(
        "q('.review-count')?.textContent==='1' && all('.review-grade').length===3",
        "move tomorrow's question to today")
      try await mouse(".review-grade.clear")
      try await expect(
        "q('.review-empty h2')?.textContent.includes('已完成') && !q('.review-count')",
        "grade completes the day and clears badge")
      try await click(".review-undo")
      try await expect(
        "q('.review-question h2')?.textContent==='阅读的节奏' && q('.review-count')",
        "undo restores question and due date")
      try await click(".review-defer")
      try await expect(
        "!q('.review-count') && q('.review-empty h2')?.textContent.includes('没有待复习')",
        "postponing is not grading")
      try await click(".review-undo")
      try await click(".review-return")
      try await expect(
        "oldNote===q('article') && oldOffset>120 && Math.abs(q('.scroller').scrollTop-oldOffset)<2",
        "return to original paragraph")
      try await js("getSelection().removeAllRanges()")
      send("reviewAdd")
      try await expect(
        "document.activeElement===q('#review-name') && !q('.unlink-note')",
        "shortcut opens composer")
      if let input = web.inputContext?.client {
        let prior = NSRange(location: NSNotFound, length: 0)
        input.setMarkedText(
          "chuang", selectedRange: NSRange(location: 6, length: 0), replacementRange: prior)
        try await wait()
        input.insertText("窗宽", replacementRange: prior)
        try await js(
          "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,bubbles:true}))"
        )
        try await expect(
          "q('#review-name')?.value==='窗宽' && q('dialog:modal')",
          "Chinese IME commit never submits early")
      }
      try await js(
        "q('#review-name').dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}))")
      try await wait()
      try await click(".batch-mode")
      try await click(".batch-formats button:last-child")
      try await js(#"fill('#review-batch','窗宽和窗位分别改变了什么？\n慢慢读\n\n阅读的节奏\n慢慢读')"#)
      try await js(
        "q('#review-batch').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,bubbles:true,cancelable:true}))"
      )
      try await expect(
        "!q('dialog:modal')&&q('.toast')?.textContent.includes('跳过 2 条')",
        "batch entry skips duplicates and empty lines")
      try check(try store.load().items.count == 3, "saved only unique topics")
      send("reviewToggle")
      try await expect("q('.review-question')", "return via native command")
      try await click(".review-manage")
      try await js("fill('.review-dialog input','阅读的节奏与速度')")
      try await click(".review-dialog .default")
      try await expect(
        "q('.review-question h2')?.textContent==='阅读的节奏与速度'", "renaming preserves state")
      try await click(".review-manage")
      try await click(".review-pause")
      try await expect(
        "!q('.review-count') && q('.review-queue').innerText.includes('已暂停')",
        "paused topic leaves due list")
      try await js("all('.topic-row').at(-1).click()")
      try await wait()
      try await click(".review-actions .review-solid")
      try await expect(
        "q('.review-progress strong').innerText==='接下来'", "resuming schedules tomorrow")
      try await click(".review-manage")
      try await click(".review-delete")
      try await expect("q('.review-confirm-delete')", "removal requires confirmation")
      try await click(".review-confirm-delete")
      try await expect("all('.topic-row').length===2", "deleted only selected topic")
      try await click(".review-undo")
      try await expect("all('.topic-row').length===3", "undo deletion")
      try await click(".review-alerts")
      try await expect(
        "q('.review-setting input[role=switch]')?.checked===false", "notifications off by default")
      try await expect(
        "document.activeElement===q('.reminder-title') && !q('.review-dialog button:focus')",
        "opening reminder focuses the heading, not the close action")
      try check(center.prompts == 0, "opening settings is not consent")
      try await click("[role=switch]")
      try await click(".review-dialog .default")
      try await expect(
        "q('.review-dialog .invalid') && q('.review-dialog').innerText.includes('允许通知')",
        "denial handled in context")
      try check(center.prompts == 1 && center.scheduled.isEmpty, "no notifications on denial")
      center.status = "allowed"
      try await js("fill('.review-dialog input[type=time]','19:15')")
      try await click(".review-dialog .default")
      try await expect(
        "q('.review-alerts')?.getAttribute('aria-pressed')==='true'", "enable reminders")
      try check(
        try store.load().reminder.time == "19:15" && !center.scheduled.isEmpty,
        "custom reminder time persisted")
      try await click(".review-alerts")
      try await captureStill("review-reminders")
      try await click("[role=switch]")
      try await click(".review-dialog .default")
      try check(center.scheduled.isEmpty, "switch off cancels pending requests")
      let path = "影像基础/CT 图像显示.md"
      let group = root.appendingPathComponent("影像基础")
      try fm.createDirectory(at: group, withIntermediateDirectories: true)
      try "# CT 图像显示\n\n## 窗宽与窗位\n\n复习用的示例笔记。".write(
        to: root.appendingPathComponent(path), atomically: true, encoding: .utf8)
      try "# 像素与体素".write(
        to: group.appendingPathComponent("像素与体素.md"), atomically: true, encoding: .utf8)
      try "# 图像重建".write(
        to: group.appendingPathComponent("图像重建.md"), atomically: true, encoding: .utf8)
      for kind in ["CT", "MR"] {
        let sub = group.appendingPathComponent(kind)
        try fm.createDirectory(at: sub, withIntermediateDirectories: true)
        try "# 图像质量".write(
          to: sub.appendingPathComponent("图像质量.md"), atomically: true, encoding: .utf8)
      }
      try await wait(700)
      send("reload")
      try await wait(680)
      try await js("q('.review-feedback button[aria-label]')?.click()")
      try await click(".review-new")
      try await expect(
        "q('#review-name')?.value==='' && !q('.unlink-note')", "new topic starts unlinked")
      try await js("fill('#review-name','CT 窗宽与窗位')")
      try await js(
        "q('#review-name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))"
      )
      try await expect(
        "document.activeElement===q('.recall-input')", "enter goes from title to question")
      if let input = web.inputContext?.client {
        let prior = NSRange(location: NSNotFound, length: 0)
        input.setMarkedText(
          "chuang", selectedRange: NSRange(location: 6, length: 0), replacementRange: prior)
        try await wait()
        input.insertText("窗位", replacementRange: prior)
        try await js(
          "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,bubbles:true}))"
        )
        try await expect(
          "q('.recall-input')?.value==='窗位' && all('.recall-input').length===1 && q('dialog:modal')",
          "IME confirmation in a question does not insert a second row")
        try await js(
          "document.activeElement.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}))"
        )
        try await wait()
      }
      try await js("fill('.recall-input','窗宽和窗位分别控制什么？')")
      try await js(
        "q('.recall-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))"
      )
      try await expect(
        "all('.recall-input').length===2 && document.activeElement===all('.recall-input')[1]",
        "enter adds a question, does not submit")
      try await js("fill('.question-line:nth-child(2) textarea','保持窗位不变，缩小窗宽会怎样影响对比度？')")
      try await click(".question-add")
      try await js("fill('.question-line:nth-child(3) textarea','如何根据窗宽和窗位算出显示范围的上下限？')")
      try await click(".pick-note")
      try await expect(
        "document.activeElement===q('.note-picker input') && q('.picker-file.picker-cursor')?.innerText.includes('当前笔记')",
        "focus picker and reveal current note inside its folder")
      try await expect(
        "q('.picker-folder[title=读书笔记]')?.getAttribute('aria-expanded')==='true' && q('.picker-folder[title=技术手记]')?.getAttribute('aria-expanded')==='true'",
        "picker inherits sidebar folders")
      try await click(".picker-folder[title=影像基础]")
      try await expect(
        "!!q('.picker-folder[title$=CT]') && !q('.picker-file[title$=\"图像质量.md\"]')",
        "subfolders start collapsed")
      try await click(".picker-folder[title$=CT]")
      try await expect(
        "q('.picker-file[aria-level=\"3\"]')?.title==='影像基础/CT/图像质量.md'",
        "reveal a nested note on demand")
      try await js("fill('.note-picker input','图像质量')")
      try await expect(
        "all('.picker-file').length===2 && all('.picker-folder').length===3 && q('.picker-folder[title=影像基础]')",
        "same filenames retain both parent folders")
      try await captureStill("review-tree-search")
      try await click(".note-picker .search button")
      try await expect(
        "q('.picker-folder[title$=CT]').ariaExpanded==='true' && q('.picker-folder[title$=MR]').ariaExpanded==='false'",
        "clearing search restores expansion")
      try await js("fill('.note-picker input','影像基础')")
      try await expect("all('.picker-file').length===5", "search by folder")
      try await wait(900)
      try await captureStill("review-picker")
      try await click(".picker-file[title$=\"CT 图像显示.md\"]")
      try await expect(
        "q('.pick-note').title.includes('CT 图像显示.md') && all('.recall-input').length===3 && q('#review-name').value==='CT 窗宽与窗位'",
        "chosen note keeps the custom title and all questions")
      try await expect(
        "q('.tree-row[title=影像基础]')?.getAttribute('aria-expanded')==='false'",
        "picker expansion leaves reader unchanged")
      try await captureStill("review-add")
      try await click(".review-dialog .default")
      try await expect(
        "all('.topic-row').length===4 && !q('dialog:modal')", "multiple questions form one review")
      let saved = try store.load().items.last!
      try check(
        saved.link?.path == path && saved.questions?.count == 3 && saved.title == "CT 窗宽与窗位",
        "title, questions and link persist")
      try await js("all('.topic-row').find(b=>b.innerText.includes('CT 窗宽')).click()")
      try await expect(
        "all('.recall-list li').length===3 && q('.linked-note')",
        "questions before opening the whole note")
      try await click(".linked-note")
      try await expect(
        "q('article[data-ready]')?.dataset.page.includes('CT 图像显示') && q('.review-return')",
        "reads linked note")
      try await click(".review-return")
      try await expect(
        "q('.review-question h2')?.textContent==='CT 窗宽与窗位' && all('.recall-list li').length===3",
        "return to same questions")
      try await click(".review-manage")
      try await click(".unlink-note")
      try await click(".remove-question")
      try await click(".review-dialog .default")
      let changed = try store.load().items.last!
      try check(
        changed.link == nil && changed.questions?.count == 2 && changed.due == saved.due
          && changed.id == saved.id, "unlink and edit preserve identity and due day")
      try await click(".review-undo")
      try await expect(
        "q('.linked-note') && all('.recall-list li').length===3", "undo question and link edits")
      try await click(".review-new")
      try await click(".pick-note")
      try await js("fill('.note-picker input','重读')")
      try await expect("all('.picker-file').length===1", "search by filename")
      try await click(".picker-file")
      try await expect("q('#review-name').value==='重读与回忆'", "note offers a title when empty")
      try await click(".review-dialog .default")
      try await expect("all('.topic-row').length===5", "add from note only")
      try await click(".review-new")
      try await js(
        #"""
        const data=new DataTransfer()
        data.setData('text/plain','## 采样与重建\n1. 什么是混叠？\n2、如何避免？')
        const paste=new Event('paste',{bubbles:true,cancelable:true})
        Object.defineProperty(paste,'clipboardData',{value:data})
        q('#review-name').dispatchEvent(paste)
        """#)
      try await expect(
        "q('#review-name').value==='采样与重建' && all('.recall-input').length===2 && all('.recall-input')[1].value==='如何避免？'",
        "paste a heading and numbered questions in one operation")
      try await click(".pick-note")
      try await js("fill('.note-picker input','网页收藏')")
      try await expect("all('.picker-file').length===1", "HTML notes are selectable")
      try await click(".picker-file")
      try await click(".review-dialog .default")
      try await expect("all('.topic-row').length===6", "save pasted group")
      try await js("all('.topic-row').find(b=>b.innerText.includes('采样与重建')).click()")
      try await wait()
      try await click(".linked-note")
      try await expect(
        "q('main>iframe') && !q('main>iframe').sandbox.contains('allow-scripts')",
        "HTML shortcut preserves script restrictions")
      try await click(".review-return")
      try await expect(
        "q('.review-question h2')?.innerText==='采样与重建' && all('.recall-list li').length===2",
        "back from HTML note")
      let beforeAppend = try store.load().items
      try await click(".review-new")
      try await click(".batch-mode")
      try await js(
        #"fill('#review-batch','采样与重建\n什么是混叠？\n采样间隔如何影响图像？')"#)
      try await expect(
        "q('.batch-append') && q('.batch-skip') && q('.pick-batch-note')",
        "same title offers an optional append without changing the default")
      try await click(".batch-append")
      try await click(".batch-name")
      try await expect(
        "all('.batch-entry li').length===1 && q('.batch-entry li').innerText.includes('采样间隔') && q('dialog .default').textContent.includes('追加 1 题')",
        "append previews only the new question")
      try await captureStill("review-append")
      try await click(".review-dialog .default")
      try await expect(
        "all('.topic-row').length===6 && all('.recall-list li').length===3",
        "explicit append updates the open group")
      var expectedAppend = beforeAppend
      expectedAppend[expectedAppend.count - 1].questions?.append("采样间隔如何影响图像？")
      try check(
        try store.load().items == expectedAppend,
        "appending keeps every old question, link, ID and scheduled date")
      try await click(".review-undo")
      try check(try store.load().items == beforeAppend, "undo only removes the appended question")
      try await click(".review-new")
      try await click(".batch-mode")
      try await js(
        #"fill('#review-batch','CT 图像质量\n1. 如何衡量噪声？\n2. 怎样描述空间分辨率？\n\nMR 图像质量\n- 信噪比受哪些因素影响？\n\n图像对比度\n怎样比较对比度？')"#
      )
      try await expect(
        "all('.batch-entry').length===3 && q('.batch-summary').innerText.includes('4 个问题') && !q('.pick-note')",
        "batch preview has three topics and four questions")
      try await click(".batch-entry:first-child .pick-batch-note")
      try await js("fill('.note-picker input','CT 图像质量')")
      try await expect(
        "all('.picker-file').length===1 && q('.picker-file').title==='影像基础/CT/图像质量.md'",
        "filter first note by directory and name")
      try await click(".picker-file")
      try await click(".batch-entry:nth-child(2) .pick-batch-note")
      try await js("fill('.note-picker input','MR 图像质量')")
      try await expect(
        "all('.picker-file').length===1 && q('.picker-file').title==='影像基础/MR/图像质量.md'",
        "filter second note by directory and name")
      try await click(".picker-file")
      try await click(".batch-entry:first-child .batch-name")
      try await expect(
        "all('.batch-entry li').length===2 && all('.batch-unlink').length===2 && q('dialog .default').textContent.includes('3 条')",
        "preview expands questions and keeps choices separate")
      try await captureStill("review-batch")
      try await click(".review-dialog .default")
      try await expect("all('.topic-row').length===9", "atomic batch creation")
      let added = Array(try store.load().items.suffix(3))
      try check(
        added.map { $0.questions?.count ?? 0 } == [2, 1, 1],
        "pasted questions stay with their own titles")
      try check(
        added[0].link?.path == "影像基础/CT/图像质量.md" && added[1].link?.path == "影像基础/MR/图像质量.md"
          && added[2].link == nil, "two same-name notes and a separate unlinked review")
      try await click(".review-undo")
      try await expect("all('.topic-row').length===6", "one undo removes only this batch")
      try await js("fill('#query','上下限')")
      try await expect(
        "all('.topic-row').length===1 && q('.topic-row').innerText.includes('CT 窗宽')",
        "find a title by one of its questions")
      try await js("fill('#query','')")
      let sampleTitles = [
        "CT 窗宽与窗位", "怎样判断图像中是否存在混叠？", "部分容积效应", "频域中的相位", "运动伪影的来源", "噪声功率谱", "图像的对比度与分辨率", "时间分辨率",
        "阅读的节奏", "重建与滤波",
      ]
      let calendar = Calendar(identifier: .gregorian)
      func day(_ offset: Int) -> String {
        ReviewAlert.dayString(calendar.date(byAdding: .day, value: offset, to: Date())!, calendar)
      }
      let offsets = [-2, -1, 0, 1, 1, 3, 4, 7, 14, 30]
      var topics: [ReviewData.Item] = []
      for (n, title) in sampleTitles.enumerated() {
        var topic = ReviewData.Item(
          id: UUID().uuidString, title: title, created: 1000 + Int64(n),
          due: day(offsets[n]), step: n == 1 ? 1 : 0,
          last: n == 0 ? day(-3) : n == 1 ? day(-4) : nil,
          rating: n == 0 ? "again" : n == 1 ? "clear" : nil, deferred: nil, paused: n > 7
        )
        if n == 0 {
          topic.link = saved.link
          topic.questions = saved.questions
          topic.past = [
            .init(day: day(-4), rating: "clear"), .init(day: day(-7), rating: "clear"),
            .init(day: day(-9), rating: "uncertain"), .init(day: day(-10), rating: "again"),
          ]
        }
        topics.append(topic)
      }
      let previous = try store.load()
      let populated = ReviewData(
        version: 1, revision: UUID().uuidString, items: topics, reminder: previous.reminder)
      _ = try store.save(populated.json(), replacing: previous.revision)
      try await click(".review-return")
      web.reload()
      try await wait(770)
      try await ready()
      try await expect(
        "q('article[data-ready]') && q('.review-count')?.innerText==='3' && !q('.review-pane')",
        "fresh web session opens reading with correct count")
      reviews.showDue()
      try await expect(
        "q('.review-question h2')?.innerText.includes('窗宽')", "notification opens due question")
      try await wait(470)
      try await expect(
        "all('.recall-list li').length===3 && q('.linked-note:not(.missing)')",
        "relaunch preserves questions and weak link")
      try await expect(
        "!/逾期|已过期|已过 [0-9]/.test(document.body.innerText) && q('.topic-row').title.includes('今天')",
        "past and new prompts are both available today without a missed-day badge")
      try await captureStill("review-today")
      let beforeBrowsing = try Data(contentsOf: store.file)
      let overviewTab = ".review-tabs [data-view=schedule]"
      let cardsTab = ".review-tabs [data-view=cards]"
      let rhythmTab = ".review-tabs [data-view=rhythm]"
      try await mouse(overviewTab)
      try await expect(
        "all('.month-day').length===42 && all('.plan-topic').length===3 && q('.month-day[aria-current=date] b').innerText==='3'",
        "calendar opens on the same three due topics as the queue")
      try await expect(
        "!/逾期|已过期/.test(q('.plan-agenda').innerText)",
        "today lists all available topics without a missed-day label")
      try await captureStill("review-schedule")
      try await mouse(".plan-month button[aria-label=下个月]")
      try await expect(
        "q('.month-day[aria-pressed=true]').dataset.date.slice(0,7)!=='\(day(0).prefix(7))'",
        "next month crosses a year boundary when needed")
      try await click(".plan-today")
      try await click(".next-planned")
      try await expect(
        "all('.plan-topic').length===2 && q('.month-day[aria-pressed=true]').dataset.date==='\(day(1))'",
        "next occupied day groups both upcoming topics, excluding paused ones")
      try await click(".plan-topic")
      try await expect(
        "q('.review-question h2').innerText==='频域中的相位' && !q('.review-grade')",
        "future day opens a preview without grading")
      try await click(overviewTab)
      try await expect(
        "q('.month-day[aria-pressed=true]').dataset.date==='\(day(1))'",
        "returning to the schedule keeps the selected date")
      try await click(".plan-today")
      try await click(".plan-topic")
      try await mouse(rhythmTab)
      try await expect(
        "all('.recall-round').length===6 && all('.recall-branch').length===3 && q('.recall-round[aria-current=step] button').innerText==='今天' && all('.rhythm-result time').map(t=>t.dateTime).join()==='\(day(1)),\(day(2)),\(day(3))' && all('.rhythm-log li').length===4",
        "rhythm derives actual dates and a bounded self-assessment log")
      try await captureStill("review-rhythm")
      try await click(".rhythm-log .rhythm-section-head button")
      try await expect("all('.rhythm-log li').length===5", "expand the previous self-assessments")
      try await click(".rhythm-log li button")
      try await expect(
        "q('.month-day[aria-pressed=true]').dataset.date==='\(day(-3))' && q('.plan-topic .is-done').innerText.includes('没想起')",
        "follow a previous result back to its real date")
      try await click(".plan-today")
      try await click(rhythmTab)
      try await click(".rhythm-steps button:last-child")
      try await expect(
        "q('.rhythm-open').innerText.includes('混叠') && q('.rhythm-result:last-child time').dateTime==='\(day(7))'",
        "browse another topic and see its own interval")
      try await expect(
        "all('.recall-round[data-done]').length===1 && q('.recall-round[aria-current=step]').textContent.includes('第 2 轮')",
        "one complete round and the real next round are distinct")
      try await captureStill("review-map")
      try await click(".recall-round[aria-current] button")
      try await expect(
        "q('.review-question h2').innerText.includes('混叠')",
        "current node opens the matching review card without grading it")
      try await click(rhythmTab)
      try await click(".rhythm-steps button:first-child")
      try await click(cardsTab)
      try check(
        try Data(contentsOf: store.file) == beforeBrowsing,
        "calendar and rhythm browsing never change the on-disk review list")
      try await click(".topic-row:nth-child(3)")
      try await expect("q('.review-question h2')?.textContent.includes('混叠')", "manual selection")
      try await click(".review-browse")
      try await expect(
        "q('#query').value.includes('混叠') && q('.search-body').getAttribute('aria-pressed')==='true'",
        "lookup creates temporary body search")
      try await js("fill('#query','旧车票')")
      try await expect("q('.tree-row.result')", "look up in current library")
      try await click(".tree-row.result")
      try await expect(
        "q('article[data-ready]')?.dataset.page.includes('重读与回忆') && q('.review-return')",
        "read another note")
      try await click(".review-return")
      try await expect(
        "q('.review-question h2')?.innerText.includes('混叠') && q('.review-count').innerText==='3'",
        "lookup does not grade or lose position in queue")
      try await click(".review-return")
      try await expect(
        "q('article[data-ready]')?.dataset.page.includes('阅读的节奏') && q('#query').value===''",
        "temporary search discarded and note restored")
      try await click(".aa")
      try await click(".swatches .dark")
      try await click(".aa")
      try await click(".show-reviews")
      try await captureStill("review-dark-questions")
      try await click(".review-new")
      try await click(".batch-mode")
      try await js(#"fill('#review-batch','CT 图像质量\n如何衡量噪声？\n怎样描述空间分辨率？\n\nMR 图像质量\n信噪比受哪些因素影响？')"#)
      try await expect(
        "q('.batch-summary').innerText.includes('3 个问题')", "dark preview displays both groups")
      try await click(".batch-entry:first-child .pick-batch-note")
      try await js("fill('.note-picker input','图像质量')")
      try await expect("all('.picker-file').length===2", "dark picker displays both matches")
      try await captureStill("review-dark-picker")
      try await click(".picker-file[title=\"影像基础/CT/图像质量.md\"]")
      try await expect(
        "document.activeElement===q('.batch-entry:first-child .pick-batch-note')",
        "focus returns to the entry that opened the picker")
      try await click(".batch-entry:nth-child(2) .pick-batch-note")
      try await js("fill('.note-picker input','MR 图像质量')")
      try await expect("all('.picker-file').length===1", "pick MR only")
      try await click(".picker-file")
      try await click(".batch-entry:first-child .batch-name")
      try await expect(
        "all('.batch-entry li').length===2 && all('.batch-unlink').length===2",
        "dark preview shows independent links")
      try await captureStill("review-dark-batch")
      try await click(".batch-formats button:last-child")
      try await js(#"fill('#review-batch','CT 图像质量\nMR 图像质量')"#)
      try await expect(
        "all('.batch-entry').length===2 && all('.batch-unlink').length===2",
        "titles-only format retains both note choices")
      try await click(".batch-formats button:first-child")
      try await expect(
        "all('.batch-entry').length===1 && all('.batch-unlink').length===1",
        "only grouped titles can receive links")
      try await click(".batch-formats button:last-child")
      try await expect(
        "all('.pick-batch-note')[0].title.includes('/CT/') && all('.pick-batch-note')[1].title.includes('/MR/')",
        "format round trip restores the second choice")
      try await click(".batch-formats button:first-child")
      try await click(".batch-unlink")
      try await click(".batch-formats button:last-child")
      try await expect(
        "all('.batch-unlink').length===1 && all('.pick-batch-note')[1].title.includes('/MR/')",
        "format round trip respects explicit unlink")
      try await click(".review-dialog .row button")
      try await expect(
        "!q('dialog:modal') && all('.topic-row').length===10",
        "canceling a batch does not change saved reviews")
      try await click(".review-grade.clear")
      try await expect(
        "q('.review-progress').innerText.includes('1 / 3')", "progress counts a real grade")
      try await wait(300)
      try await captureStill("review-dark")
      try await click(overviewTab)
      try await expect(
        "all('.plan-topic').length===3 && all('.plan-topic .is-done').length===1 && q('.month-day[aria-current=date] .month-done').innerText==='1'",
        "grading moves a pending topic to completed today")
      try await captureStill("review-schedule-dark")
      try await click(".plan-topic:has(.is-done)")
      try await click(rhythmTab)
      try await expect(
        "q('.recall-round[aria-current=step]').innerText.includes('第 2 轮') && q('.rhythm-result:last-child time').dateTime==='\(day(10))'",
        "after a clear grade the preview starts from the next scheduled date")
      try await captureStill("review-rhythm-dark")
      try await click(overviewTab)
      let undoAction = NSApp.mainMenu?.items.compactMap { $0.submenu?.item(withTitle: "撤销复习操作") }.first
      try check(undoAction != nil && undoAction.map { validateMenuItem($0) } == true, "native review undo available")
      if let undoAction, let action = undoAction.action {
        try check(NSApp.sendAction(action, to: undoAction.target, from: undoAction), "native review undo routed")
      }
      try await expect(
        "all('.plan-topic .is-done').length===0 && all('.plan-topic').length===3 && q('.review-count').innerText==='3'",
        "undo restores both the calendar and the due queue")
      try check(try store.load().items == topics, "undo also restores the exact assessment history")
      try await click(cardsTab)
      try await click(".review-grade.clear")
      try await expect("q('.review-undo') && q('.review-count').innerText==='2'", "second grade")
      try await fit(450, 390)
      try await expect(
        "q('aside').classList.contains('hide') && q('.review-undo').getBoundingClientRect().bottom<=innerHeight && q('.review-pane').scrollWidth===q('.review-pane').clientWidth",
        "smallest window fits controls, undo and question")
      try await captureStill("review-small")
      for tab in [overviewTab, rhythmTab, cardsTab] {
        try await click(tab)
        try await expect(
          "['.review-header','.review-pane','.review-content'].every(s=>q(s).scrollWidth<=q(s).clientWidth+1)",
          "review views fit compact windows")
      }
      try await click(".review-undo")
      try await fit(1370, 926)
      try await click(".review-return")
      try await click(".aa")
      try await click(".swatches .light")
      try await click(".aa")
      let moved = group.appendingPathComponent("更名后的文件.md")
      try fm.moveItem(at: root.appendingPathComponent(path), to: moved)
      try await wait(700)
      send("reload")
      try await wait(650)
      try await click(".show-reviews")
      try await expect(
        "q('.linked-note.missing') && all('.recall-list li').length===3",
        "moving a note preserves questions without reading the new path")
      try await click(".linked-note.missing")
      try await expect("q('.note-picker')", "repair opens the picker")
      try await js("fill('.note-picker input','更名后的文件')")
      try await expect(
        "all('.picker-file').length===1", "pick moved note by its new name")
      try await click(".picker-file")
      try await click(".review-dialog .default")
      try await expect(
        "q('.linked-note:not(.missing)')?.innerText.includes('更名后的文件')",
        "relink without changing title or queue")
      let repaired = try store.load().items[0]
      try check(
        repaired.id == topics[0].id && repaired.step == topics[0].step
          && repaired.due == topics[0].due && repaired.questions == topics[0].questions,
        "repaired link keeps questions, schedule and original identity")
      try await click(".review-return")
      let newRoot = root.deletingLastPathComponent().appendingPathComponent("另一个空目录")
      try fm.createDirectory(at: newRoot, withIntermediateDirectories: true)
      try fm.moveItem(
        at: root.appendingPathComponent("读书笔记/阅读的节奏.md"), to: root.appendingPathComponent("已移动.md"))
      try await wait(720)
      setTestLibrary(newRoot)
      send("reload")
      try await expect("q('.blank') && !q('article')", "empty library")
      try await click(".show-reviews")
      try await expect(
        "q('.review-count').innerText==='3' && all('.topic-row').length===10",
        "switching to an empty library does not change reviews")
      try await expect(
        "q('.linked-note.missing') && all('.recall-list li').length===3",
        "other vault retains all questions, no link resolution")
      try await click(".review-grade.uncertain")
      try await expect("q('.review-count').innerText==='2'", "review without notes")
      let priorList = try store.load()
      let many = (0..<1200).map { index in
        ReviewData.Item(
          id: UUID().uuidString,
          title: String(repeating: "复习题目很长时仍应能切换视图", count: 8) + " \(index)",
          created: Int64(index), due: day(0), step: 0, last: nil, rating: nil,
          deferred: nil, paused: false,
          questions: index == 0 ? (1...24).map { "第 \($0) 个问题，检查从日程或节奏回到这张卡片时的位置。" } : nil)
      }
      let crowded = ReviewData(
        version: 1, revision: UUID().uuidString, items: many, reminder: priorList.reminder)
      _ = try store.save(crowded.json(), replacing: priorList.revision)
      try await js("document.dispatchEvent(new Event('paper-review-refresh'))")
      try await expect("all('.recall-list li').length===24", "loaded a long review card")
      try await click(overviewTab)
      try await click(".plan-today")
      try await expect(
        "all('.plan-topic').length===40 && q('.plan-list').scrollHeight>q('.plan-list').clientHeight+200 && q('.plan-month').getBoundingClientRect().bottom<=innerHeight",
        "long queues scroll independently of the month")
      try await click(".plan-more")
      try await expect("all('.plan-topic').length===80", "show next batch on demand")
      try await fit(450, 460)
      try await click(cardsTab)
      try await js("q('.review-pane').scrollTop=540")
      try await wait(220)
      for tab in [rhythmTab, overviewTab] {
        try await click(tab)
        try await expect(
          "q('.review-pane').scrollWidth<=q('.review-pane').clientWidth+1",
          "long titles fit compact review views")
        try await click(cardsTab)
        try await expect("Math.abs(q('.review-pane').scrollTop-540)<2", "long card keeps scroll position")
      }
      try await expect("problems.length===0", "no script or rendering errors")
      try check(center.prompts == 1, "no unexpected system prompts")
      try check(
        NSApp.windows.filter { $0.isVisible && $0.canBecomeMain }.allSatisfy {
          $0.screen == monitor
        }, "only test windows on selected screen")
    }
  }
#endif
