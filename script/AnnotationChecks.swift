#if PREVIEW_TEST
  import AppKit
  import WebKit

  extension PaperApp {
    @MainActor func checkAnnotations(
      root: URL, js: (String) async throws -> Void,
      expect: (String, String, Int) async throws -> Void, click: (String) async throws -> Void,
      fit: (CGFloat, CGFloat) async throws -> Void
    ) async throws {
      let file = try checkedFixture(root).appendingPathComponent("波形与延迟.md")
      try await fit(1536, 1024)
      let content = """
        ---
        title: 灰阶映射
        ---
        # 灰阶映射

        观察同一条灰阶带，为什么有时看得清暗部细节，有时只看得见亮部？

        ## 线性映射

        把输入灰度想成一把从 0 到 255 的尺子。**窗位**决定尺子上观察的中心，**窗宽**决定覆盖的范围。

        > 显示范围之外的灰度会被压到两端。

        ## 观察与比较

        保持窗宽不变，分别向左和向右调整窗位。观察亮部和暗部的细节。

        保持窗宽不变，再对照边缘的明暗变化。

        - 空间分辨率与对比度
        - 图像处理的基本步骤

        | 步骤 | 内容 |
        |---|---|
        | 观察 | 记录观察结果 |

        重点是理解**两种变化**的区别，不要背公式。
        """
      let raw = "\u{FEFF}" + content.replacingOccurrences(of: "\n", with: "\r\n")
      func bytes() throws -> Data { try Data(contentsOf: file) }
      func source() throws -> String { String(decoding: try bytes(), as: UTF8.self) }
      func check(_ item: Bool, _ name: String) throws {
        guard item else { throw ReaderError.message("FAIL: " + name) }
        output("PASS " + name)
      }
      func edit(_ text: String) throws {
        try Data(text.utf8).write(to: file, options: .atomic)
      }
      func select(_ text: String, occurrence: Int = 0) async throws {
        try await js("pick('\(text)',\(occurrence))")
        try await expect(
          "q('.ink-tools') && (getSelection().toString()==='\(text)' || (document.activeElement===q('.ink-writer textarea') && q('.ink-writing-quote')?.textContent==='\(text)'))",
          "selection \(text)", 20)
      }
      func add(_ text: String, _ style: String, count: Int) async throws {
        try await select(text)
        try await click(".ink-set-" + style)
        try await expect(
          "all('[data-ink]').length===\(count) && !q('.ink-tools')",
          "\(style) saved and restored in rendered article", 48)
      }
      try edit(raw)
      func stamp() throws -> [String] {
        let a = try fm.attributesOfItem(atPath: file.path)
        return [
          String(describing: a[.systemFileNumber]),
          String(describing: (a[.modificationDate] as? Date)?.timeIntervalSince1970),
          String(describing: a[.size]),
        ]
      }
      let pristine = try stamp()
      try await js(
        #"""
        window.q=s=>document.querySelector(s)
        window.all=s=>Array.from(document.querySelectorAll(s))
        window.inkPath=style=>q('[data-ink-style="'+style+'"]')
        window.inkOn=id=>q('[data-ink="'+id+'"]')
        window.inkRanges=(style='highlight')=>Array.from(CSS.highlights?.get('ink-'+style)||[])
        window.tinted=(text,where='article')=>inkRanges().some(r=>r.toString()===text && q(where)?.contains(r.startContainer))
        window.tapInk=el=>{
          const r=el.getClientRects()[0]
          el.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+3,clientY:r.top+r.height/2}))
        }
        window.pick=(text,occurrence=0)=>{
          for(const el of all('article :is(p,h1,h2,li,th,td)')){
            let i=-1
            while((i=el.textContent.indexOf(text,i+1))>=0){
              if(occurrence-->0) continue
              const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
              const r=new Range()
              let off=0,x,first
              while(x=walker.nextNode()){
                if(!first&&i<off+x.length){first=x;r.setStart(x,i-off)}
                if(first && i+text.length<=off+x.length){r.setEnd(x,i+text.length-off);break}
                off+=x.length
              }
              const s=getSelection();s.removeAllRanges();s.addRange(r)
              el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}))
              return
            }
          }
          throw Error('missing selection: '+text)
        }
        window.fill=text=>{
          const field=q('.ink-writer textarea')
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,text)
          field.dispatchEvent(new Event('input',{bubbles:true}))
        }
        window.escapeInk=()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
        all('.tree-row').find(x=>x.textContent==='波形与延迟.md').click()
        """#)
      try await expect(
        "q('article[data-ready] h1')?.innerText==='灰阶映射' && window.paperAnnotations",
        "annotation fixture in WebKit", 52)
      try await select("尺子上观察的中心")
      try await expect(
        #"""
        all('.ink-action').length===4 && all('.ink-actions button').every(b=>
          !b.textContent.trim() && b.querySelector('svg') && b.getAttribute('aria-label') && b.title
        ) && all('.ink-action').every((b,i)=>
          b.getAttribute('aria-keyshortcuts')==='Meta+'+(i+1) && b.title.includes('⌘'+(i+1))
        ) && q('.ink-tools').offsetWidth<300
        """#,
        "compact icon buttons keep accessible labels and shortcut hints", 5)
      try await capture("ink-tools")
      try await click(".ink-set-comment")
      try await js("fill('取消后不会落盘');escapeInk()")
      try check(
        try bytes() == Data(raw.utf8), "open, select and cancel leave the note byte-identical")
      try await js("window.unchangedTable = q('article table')")
      try await add("尺子上观察的中心", "highlight", count: 1)
      try await expect(
        "window.unchangedTable===q('article table')",
        "single-node selection keeps unrelated blocks mounted", 10)
      try await add("窗宽", "underline", count: 2)
      try await add("灰度会被压到两端", "wave", count: 3)
      try await select("保持窗宽不变")
      try await click(".ink-set-comment")
      try await js("fill('调整窗位时，怎么判断哪部分的细节会变亮？')")
      try await capture("ink-writing")
      try await click(".ink-writer .ink-primary")
      try await expect(
        "all('[data-ink]').length===4 && q('.ink-margin button')", "comment and margin indicator",
        38)
      let four = try source()
      try check(
        try bytes() == Data(raw.utf8) && stamp() == pristine,
        "all four styles preserve every byte, mtime and inode in writable UTF-8 Markdown")
      try await expect(
        "!q('article [id^=zy-]') && !q('article [class*=zy-line-]')",
        "no DOM anchors or source maps for new annotations", 4)
      try await click(".outline-btn")
      try await click(".dock-outline")
      try await click(".ink-tabs button:nth-child(2)")
      try await expect(
        "all('.ink-item').length===4 && q('.ink-summary')?.innerText.includes('怎么判断')",
        "docked annotation list", 12)
      try await expect(
        """
        (() => {
          const range = new Range()
          range.selectNodeContents(all('article strong').find(n=>n.textContent==='窗宽'))
          const a = range.getClientRects()[0], line = inkPath('underline')
          const b = line.getPointAtLength(0).matrixTransform(line.getScreenCTM())
          const bubble = q('.ink-margin button').getBoundingClientRect()
          const mark = inkRanges('comment')[0].getClientRects()[0]
          return Math.abs(b.x-a.left)<1.5 && Math.abs(b.y-a.bottom)<1.5 &&
            Math.abs(mark.top+mark.height/2-bubble.top-bubble.height/2)<1.5 &&
            bubble.right < q('.inline-outline').getBoundingClientRect().left
        })()
        """, "ink and speech bubble align after docking at a new wrap width", 24)
      try await capture("ink-light")
      try await click(".ink-margin button")
      try await click(".ink-tools .remember-selection")
      try await expect(
        "q('#review-name')?.value==='保持窗宽不变' && !q('.recall-input')?.value && q('.review-use-comment')",
        "review from annotation is opt-in", 15)
      try await click(".review-use-comment")
      try await expect(
        "q('.recall-input')?.value.includes('怎么判断') && q('.pick-note')?.title.includes('波形与延迟.md')",
        "copy comment once into a question and keep a whole-note link", 15)
      try await capture("ink-question")
      try await click(".review-dialog .default")
      try await expect(
        "q('.reading-review-feedback .review-undo')", "reading offers review undo", 16)
      try await click(".reading-review-feedback .review-undo")
      try await expect(
        "!q('.reading-review-feedback .review-undo') && q('.ink-summary')?.innerText.includes('怎么判断')",
        "review undo preserves the annotation", 15)
      try check(try source() == four, "review and undo leave Markdown intact")
      // Use the same note without YAML for the comparison views. A document
      // edited externally can change its front matter independently of the text.
      let body = String(four[four.range(of: "# 灰阶映射")!.lowerBound...])
      try edit(body)
      try await expect(
        "!q('.front') && all('[data-ink]').length===4",
        "unrelated front matter edits preserve text matches", 60)
      try await click(".aa")
      try await click(".swatches .dark")
      try await click(".aa")
      try await select("边缘的明暗变化")
      try await expect(
        "getComputedStyle(q('.ink-tools')).position==='fixed' && q('.ink-tools').dataset.side && q('.ink-tools').scrollWidth<=q('.ink-tools').clientWidth+1",
        "anchored toolbar and layout", 10)
      try await expect(
        """
        parseFloat(getComputedStyle(q('.inline-outline')).opacity)===1
        && parseFloat(getComputedStyle(q('.ink-tools')).opacity)===1
        && q('article').getBoundingClientRect().right<q('.inline-outline').getBoundingClientRect().left-15
        && tinted('尺子上观察的中心') && inkPath('underline')?.getTotalLength()>0 && inkPath('wave')?.getTotalLength()>0
        """, "finished panel, column alignment and selection styles in inactive WebKit", 24)
      try await capture("ink-reference")
      try await click(".ink-set-comment")
      try await js("fill('如果只改变窗位，原来的细节会怎样变化？')")
      try await capture("ink-editor")
      try await js("escapeInk()")
      try await click(".aa")
      try await click(".swatches .cream")
      try await click(".aa")
      try await capture("ink-cream")
      try await click(".aa")
      try await click(".swatches .light")
      try await click(".aa")
      try await capture("ink-paper")
      try edit(four)
      try await expect(
        "q('.front') && all('[data-ink]').length===4", "restore front matter and BOM", 65)
      try await expect(
        "!q('.ink-copy-rules') && !q('.inline-outline').innerText.includes('AI') && q('.ink-filter')",
        "personal annotation panel without assistant prompts", 10)
      try await click(".ink-margin button")
      try await expect("q('.ink-comment-text')?.innerText.includes('怎么判断')", "read comment", 8)
      try await click(".ink-set-highlight")
      try await expect(
        "all('[data-ink-style=highlight]').length===2 && q('.ink-margin button')",
        "change style, preserve comment", 15)
      try await js("getSelection().removeAllRanges()")
      try await click(".ink-margin button")
      try await click(".ink-comment-text")
      try await js("fill('新批注 · 对照亮部和暗部')")
      try await click(".ink-writer .ink-primary")
      try await expect("q('.ink-summary')?.textContent.includes('新批注')", "edit comment", 10)
      try check(try source() == four, "style and comment edits are local")
      try await click(".aa")
      try await click(".swatches .dark")
      try await click(".aa")
      try await capture("ink-dark")
      try await add("空间分辨率与对比度", "underline", count: 5)
      try await add("记录观察结果", "highlight", count: 6)
      try await add("理解两种变化的区别", "wave", count: 7)
      func webString(_ code: String) async throws -> String {
        guard let value = try await web.evaluateJavaScript(code) as? String else {
          throw ReaderError.message("FAIL missing value for " + code)
        }
        return value
      }
      try check(
        try bytes() == Data(raw.utf8),
        "list, cell and bold selections also leave Markdown untouched")
      try await expect(
        "q('.ink-search input') && all('.ink-item').length===7",
        "filter available for larger lists", 12)
      let start = try await webString("inkPath('highlight').dataset.ink")
      let old = "尺子上观察的中心"
      let phrase = "显示区间的中心位置"
      let other = "<span id=\"\(start)\">\(phrase)</span>"
      let changed = raw.replacingOccurrences(of: old, with: other)
      try edit(changed)
      let saved = try stamp()
      try await expect(
        "q('article').textContent.includes('\(phrase)') && !inkOn('\(start)') && q('.ink-group')?.textContent.includes('未匹配') && q('.ink-discard')",
        "an HTML id cannot keep a rewritten passage annotated", 85)
      try await expect(
        "!q('.outline-btn')?.dataset.pending && !q('.ink-candidate') && q('.ink-list')?.textContent.includes('\(old)')",
        "unmatched mark stays out of reading view without prompts", 12)
      try await expect(
        "all('.ink-discard').length===1 && all('[data-ink]').length===6",
        "nearby repeated words survive an unrelated change without jumping", 15)
      try await capture("ink-reposition")
      try await click(".ink-discard")
      try await expect(
        "!q('.ink-list').textContent.includes('\(old)') && !q('.ink-group')",
        "discard unmatched range", 20)
      try await click(".ink-banner button")
      try await expect(
        "q('.ink-list').textContent.includes('\(old)') && q('.ink-discard')",
        "undo discarding unmatched range", 20)
      try await click(".ink-relink")
      try await select(phrase)
      try await expect(
        "q('.ink-comparison')?.textContent.includes('\(old)') && q('.ink-comparison')?.textContent.includes('\(phrase)')",
        "manual reselect compares the two excerpts", 15)
      try await click(".ink-tools .ink-primary")
      try await expect(
        "inkOn('\(start)') && tinted('\(phrase)') && !q('.ink-group')",
        "manual placement restores a local range", 40)
      try check(
        try bytes() == Data(changed.utf8) && stamp() == saved,
        "discard, undo and relink do not touch existing tags, mtime or inode")
      try await js("tapInk(q('#\(start)'))")
      try await expect(
        "q('.ink-before')?.textContent.includes('\(old)')",
        "original excerpt preserved after manual positioning", 15)
      try await js("escapeInk()")
      let missing = changed.replacingOccurrences(of: other, with: phrase)
      try edit(missing)
      try await expect(
        "!q('#\(start)') && tinted('\(phrase)') && all('[data-ink]').length===7",
        "removing old HTML in another editor leaves text positions intact", 85)
      try check(try bytes() == Data(missing.utf8), "reader does not put removed tags back")
      try await js("q('.scroller').scrollTop=0;getSelection().removeAllRanges()")
      try await click(".ink-margin button")
      try await click(".ink-remove")
      try await expect(
        "!q('.ink-margin button') && q('.ink-banner')?.innerText.includes('撤销')",
        "remove and undo affordance", 10)
      try await click(".ink-banner button")
      try await expect(
        "q('.ink-margin button') && q('.ink-list')?.innerText.includes('新批注')",
        "undo restores content, comment and style", 20)
      try check(try source() == missing, "delete and undo never rewrite the note")
      try await select("观察同一条灰阶带")
      try await click(".ink-set-comment")
      try await js("fill('尚未提交的草稿')")
      let race = missing + "\r\n\r\n新的段落比旧选区更晚保存。"
      try edit(race)
      try await expect(
        "q('.ink-error')?.textContent.includes('更新') && q('.ink-writer textarea')?.value==='尚未提交的草稿'",
        "outdated selection keeps draft instead of overwriting external edits", 75)
      try check(try source() == race, "disk snapshot wins on concurrent edit")
      try await click(".ink-writer button")
      try await select("观察同一条灰阶带")
      try await expect(
        "q('.ink-writer textarea')?.value==='尚未提交的草稿'", "restore draft on reselect", 6)
      try await js("escapeInk()")
      try await fit(450, 420)
      try await js("q('.scroller').scrollTop=0")
      try await select("观察同一条灰阶带")
      try await expect(
        "q('.ink-tools').getBoundingClientRect().left>=0 && q('.ink-tools').getBoundingClientRect().right<=innerWidth && q('.ink-tools').scrollWidth<=q('.ink-tools').clientWidth+1",
        "toolbar fits the minimum window", 8)
      try await capture("ink-narrow")
      try await js("escapeInk()")
      try await fit(1340, 900)
      try await js("q('.scroller').scrollTop=0")
      try await select("调整窗位")
      try await click(".ink-set-underline")
      try await expect(
        "inkPath('underline')?.getTotalLength()>0 && all('.ink-excerpt').some(el=>el.textContent==='调整窗位')",
        "plain-text mark after an outside save", 35)
      try check(try bytes() == Data(race.utf8), "adding another mark does not replace a newer note")
      // Use a separate file so changes never depend on the user's notes.
      let a = root.appendingPathComponent("采样原件.md")
      let b = root.appendingPathComponent("采样副本.md")
      let c = root.appendingPathComponent("采样修订.md")
      let sample = "# 采样延时与波形\n\n图中的信号延时为 1000 ms，请比较两条曲线的相位变化。\n\n再比较输入和输出。"
      try Data(sample.utf8).write(to: a)
      try await js("paperEvent('reload')")
      func open(_ name: String) async throws {
        try await expect(
          "all('.tree-row').some(e=>e.textContent==='\(name)')", "file available " + name, 90)
        try await js("paperEvent('navigate','\(name)')")
        try await expect(
          "q('article[data-ready]')?.dataset.page==='\(name)' && q('.ink-tabs')",
          "open " + name, 70)
        try await click(".ink-tabs button:nth-child(2)")
      }
      try await open(a.lastPathComponent)
      try await add("1000 ms", "highlight", count: 1)
      let first = try String(contentsOf: a, encoding: .utf8)
      for value in ["21000 ms", "-1000 ms", "1000 ms²", "1001 ms", "1000\nms"] {
        let newText = sample.replacingOccurrences(of: "1000 ms", with: value)
        try Data(newText.utf8).write(to: a, options: .atomic)
        let token = value.replacingOccurrences(of: "\n", with: "\\n")
        let condition =
          value.contains("\n")
          ? "all('.ink-layer [data-ink]').length===1 && inkRanges().map(r=>r.toString()).join('').replace(/\\s/g,'')==='1000ms' && !q('.ink-group')"
          : "!q('.ink-layer [data-ink]') && q('.ink-group')?.textContent.includes('未匹配')"
        try await expect(
          "q('article[data-ready]')?.textContent.includes('\(token)') && (\(condition))",
          "quantity boundary after external save " + token, 85)
        try check(
          try Data(contentsOf: a) == Data(newText.utf8), "automatic match never edits " + token)
      }
      try Data(first.utf8).write(to: a, options: .atomic)
      try await expect(
        "!q('article span[id^=zy-]') && tinted('1000 ms')",
        "original text matches again", 70)
      try await add("相位变化", "wave", count: 2)
      try await js("paperEvent('navigate','波形与延迟.md')")
      try await expect(
        "q('article[data-ready]')?.dataset.page==='波形与延迟.md'", "return before copying", 48)
      try Data(first.utf8).write(to: b)
      try Data(first.utf8).write(to: c)
      try fm.removeItem(at: a)
      try await js("paperEvent('reload')")
      try await open(c.lastPathComponent)
      try await expect(
        "q('.ink-library') && !q('[data-ink]') && q('.ink-empty') && !q('.ink-source')",
        "opening a copy does not import annotations or suggest a match", 70)
      try await click(".ink-library")
      try await expect(
        "q('.ink-library-back') && all('.ink-item').length===2 && q('.ink-source')?.textContent==='采样原件.md'",
        "orphaned notes can be recovered or discarded by hand", 25)
      try await js(
        "all('.ink-row').find(r=>r.textContent.includes('1000 ms')).querySelector('.ink-relink').click()"
      )
      try await select("1000 ms")
      try await expect(
        "q('.ink-comparison') && q('.ink-primary')?.textContent.includes('关联到本篇')",
        "manual cross-note assignment", 15)
      try await click(".ink-tools .ink-primary")
      try await expect(
        "tinted('1000 ms') && all('.ink-relink').length===1",
        "only the chosen mark moves to the new note", 40)
      try await click(".ink-relink")
      try await select("比较输入和输出")
      try await click(".ink-tools .ink-primary")
      try await expect(
        "inkPath('wave')?.getTotalLength()>0 && !q('.ink-library') && !q('.ink-library-back')",
        "manual reselect leaves no orphaned records", 40)
      try await open(b.lastPathComponent)
      try await expect(
        "q('.ink-empty') && !q('[data-ink]') && !q('.ink-library')", "other copy stays private", 30)
      try await add("1000 ms", "underline", count: 1)
      try await expect(
        "inkPath('underline') && !inkPath('highlight')", "independent marking of the same quote", 15
      )
      try await open(c.lastPathComponent)
      try await expect(
        "tinted('1000 ms') && inkPath('wave') && !inkPath('underline')",
        "marking the same text in a copy cannot alter the original", 30)
      try check(
        try Data(contentsOf: b) == Data(sample.utf8) && Data(contentsOf: c) == Data(sample.utf8),
        "manual reselect, creation and edits leave all copies byte-identical")
      try await checkReadingRanges(
        root: root, js: js, expect: expect, click: click, open: open, fit: fit)
      try await checkFormulaSelection(root: root, js: js, expect: expect, click: click, open: open)
      try await open("波形与延迟.md")
      try await expect(
        "q('.ink-margin button')?.title.includes('新批注')", "original file still annotated", 38)
      try await js("window.location.reload()")
      try await expect(
        "document.querySelector('article[data-ready]') && document.querySelector('.ink-layer [data-ink]') && document.querySelector('.ink-margin button')?.title.includes('新批注')",
        "annotations restored after a WebKit reload", 80)
      try await expect("!problems.length", "no JavaScript errors", 0)
    }

    @MainActor private func checkFormulaSelection(
      root: URL, js: (String) async throws -> Void,
      expect: (String, String, Int) async throws -> Void,
      click: (String) async throws -> Void, open: (String) async throws -> Void
    ) async throws {
      let file = try checkedFixture(root).appendingPathComponent("图像配准笔记.md")
      let source = #"""
        # 图像配准笔记

        ## 联合直方图与香农互信息

        将有效配对的 `(CT 值, PET 值)` 分别量化到 `B` 个灰度区间，得到联合分布 $p(x,y)$ 及边缘概率 $p(x)$、$p(y)$。

        $$
        MI(X,Y)=\sum_{x,y}p(x,y)\log\frac{p(x,y)}{p(x)p(y)}
        $$

        ### 边缘与细节

        目标间距为 `targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖`，实际误差为 `|x − y|`。

        改变窗位时，图像中**同一种组织**看起来可能更亮，也可能更暗。
        """#
      try Data(source.utf8).write(to: file)
      try await js("paperEvent('reload')")
      try await open(file.lastPathComponent)
      try await expect("all('article p .katex').length>=3", "mixed code and inline math", 40)
      try await js(
        #"""
        (()=>{
          const article=q('article'), p=q('article p'), before=article.style.cssText
          article.style.cssText='--size:21px;--leading:1.87;width:675px'
          document.dispatchEvent(new Event('paper-layout'))
          const originalHeight=p.getBoundingClientRect().height
          window.clearFormulaTest=()=>{article.style.cssText=before}
          window.pickFormula=(show=false)=>{
            const range=new Range()
            range.setStart(p.firstChild,1)
            range.setEnd(p.lastChild,p.lastChild.length-1)
            const s=getSelection()
            s.removeAllRanges()
            s.addRange(range)
            if(show)p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}))
          }
          window.distinctLines=(path,checkHeight=true)=>{
            if(!path?.getAttribute('d') || !path.getScreenCTM())return false
            // WebKit may retain the native selection during a focus change.
            // Its own background must stay clear even after saving a mark.
            if(getComputedStyle(p,'::selection').backgroundColor!=='rgba(0, 0, 0, 0)')return false
            const box=p.getBoundingClientRect()
            if(checkHeight && box.height!==originalHeight)return false
            const inv=path.getScreenCTM().inverse()
            const hit=(x,y)=>path.isPointInFill(new DOMPoint(x,y).matrixTransform(inv))
            const middle=n=>{
              const r=new Range()
              r.selectNodeContents(n)
              const run=r.getClientRects()[0]
              return {x:run.left+run.width/2,y:run.top+run.height/2}
            }
            const a=middle(p.firstChild), b=middle([...p.childNodes].find(n=>n.textContent.includes('边缘概率')))
            if(!hit(a.x,a.y)||!hit(b.x,b.y)||b.y<=a.y)return false
            const gap=(a.y+b.y)/2
            for(let dy=-1;dy<=1;dy++)
              for(let x=box.left;x<box.right;x+=2)if(hit(x,gap+dy))return false
            return true
          }
          pickFormula()
        })()
        """#)
      try await expect(
        "q('article[data-ink-overlay]') && !q('.ink-tools') && distinctLines(q('.ink-selection path')) && getSelection().toString().includes('边缘概率')",
        "dragging preserves native selection with a visible line gap", 20)
      try await js("pickFormula(true)")
      try await expect(
        "q('.ink-tools') && distinctLines(q('.ink-selection path'))",
        "mixed selection stays separated when the icon bar opens", 25)
      try await capture("ink-formulas")
      try await click(".ink-set-comment")
      try await expect(
        "q('.ink-writer') && distinctLines(q('.ink-selection path'))",
        "comment draft retains the same line geometry", 20)
      try await capture("ink-formulas-draft")
      try await click(".ink-actions [aria-label=取消]")
      try await expect(
        "!q('.ink-tools') && getSelection().isCollapsed && !q('.ink-selection path')?.getAttribute('d')",
        "cancelling clears temporary line paint", 20)
      try await js("pickFormula(true)")
      try await expect("q('.ink-set-highlight')", "select the mixed paragraph again", 20)
      try await click(".ink-set-highlight")
      try await expect(
        "!q('.ink-tools') && getSelection().isCollapsed && !q('.ink-selection path')?.getAttribute('d') && distinctLines(inkPath('highlight'))",
        "saved highlight keeps a gap and does not reflow the paragraph", 42)
      try await capture("ink-formulas-saved")
      try await js(
        #"""
        q('article').style.cssText='--size:19px;--leading:1.68;width:611px'
        document.dispatchEvent(new Event('paper-layout'))
        """#)
      try await expect("distinctLines(inkPath('highlight'),false)", "line gap survives reflow", 20)
      try await js("clearFormulaTest()")
      try await js(
        """
        window.pickSpacing = () => {
          const p = q('article .inline-formula').parentElement
          p.scrollIntoView({block:'center'})
          const range = new Range()
          range.selectNodeContents(p)
          const sel=getSelection()
          sel.removeAllRanges();sel.addRange(range)
          p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}))
        }
        pickSpacing()
        """)
      try await expect("q('.ink-set-comment')", "select the typeset fraction", 22)
      try await click(".ink-set-comment")
      try await expect(
        "q('.ink-writing-quote')?.title==='目标间距为 targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖，实际误差为 |x − y|。'",
        "annotation keeps original norm and fraction in reading order", 18)
      try await click(".ink-actions [aria-label=取消]")
      try await js("pickSpacing()")
      try await expect("q('.ink-set-underline')", "select fraction and absolute value", 20)
      try await click(".ink-set-underline")
      try await expect("inkPath('underline')?.getAttribute('d')", "saved formula is located in the rendered article", 36)
      try await capture("ink-code-math")
      guard try Data(contentsOf: file) == Data(source.utf8) else {
        throw NSError(domain: "Formula selection changed the note", code: 1)
      }
    }

    @MainActor private func checkReadingRanges(
      root: URL, js: (String) async throws -> Void,
      expect: (String, String, Int) async throws -> Void,
      click: (String) async throws -> Void, open: (String) async throws -> Void,
      fit: (CGFloat, CGFloat) async throws -> Void
    ) async throws {
      let file = try checkedFixture(root).appendingPathComponent("阅读与标注.md")
      let text = """
        # 灰阶观察笔记

        ## 观察与比较

        一张灰阶图中，**窗宽**决定显示的灰度范围。

        保持窗宽不变，调整窗位，观察亮部和暗部的细节。

        | 观察对象 | 参数 | 关注点 |
        | --- | --- | --- |
        | 亮部 | 高灰度 | 亮部细节 |
        | 暗部 | 低灰度 | 暗部细节 |

        ## 记录思路

        > 先对照原图，再记录变化。

        - 选择一个参考点
        - 比较两次结果

        结合 [相关笔记](波形与延迟.md) 和 `示例数据` 核对结论。

        复习时尝试解释原因。

        ## 再做一次对照

        固定窗位，只缩小窗宽。找出先变成纯黑和纯白的区域，再与原图逐一比较。

        **回想一下**　为什么局部的反差更强了，整幅图里能分辨的层次却可能变少？
        """ + (1...20).map { "\n\n第 \($0) 组观察记录　比较亮部与暗部的变化。" }.joined()
      let raw = Data(text.utf8)
      try raw.write(to: file)
      try await fit(1536, 1024)
      try await js("paperEvent('reload')")
      try await open(file.lastPathComponent)
      guard let menu = NSApp.mainMenu?.item(withTitle: "编辑")?.submenu
      else { throw ReaderError.message("FAIL: edit menu") }
      func check(_ result: Bool, _ label: String) throws {
        guard result else { throw ReaderError.message("FAIL: " + label) }
        output("PASS " + label)
      }
      func command(_ title: String, _ key: String, shift: Bool = false) async throws {
        for _ in 0..<25 {
          menu.update()
          if let item = menu.item(withTitle: title), item.isEnabled, item.keyEquivalent == key,
            item.keyEquivalentModifierMask == (shift ? [.command, .shift] : [.command])
          {
            menu.performActionForItem(at: menu.index(of: item))
            output("PASS AppKit command " + title)
            return
          }
          try await Task.sleep(nanoseconds: 50_000_000)
        }
        throw ReaderError.message("FAIL: unavailable keyboard command " + title)
      }
      try await expect(
        "q('.ink-empty') && !q('[data-ink]')", "new note has no inherited annotations", 40)
      try await js(
        #"""
        window.across=(from,to)=>{
          const walker=document.createTreeWalker(q('article'),NodeFilter.SHOW_TEXT)
          const range=new Range()
          let n,began=false
          while(n=walker.nextNode()){
            if(!began && n.data.includes(from)){range.setStart(n,n.data.indexOf(from));began=true}
            if(!began || !n.data.includes(to))continue
            range.setEnd(n,n.data.indexOf(to)+to.length)
            const sel=getSelection();sel.removeAllRanges();sel.addRange(range)
            n.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}))
            return
          }
          throw Error(from+'…'+to)
        }
        window.inkTree=q('article table')
        window.inkText=q('article p').firstChild
        window.inkLayout=()=>{
          let rects=all('article :is(p,td,th,li,strong,h2)').flatMap(el=>{
            const r=new Range();r.selectNodeContents(el)
            return [...r.getClientRects()].map(b=>[b.left,b.top,b.width,b.height])
          })
          return JSON.stringify([q('.scroller').scrollTop,q('.scroller').scrollHeight,rects])
        }
        window.initialInk=inkLayout()
        across('一张灰阶图','暗部的细节')
        """#)
      try await expect("q('.ink-set-highlight:enabled')", "multi-paragraph tools available", 30)
      try await command("高亮", "1")
      try await expect(
        "all('[data-ink]').length===1 && inkRanges().length>=4 && tinted('窗宽') && inkRanges().at(-1).toString().includes('暗部的细节')",
        "one highlight spans paragraphs and inline emphasis", 42)
      try await js("across('高灰度','暗部细节')")
      try await command("下划线", "2")
      try await expect(
        "all('[data-ink]').length===2 && inkPath('underline')?.getAttribute('d')?.split('M').length===6",
        "one underline across five cells without covering gutters", 45)
      try await js("across('相关笔记','示例数据')")
      try await command("波浪线", "3")
      try await expect(
        "inkPath('wave')?.getTotalLength()>80 && q('article p a')", "wave across a link and code",
        40)
      try await js("across('先对照原图','比较两次结果')")
      try await command("批注…", "4")
      try await expect(
        "document.activeElement===q('.ink-writer textarea')", "focus new comment", 40)
      try await js("fill('两次比较时，什么条件应该保持一致？')")
      try await Task.sleep(nanoseconds: 130_000_000)
      menu.update()
      try check(
        menu.items.first?.action == NSSelectorFromString("undo:") && menu.items.first?.target == nil
          && menu.item(withTitle: "高亮")?.isEnabled == false,
        "text undo and marked text have priority in AppKit")
      try await js(
        "q('.ink-writer textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,bubbles:true}));void 0"
      )
      try await expect(
        "q('.ink-summary')?.textContent.includes('保持一致') && all('[data-ink]').length===4 && all('.ink-item').length===4",
        "command-return saves one cross-block comment", 40)
      try check(try Data(contentsOf: file) == raw, "mixed selections leave the file byte-identical")
      try await expect(
        "initialInk===inkLayout() && inkTree===q('article table') && inkText===q('article p').firstChild",
        "every glyph and block remains in place", 12)
      try await command("撤销标注", "z")
      try await expect(
        "!q('.ink-summary') && all('[data-ink]').length===3", "undo whole multi-block comment", 42)
      try await command("重做标注", "z", shift: true)
      try await expect(
        "q('.ink-summary') && all('[data-ink]').length===4", "redo multi-block comment", 42)
      try await click(".ink-filter button:last-child")
      try await expect("all('.ink-item').length===1 && !!q('.ink-summary')", "comments only", 15)
      try await click(".ink-filter button:first-child")
      try await expect(
        "all('.ink-item').length===4 && all('.ink-excerpt')[2].textContent.includes('参考点')",
        "annotations are sorted by text position", 20)
      try await js("pick('复习时尝试解释原因')")
      try await command("高亮", "1")
      try await expect(
        "all('[data-ink]').length===5 && tinted('复习时尝试解释原因') && !q('article span[id^=zy-]')",
        "ordinary single-line selection uses the same local range", 50)
      let marked = try String(contentsOf: file, encoding: .utf8)
      try check(
        Data(marked.utf8) == raw,
        "ordinary single-line marks leave even writable Markdown untouched")
      try await command("撤销标注", "z")
      try await expect(
        "all('[data-ink]').length===4 && !tinted('复习时尝试解释原因')",
        "undo removes the mark", 45)
      try check(
        try Data(contentsOf: file) == Data(marked.utf8),
        "undo cannot overwrite a concurrent document")
      try await expect(
        "initialInk===inkLayout() && inkTree===q('article table') && inkText===q('article p').firstChild",
        "local marks and undo leave text and layout intact", 12)
      try await js("q('.ink-banner button:last-child')?.click()")
      try await capture("ink-mixed")
      let edited = marked.replacingOccurrences(of: "先对照原图", with: "改为参考新图")
      try Data(edited.utf8).write(to: file, options: .atomic)
      try await expect(
        "q('.ink-discard') && q('.ink-group') && !inkPath('comment') && all('[data-ink]').length===3",
        "updated text stays unpainted and can be discarded", 90)
      try await capture("ink-discard")
      try await click(".ink-discard")
      try await expect(
        "!q('.ink-group') && !q('.ink-summary') && all('.ink-item').length===3",
        "discard in one step", 24)
      try await command("撤销标注", "z")
      try await expect(
        "q('.ink-summary')?.textContent.includes('保持一致') && q('.ink-discard')",
        "recover discarded comment", 33)
      try await command("重做标注", "z", shift: true)
      try await expect("!q('.ink-group') && !q('.ink-summary')", "redo discard", 33)
      try check(
        try Data(contentsOf: file) == Data(edited.utf8),
        "discard and history leave newer Markdown untouched")
      try await js("paperEvent('reload')")
      try await expect(
        "tinted('窗宽') && all('[data-ink]').length===3 && !problems.length",
        "cross-range highlights survive independent edits and refresh", 70)
      let wraps = root.appendingPathComponent("两次采样.md")
      let remaining = "# 第二次采样\n\n采样时间为 1000\nms，结束。"
      let copies = "# 第一次采样\n\n录入的延时为 1000 ms，无法对齐。\n\n" + remaining
      try Data(copies.utf8).write(to: wraps)
      try await js("paperEvent('reload')")
      try await open(wraps.lastPathComponent)
      try await js("pick('1000 ms')")
      try await command("高亮", "1")
      try await expect(
        "tinted('1000 ms') && all('[data-ink]').length===1",
        "the selected one of two equivalent occurrences is highlighted", 45)
      try Data(remaining.utf8).write(to: wraps, options: .atomic)
      try await expect(
        "!q('[data-ink]') && q('.ink-discard') && !q('article').textContent.includes('第一次采样')",
        "deleting a mark's original cannot highlight the second, wrapped occurrence", 85)
      try check(
        try Data(contentsOf: wraps) == Data(remaining.utf8),
        "wrapped duplicate stays byte-identical")
      let otherText = "# 兼容性\n\n读取中文、单位与符号。\n\n第二行文字。"
      let samples = [
        ("只读.md", Data(otherText.utf8), 0o444),
        ("旧编码.md", otherText.data(using: .utf16)!, 0o644),
      ]
      for (name, bytes, permissions) in samples {
        let other = root.appendingPathComponent(name)
        try bytes.write(to: other)
        try fm.setAttributes([.posixPermissions: permissions], ofItemAtPath: other.path)
      }
      try await js("paperEvent('reload')")
      for (name, bytes, _) in samples {
        try await open(name)
        try await js("pick('读取中文')")
        try await command("高亮", "1")
        try await expect(
          "tinted('读取中文') && inkPath('highlight') && !q('article span[id^=zy-]') && !q('.ink-error')",
          "local annotation in " + name, 45)
        try await command("撤销标注", "z")
        try await expect(
          "!q('[data-ink]') && !q('.ink-history button:last-child')?.disabled",
          "undo local-only range in " + name, 35)
        try await command("重做标注", "z", shift: true)
        try await expect("tinted('读取中文')", "redo local-only range in " + name, 35)
        try check(
          try Data(contentsOf: root.appendingPathComponent(name)) == bytes,
          "preserve bytes in " + name)
      }
      try await open(file.lastPathComponent)
      try await expect(
        "all('[data-ink]').length===3 && tinted('窗宽') && !q('.ink-summary')",
        "cross-range persistence after reopening", 40)
    }
  }
#endif
