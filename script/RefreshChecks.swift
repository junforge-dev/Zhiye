#if PREVIEW_TEST
  import AppKit
  import WebKit

  extension PaperApp {
    @MainActor func checkRefresh(
      root: URL, js: (String) async throws -> Void,
      expect: (String, String, Int) async throws -> Void
    ) async throws {
      let root = try checkedFixture(root)
      let category = root.appendingPathComponent("重要概念/医学影像")
      let old = category.appendingPathComponent("旧分类")
      let name = "扫描原理.md"
      let note = old.appendingPathComponent(name)
      let sibling = old.appendingPathComponent("旧笔记.md")
      let added = old.appendingPathComponent("新增笔记.md")
      let moved = category.appendingPathComponent("新分类")
      func save(_ url: URL, _ title: String) throws {
        try "# \(title)\n\n## \(title) · 小节\n\n\(title)内容。\n".write(
          to: url, atomically: true, encoding: .utf8)
      }
      func clickRefresh() async throws {
        try await expect(
          "!q('.refresh-library').disabled && !q('.toast')", "ready for manual refresh", 55)
        try await js("window.atSuccess=null; q('.refresh-library').click()")
      }

      // Block only filesystem notifications. The real button, native scan and
      // reads, worker, React tree and WebKit page are left intact.
      try await js(
        #"""
        window.q=s=>document.querySelector(s)
        window.shown=path=>Array.from(document.querySelectorAll('.tree-row')).some(n=>n.title===path)
        window.selected=()=>q('.tree-row[aria-selected=true]')?.title
        window.pageState=()=>({path:q('article[data-ready]')?.dataset.page,
          title:q('article h1')?.textContent,selected:selected(),
          busy:q('.refresh-library').disabled,
          added:shown('重要概念/医学影像/旧分类/新增笔记.md'),old:shown('重要概念/医学影像/旧分类/旧笔记.md')})
        window.receiver=paperEvent
        window.monitorEnabled=false
        Object.defineProperty(window,'paperEvent',{configurable:true,
          get:()=> (key,value)=>{if(monitorEnabled||key!=='changed')receiver(key,value)},
          set:f=>{window.receiver=f}})
        new MutationObserver(()=>{
          if(!window.atSuccess && q('.toast')?.textContent.includes('笔记库已刷新'))
            window.atSuccess=pageState()
        }).observe(q('.app'),{childList:true,characterData:true,subtree:true})
        """#)
      try fm.createDirectory(at: old, withIntermediateDirectories: true)
      try save(note, "修改之前")
      try save(sibling, "即将删除")
      try await clickRefresh()
      try await expect("shown('重要概念') && window.atSuccess", "initial folder scan", 60)
      try await js("paperEvent('navigate','重要概念/医学影像/旧分类/扫描原理.md')")
      try await expect(
        "pageState().title==='修改之前' && pageState().old && selected()===pageState().path",
        "deep note open in its original folder", 48)
      let originalDate = try fm.attributesOfItem(atPath: note.path)[.modificationDate]!
      try save(note, "修改之后")
      try fm.setAttributes([.modificationDate: originalDate], ofItemAtPath: note.path)
      try fm.removeItem(at: sibling)
      try save(added, "新增笔记")
      try await clickRefresh()
      try await expect(
        "pageState().added && !pageState().old && pageState().title==='修改之后' && window.atSuccess",
        "one click replaces same-size Markdown and the nested file list", 60)
      output(
        "At refresh success "
          + (try await web.evaluateJavaScript("JSON.stringify(atSuccess)") as? String ?? ""))
      let accurate =
        try await web.evaluateJavaScript(
          "atSuccess.title==='修改之后' && atSuccess.added && !atSuccess.old && !atSuccess.busy"
        ) as? Bool
      try await capture("refresh-edited")

      // Insert more rows ahead of the selection than the sidebar can mount.
      let batch = (0..<90).map { old.appendingPathComponent("00-\($0).md") }
      for url in batch { try save(url, "批量新增") }
      try await js("window.keptTitle=q('article h1')")
      try await clickRefresh()
      try await expect(
        "window.atSuccess && keptTitle===q('article h1')",
        "unchanged text remains attached across a manual refresh", 60)
      try await expect(
        "window.atSuccess?.selected===pageState().path && q('.tree').scrollTop>0",
        "bulk insert keeps the current file visible before announcing success", 20)
      for url in batch { try fm.removeItem(at: url) }
      try await js("keptTitle.textContent='过期显示'")
      try await clickRefresh()
      try await expect(
        "window.atSuccess?.title==='修改之后' && atSuccess.selected===atSuccess.path && pageState().title==='修改之后'",
        "repair stale text even if the saved source has not changed", 60)

      // Exercise the actual menu route, independently of web keyboard events.
      try await expect(
        "!q('.refresh-library').disabled && !q('.toast')", "ready for the menu command", 55)
      try save(note, "菜单刷新")
      try fm.removeItem(at: added)
      try await js("window.atSuccess=null")
      guard let menu = NSApp.mainMenu?.item(withTitle: "文件")?.submenu,
        let command = menu.item(withTitle: "刷新笔记库"), command.keyEquivalent == "r",
        command.keyEquivalentModifierMask == .command
      else { throw ReaderError.message("FAIL: native refresh shortcut missing") }
      menu.performActionForItem(at: menu.index(of: command))
      try await expect(
        "window.atSuccess?.title==='菜单刷新' && !atSuccess.added && !atSuccess.busy && atSuccess.selected===atSuccess.path",
        "native Command-R refresh updates both panes before success", 55)
      try save(added, "新增笔记")

      try fm.moveItem(at: old, to: moved)
      try save(moved.appendingPathComponent(name), "移动后再修改")
      try await clickRefresh()
      try await expect(
        "window.atSuccess && !q('.refresh-library').disabled",
        "refresh completed after directory move", 60)
      output(
        "After directory move "
          + (try await web.evaluateJavaScript("JSON.stringify(pageState())") as? String ?? ""))
      try await capture("refresh-moved")
      try await expect(
        "selected()==='重要概念/医学影像/新分类/扫描原理.md' && pageState().title==='移动后再修改' && !shown('重要概念/医学影像/旧分类')",
        "the current note follows a moved folder and atomic rewrite", 22)
      guard accurate == true else {
        throw ReaderError.message(
          "FAIL: refresh announced success while the previous article was visible")
      }
      output("PASS success follows both the tree and current article")
      let renamed = moved.appendingPathComponent("重建流程.md")
      try fm.moveItem(at: moved.appendingPathComponent(name), to: renamed)
      try await clickRefresh()
      try await expect(
        "window.atSuccess?.path==='重要概念/医学影像/新分类/重建流程.md' && selected()===atSuccess.path && atSuccess.title==='移动后再修改'",
        "rename of the current file keeps the new leaf selected", 60)

      // Same name and path, completely new directory and document objects.
      let replacement = category.appendingPathComponent(".replacement")
      try fm.createDirectory(at: replacement, withIntermediateDirectories: true)
      try save(replacement.appendingPathComponent("重建流程.md"), "替换后的文稿")
      try save(replacement.appendingPathComponent("重建参数.md"), "新参数")
      try fm.moveItem(at: moved, to: category.appendingPathComponent(".old"))
      try fm.moveItem(at: replacement, to: moved)
      try await clickRefresh()
      try await expect(
        "window.atSuccess?.title==='替换后的文稿' && shown('重要概念/医学影像/新分类/重建参数.md') && !shown('重要概念/医学影像/新分类/新增笔记.md')",
        "folder replacement at the same path invalidates both views", 60)

      // Trigger a genuine size-limit error, then recover without navigating away.
      func oversize(_ url: URL) throws {
        let handle = try FileHandle(forWritingTo: url)
        defer { try? handle.close() }
        try handle.truncate(atOffset: 65 * 1024 * 1024)
      }
      try oversize(renamed)
      try await clickRefresh()
      try await expect(
        "!window.atSuccess && q('.toast')?.textContent.includes('失败') && !q('.refresh-library').disabled && pageState().title==='替换后的文稿'",
        "read failure keeps the previous Markdown without reporting success", 50)
      try save(renamed, "重试成功")
      let html = root.appendingPathComponent("交互示例.html")
      try "<h1>示例</h1>".write(to: html, atomically: true, encoding: .utf8)
      try await clickRefresh()
      try await expect(
        "window.atSuccess?.title==='重试成功' && shown('交互示例.html')", "retry after a failed read", 50)
      try await js("paperEvent('navigate','交互示例.html')")
      try await expect("q('main iframe')?.title==='交互示例.html'", "open HTML for refresh", 50)
      try oversize(html)
      try await clickRefresh()
      try await expect(
        "!window.atSuccess && q('.toast')?.textContent.includes('失败') && !q('.refresh-library').disabled",
        "a WebKit fallback error page is not a successful HTML refresh", 50)
      try "<h1>更新后的示例</h1>".write(to: html, atomically: true, encoding: .utf8)
      try await js("window.oldFrame=q('main iframe')")
      try await clickRefresh()
      try await expect(
        "window.atSuccess && q('main iframe')!==oldFrame && !q('.refresh-library').disabled",
        "retry loads a new HTML frame", 60)
      try await js("paperEvent('navigate','重要概念/医学影像/新分类/重建流程.md')")
      try await expect("pageState().title==='重试成功'", "back to the current Markdown note", 40)
      let other = root.appendingPathComponent("整理后/重建流程.md")
      try fm.createDirectory(
        at: other.deletingLastPathComponent(), withIntermediateDirectories: true)
      try fm.copyItem(at: renamed, to: other)
      try fm.removeItem(at: renamed)
      try await clickRefresh()
      try await expect(
        "window.atSuccess?.title==='重试成功' && selected()==='整理后/重建流程.md'",
        "copy then delete follows an identical, unambiguous note", 60)

      // An unrelated note with the same common name must not inherit the open document.
      try save(renamed, "同名但不同内容")
      try fm.removeItem(at: other)
      try await clickRefresh()
      try await expect(
        "!q('article') && !selected() && q('.blank')?.innerText.includes('原笔记已移动或删除')",
        "do not transfer reading position to an unrelated namesake", 60)
      try await clickRefresh()
      try await expect(
        "window.atSuccess && !q('article') && !selected()", "wait for an explicit selection", 60)
      try await js("paperEvent('navigate','重要概念/医学影像/新分类/重建流程.md')")
      try await expect("pageState().title==='同名但不同内容'", "choose another note explicitly", 50)
      let active = renamed

      // Reading the note can succeed while part of the directory is inaccessible.
      let restricted = root.appendingPathComponent("未能读取")
      try fm.createDirectory(at: restricted, withIntermediateDirectories: true)
      try save(restricted.appendingPathComponent("文件.md"), "稍后恢复")
      try fm.setAttributes([.posixPermissions: 0], ofItemAtPath: restricted.path)
      defer { try? fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: restricted.path) }
      if !fm.isReadableFile(atPath: restricted.path) {
        try save(active, "目录部分不可读")
        try await clickRefresh()
        try await expect(
          "!window.atSuccess && pageState().title==='目录部分不可读' && !q('.refresh-library').disabled && q('.toast')?.textContent.includes('未能读取')",
          "do not report a complete scan when a subfolder was inaccessible", 52)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: restricted.path)
        try await clickRefresh()
        try await expect(
          "window.atSuccess && shown('未能读取')", "folder available after permission is restored", 55)
      }
      try await js("window.monitorEnabled=true")
      try save(active, "监听更新")
      try await expect(
        "pageState().title==='监听更新'", "automatic updates resume after manual refresh", 55)
      // Consecutive image paragraphs have identical text. Keep the same picture
      // in view even if a front insertion changes the length before decoding.
      try await js("window.monitorEnabled=false")
      var pictures: [String] = []
      for i in 0..<38 {
        let url = active.deletingLastPathComponent().appendingPathComponent("图\(i).svg")
        let svg = "<svg xmlns='http://www.w3.org/2000/svg' width='680' height='\(200 + i%3*45)'><rect width='680' height='300' fill='#ecf0fc'/><text x='35' y='65' font-size='32'>图 \(i)</text></svg>"
        try svg.write(to: url, atomically: true, encoding: .utf8)
        pictures.append("![图\(i)](图\(i).svg)\n\n")
      }
      try pictures.dropFirst(2).joined().write(to: active, atomically: true, encoding: .utf8)
      try await clickRefresh()
      try await expect(
        "window.atSuccess && document.querySelectorAll('article img').length===36",
        "open 36 image-only paragraphs", 60)
      try await js("window.picture=()=>q('article img[alt=图16]');window.seek=()=>{q('.scroller').scrollTop+=picture().getBoundingClientRect().top-54}")
      try await expect(
        "(seek(),picture().naturalWidth>0 && Math.abs(picture().getBoundingClientRect().top-54)<2)",
        "seek to the fifteenth picture", 60)
      try await clickRefresh()
      try await expect("window.atSuccess && picture().naturalWidth>0", "unchanged image list reloaded", 65)
      try await js("seek();window.oldY=picture().getBoundingClientRect().top")
      try pictures.joined().write(to: active, atomically: true, encoding: .utf8)
      try await clickRefresh()
      try await expect(
        "window.atSuccess && document.querySelectorAll('article img').length===38 && picture().naturalWidth>0",
        "decode the same photo after two leading inserts", 80)
      try await Task.sleep(nanoseconds: 350_000_000)
      try await expect(
        "Math.abs(picture().getBoundingClientRect().top-oldY)<3",
        "photo stays in place after images load", 35)
      output("Photo anchor drift in px " + (try await web.evaluateJavaScript("String(picture().getBoundingClientRect().top-oldY)") as? String ?? ""))
      try await expect("!problems.length", "refresh completed without JavaScript errors", 0)
    }
  }
#endif
