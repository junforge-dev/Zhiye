#if PREVIEW_TEST
  import AppKit
  import WebKit

  extension PaperApp {
    // The caller verifies root is a brand new copy under the QA directory.
    @MainActor func checkFormats(
      root: URL, js: (String) async throws -> Void,
      expect: (String, String, Int) async throws -> Void, click: (String) async throws -> Void,
      fit: (CGFloat, CGFloat) async throws -> Void
    ) async throws {
      let note = root.appendingPathComponent("波形与延迟.md")
      let asset = root.appendingPathComponent(".assets/演示")
      let page = asset.appendingPathComponent("experiment 1.html")
      try fm.createDirectory(at: asset, withIntermediateDirectories: true)
      try await expect("!window.paperDiagramWorker", "no diagram engine on launch", 0)
      let image =
        #"<svg xmlns="http://www.w3.org/2000/svg" width="120" height="24"><rect width="40" height="24" rx="4" fill="blue"/></svg>"#
      try image.write(to: asset.appendingPathComponent("样本.svg"), atomically: true, encoding: .utf8)
      let html = """
        <!doctype html><html lang="zh-CN"><head><title>离线实验</title>
        <style>:root{--text:#2e541a}body{margin:0;padding:16px;color:var(--text)}</style></head>
        <body><output></output><script>
        document.querySelector('output').textContent='载入成功'
        </script></body></html>
        """
      try html.write(to: page, atomically: true, encoding: .utf8)
      let content = """
        ---
        typora-root-url: '.assets/演示'
        ---
        # 图表和交互

        :smile: **说明**，化学式 H~2~O，==划重点==，公式 $y=x^2$。

        ![示意](/样本.svg)

        ```mermaid
        flowchart LR
        A["数据采集"] --> B["信号去噪"] --> C["图像重建"] --> D["细节增强"] --> E["配准"] --> F["图像融合"] --> G["读图观察"] --> H["结果归档"]
        ```

        <iframe src="./.assets/演示/experiment%201.html" width="100%" height="520" frameborder="0" style="border-radius:10px"></iframe>

        > [独立窗口打开：离线实验](./.assets/演示/experiment%201.html)

        正文里还可以[放大阅读](./.assets/演示/experiment%201.html)。

        > [另一篇附件](./.assets/演示/other.html)

        ## 混排

        \(String(repeating: "用于隔开两个视口的正文。\n\n", count: 48))

        ```flow
        st=>start: 开始
        op=>operation: 记录
        cond=>condition: 做到了吗
        e=>end: 完成
        st->op->cond
        cond(yes)->e
        cond(no)->op
        ```

        ```sequence
        读者->纸页: 查看图表
        Note right of 纸页: 本地绘制
        纸页-->读者: 完成
        ```

        ```mermaid
        不是图表
        ```

        ```mermaid
        pie title 分类
        "图片" : 3
        "笔记" : 2
        ```

        <iframe src="https://example.invalid/demo.html"></iframe>

        <iframe srcdoc="<script>throw new Error()</script>"></iframe>

        ```html
        <iframe src="./.assets/演示/experiment%201.html"></iframe>
        ```

        ```mermaid
        flowchart LR
          A[整理原始记录] -->|检查文本编码| B[分类阅读笔记]
          B -->|标出重要信息| C[合并相关内容]
          C -->|寻找共同主题| D[整理阅读提纲]
          D -->|建立主题联系| E[准备回忆问题]
          E -->|安排复习计划| F[回顾学习进度]
          F -->|汇总本期进度| G[归档学习笔记]
        ```

        末尾段落。

        > ```mermaid
        > graph LR
        > nested --> hidden
        > ```

        ```mermaid
        graph LR
        unfinished --> hidden
        """
      try content.write(to: note, atomically: true, encoding: .utf8)
      try await js(
        """
        window.q=(s)=>document.querySelector(s)
        window.all=(s)=>Array.from(document.querySelectorAll(s))
        window.charts=()=>all('.diagram')
        window.seek=(i)=>charts()[i].scrollIntoView({block:'center'})
        window.ready=(i)=>charts()[i]?.querySelector('img')?.naturalWidth>0
        all('.tree-row').find(x=>x.textContent==='波形与延迟.md').click()
        """)
      try await expect("charts().length===6 && ready(0)", "Mermaid rendered in WKWebView", 72)
      try await expect(
        "q('img[data-local]')?.naturalWidth===120", "typora-root-url Unicode SVG", 30)
      try await expect(
        "q('article').textContent.includes('😄') && q('.katex') && q('mark') && q('sub')",
        "emoji, math, mark and subscript coexist", 5)
      try await expect(
        "all('.demo-slot').length===1 && !q('article iframe')",
        "only a local frame is offered", 0)
      try await expect("!ready(4)", "distant charts wait", 0)
      try await expect(
        "all('article a[href*=experiment]').length===1 && q('article a[href*=experiment]').textContent==='放大阅读' && q('article a[href*=other]') && !q('article').innerText.includes('独立窗口打开')",
        "hide the single fallback, keep prose and other links", 5)
      try await expect(
        "q('.demo-name').textContent==='离线实验' && !qa.frames().length",
        "a caption labels an untitled local frame before execution", 5)
      try await expect(
        "q('.diagram-view').scrollWidth<=q('.diagram-view').clientWidth+1 && q('.diagram-fit').getAttribute('aria-pressed')==='true' && q('.diagram img').naturalWidth>q('.diagram img').width && !q('.diagram pre,.diagram code,.diagram .copy,.diagram [title*=源码]')",
        "fit wide diagrams without exposing source", 10)
      try await capture("formats-light")
      try await js("window.fittedImage=q('.diagram img');window.fittedWidth=fittedImage.width")
      try await fit(520, 735)
      try await expect(
        "q('.diagram img')===fittedImage && fittedImage.width<fittedWidth && q('.diagram-view').scrollWidth<=q('.diagram-view').clientWidth+1",
        "resizing fits the same rendered SVG", 15)
      try await capture("formats-compact-fit")
      try await fit(1370, 960)
      try await click(".diagram-fit")
      try await expect(
        "q('.diagram-view').scrollWidth>q('.diagram-view').clientWidth && !q('.diagram-step:last-child').hidden",
        "natural size enables horizontal reading", 10)
      try await click(".diagram-step:last-child")
      try await expect("q('.diagram-view').scrollLeft>0", "scroll without a touchpad", 15)
      try await click(".diagram-fit")
      try await expect(
        "q('.diagram-view').scrollLeft===0 && q('.diagram-step:last-child').hidden",
        "fit again resets horizontal position", 10)
      try await click("[title=切换流程图方向]")
      try await expect("q('.diagram img').height > q('.diagram img').width", "vertical layout", 25)
      try await click("[title=放大图表]")
      try await expect("q('.photo:modal img')?.naturalWidth>0", "diagram viewer", 10)
      try await click(".photo [title=关闭图片]")
      try await click("[title=切换流程图方向]")
      try await js("window.lightSource=q('.diagram img').src")
      try await click(".aa")
      try await click(".swatches .dark")
      try await click(".aa")
      try await expect(
        "ready(0) && q('.diagram img').src!==lightSource", "redraw in dark theme", 25)
      try await js("q('.demo-slot').scrollIntoView({block:'center'})")
      try await click("article a[href*=experiment]")
      try await expect(
        "q('.demo-window:modal') && !qa.frames().length", "link expands without execution", 5)
      try await click("[title=还原演示]")
      try await expect(
        "q('.demo-cap .demo-play') && all('.demo-cap button').length===1 && !q('.demo-source,.demo-slot pre,[title=查看源码]') && !qa.frames().length",
        "local attachment displays no source button or raw HTML", 15)
      try await capture("attachment-dark")
      try await click(".demo-play")
      try await expect(
        "qa.data().label==='载入成功' && qa.data().domBlocked && qa.data().nativeBlocked && !q('.demo-error')",
        "a linked HTML attachment executes in isolation", 45)
      try await js("window.old=qa.data().key")
      try await click(".refresh-library")
      try await expect("qa.data().key===old", "manual refresh preserves unchanged frame", 25)
      try await click("article a[href*=experiment]")
      try await expect(
        "q('.demo-window:modal') && qa.data().key===old", "link expands existing frame", 10)
      try await click("[title=还原演示]")
      try await capture("formats-dark")
      try html.replacingOccurrences(of: "载入成功", with: "再次载入").write(
        to: page, atomically: true, encoding: .utf8)
      try await expect(
        "!qa.frames().length && q('.demo-consent').textContent.includes('附件已更新')",
        "file watcher withdraws script approval", 60)
      try await click(".demo-play")
      try await expect("qa.data().label==='再次载入'", "updated attachment on demand", 40)
      try fm.removeItem(at: page)
      try await expect(
        "!qa.frames().length && q('.demo-consent').textContent.includes('无法读取')",
        "missing attachment state", 50)
      try html.write(to: page, atomically: true, encoding: .utf8)
      try await click(".refresh-library")
      try await expect(
        "!q('.demo-consent').textContent.includes('无法读取') && !qa.frames().length",
        "restored without running", 40)

      for index in [1, 2, 3, 4] {
        try await js("seek(\(index))")
        let expected =
          index == 3 ? "charts()[3].classList.contains('diagram-error')" : "ready(\(index))"
        try await expect(expected, "render or fall back at chart \(index)", 40)
      }
      try await expect(
        "!charts()[3].querySelector('pre,code,.copy') && !charts()[3].textContent.includes('不是图表') && charts()[3].textContent.includes('无法解析') && q('article').innerText.includes('末尾段落')",
        "one invalid chart shows only a short error, following text remains readable", 5)
      try await expect(
        "all('.diagram-notice').length===2 && !q('article').innerText.includes('nested --> hidden') && !q('article').innerText.includes('unfinished --> hidden')",
        "unsupported and unfinished Mermaid fences never leak their definition", 5)
      try await js("seek(5)")
      try await expect(
        "ready(5) && charts()[5].dataset.vertical && charts()[5].querySelector('img').width === charts()[5].querySelector('img').naturalWidth",
        "a very wide flow starts upright with readable labels", 40)
      try await js("seek(5)")
      try await capture("formats-fit-vertical")
      try await js("charts()[5].querySelector('[title=切换流程图方向]').click()")
      try await expect(
        "!charts()[5].dataset.vertical && charts()[5].querySelector('img').naturalWidth>1350",
        "reader can restore the original direction", 30)
      try await fit(500, 800)
      try await expect(
        "!charts()[5].dataset.vertical && charts()[5].querySelector('img').width<500",
        "resizing respects the chosen direction", 15)
      try await js("seek(0)")
      try await expect(
        "q('.scroller').scrollWidth===q('.scroller').clientWidth", "no page overflow", 15)
      try await capture("formats-narrow")
      try await fit(1370, 960)
      try await js("all('.tree-row').find(x=>x.textContent==='图表与本地演示.md').click()")
      try await expect(
        "q('article[data-ready] h1')?.innerText==='灰阶映射' && ready(0) && charts().length===1",
        "bundled chart and local attachment sample", 50)
      try await expect(
        "!q('article a[href*=gray-window]') && q('.demo-cap .demo-play') && !q('article iframe')",
        "plain duplicate fallback is removed from the example", 5)
      try await expect(
        "q('.diagram img').naturalWidth>q('.diagram-view').clientWidth*1.08 || q('.diagram-step:last-child').hidden",
        "a near-fit diagram does not add a scroll button", 16)
      try await click(".demo-play")
      try await expect(
        "qa.data().label==='160' && !qa.data().overflow && !q('.demo-error') && !q('.katex-error')",
        "the example has a working HTML file and valid math", 50)
      try await js("q('.demo-slot').scrollIntoView({block:'center'})")
      try await capture("formats-sample")

      let formulaSample = #"""
        # 采样间距与体素

        用 `voxelCenterRangeOnAxis` 计算跨度 `lengthMm`，再沿目标轴放置采样点。

        ## 沿目标轴采样

        创建 `createGridAxis` 时，**先区分三个方向**。直接对 `‖C‖/‖R‖/‖K‖` 求平均，会把 `0.5×0.5×5 mm` 的间距简化成 `2 mm`。

        沿目标轴前进 `1 mm`，用 `M⁻¹` 算出索引位移的模长 `‖M⁻¹ · e_axis‖`。

        目标间距为 `targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖`，单位是 `mm/格`。

        比较绝对误差 `|x − y|` 和阈值 `0.1 mm`，再计算 `intervals = min(2047, ceil(lengthMm / targetSpacingMm))`。

        \[
        \left| \Delta s \right| = \left| \frac{L}{N} - \frac{1}{\lVert M^{-1} \cdot e_{\mathrm{axis}}\rVert} \right|
        \]

        ```ts
        // 计算目标轴上的采样间隔
        const distance = Math.abs(x - y)
        const intervals = Math.min(2047, Math.ceil(lengthMm / targetSpacingMm))
        ```

        对照 `a || b`、`foo_bar`、``|x|`` 和 \( |x-y| \)，还有 $x^2+y^2$。

        保留 \[说明\]、`|x`、`a | b` 和 `cat file | grep abc`。
        """#
      try formulaSample.write(to: note, atomically: true, encoding: .utf8)
      try await js("all('.tree-row').find(x=>x.textContent==='波形与延迟.md').click()")
      try await expect("q('article[data-ready] h1')?.innerText==='采样间距与体素'", "math sample loaded", 40)
      try await expect(
        "all('article .inline-formula').length===11 && all('article .katex').length===14 && !q('.katex-error') && q('.katex-display .katex-html')",
        "norms, units, inverse and inline and display TeX", 12)
      try await expect(
        #"['a || b','|x|','foo_bar','|x','a | b','cat file | grep abc','createGridAxis'].every(t=>all('article code').some(c=>c.textContent===t)) && q('article').innerText.includes('[说明]') && q('article pre .hljs-keyword')"#,
        "ordinary code, double backticks, escaped text and fenced syntax highlighting", 8)
      try await expect("document.fonts.status==='loaded' && q('article .inline-formula .mfrac,article .inline-formula .katex-mfrac')", "loaded math fonts and fraction", 20)
      try await capture("math-dark")
      try await js(
        """
        window.copyMath = function(whole) {
          const el = all('.inline-formula').find(n=>n.getAttribute('aria-label').startsWith('targetSpacingMm'))
          const range = document.createRange()
          range.selectNodeContents(whole ? el.parentElement : el)
          const sel = getSelection()
          sel.removeAllRanges(); sel.addRange(range)
          const data = new DataTransfer()
          const e = new Event('copy',{bubbles:true,cancelable:true})
          Object.defineProperty(e, 'clipboardData', {value:data})
          el.dispatchEvent(e)
          const value = data.getData('text/plain')
          sel.removeAllRanges()
          return e.defaultPrevented && value
        }
        """)
      try await expect(
        "copyMath(false)==='targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖' && copyMath(true)==='目标间距为 targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖，单位是 mm/格。'",
        "copy original spelling in fractions and prose", 0)
      try await js("paperEvent('find')")
      try await expect("q('#find')", "open find for original subscript", 8)
      try await js(
        """
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(q('#find'),'e_axis')
        q('#find').dispatchEvent(new Event('input',{bubbles:true}))
        """)
      try await expect("q('.find small').textContent.replaceAll(' ','')==='1/2'", "find indexes each original expression once", 15)
      try await click(".find [aria-label=关闭查找]")
      try await click(".aa")
      try await click(".swatches .light")
      try await click(".aa")
      try await js("getSelection().removeAllRanges(); q('.scroller').scrollTop = 0")
      try await capture("math-light")
      try await fit(450, 780)
      try await expect(
        "q('.scroller').scrollWidth<=q('.scroller').clientWidth+1 && q('article pre').scrollWidth>q('article pre').clientWidth",
        "long code scrolls within its block at narrow widths", 16)
      try await capture("math-narrow")
      guard try String(contentsOf: note, encoding: .utf8) == formulaSample else {
        throw ReaderError.message("Formula rendering changed the test file")
      }
      output("PASS markdown preserved byte for byte")
      try await expect("!problems.length", "no JS errors", 0)
    }
  }
#endif
