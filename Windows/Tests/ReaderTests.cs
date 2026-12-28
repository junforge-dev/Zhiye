using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using static Zhiye.LibraryTests;

namespace Zhiye;

// Runs alongside an unpacked copy of the shipping executable. Only synthetic
// test notes and bundled examples are used, with a fresh WebView2 profile.
internal static partial class ReaderTests
{
    private static ReaderWindow window = null!;
    private static string output = "";
    private static CoreWebView2 Web => window.View.CoreWebView2;
    private static Task<string> JS(string code) => Web.ExecuteScriptAsync(code);

    private static async Task Until(string expression, string name)
    {
        var watch = Stopwatch.StartNew();
        while (watch.Elapsed.TotalSeconds < 14)
        {
            if (await JS("Boolean(" + expression + ")") == "true")
            { Check(true, name); return; }
            await Task.Delay(100);
        }
        throw new Exception("Timed out: " + name + " " + await JS("document.body?.innerText.slice(0,450)"));
    }

    private static async Task Shot(string name)
    {
        await Task.Delay(350);
        var fileName = Path.Combine(output, name + ".png");
        if (await JS("devicePixelRatio") == "2")
        {
            var png = JObject.Parse(await Web.CallDevToolsProtocolMethodAsync("Page.captureScreenshot", "{}"));
            File.WriteAllBytes(fileName, Convert.FromBase64String(png.Value<string>("data")!));
            return;
        }
        using var file = File.Create(fileName);
        await Web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, file);
    }

    private static async Task<bool> Find(string text)
    {
        var result = await window.HandleRequest(new JObject { ["action"] = "find", ["text"] = text });
        await window.HandleRequest(new JObject { ["action"] = "find", ["text"] = "" });
        return (bool)result;
    }

    private static async Task Key(string key, string code, int modifiers = 0)
    {
        // Chromium's native <dialog> cancel action also needs VK_ESCAPE.
        int windowsVirtualKeyCode = key switch { "Escape" => 27, "F11" => 122, "Enter" => 13, _ => 0 };
        foreach (var type in new[] { "keyDown", "keyUp" })
            await Web.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",
                JsonConvert.SerializeObject(new { type, key, code, modifiers, windowsVirtualKeyCode }));
    }

    private const string Full = "document.querySelector('.full-screen')?.getAttribute('aria-pressed')==='true'";
    private const string Windowed = "document.querySelector('.full-screen')?.getAttribute('aria-pressed')==='false'";

    [DllImport("user32.dll")]
    private static extern IntPtr GetFocus();
    [DllImport("user32.dll")]
    private static extern bool IsChild(IntPtr parent, IntPtr child);

    // Exercise the WebView accelerator callback with a focused sandboxed HTML
    // document. Raw DevTools events alone only exercise the outer DOM handler.
    private static async Task FocusedKey(Keys key)
    {
        var target = GetFocus();
        Check(target != IntPtr.Zero && (target == window.View.Handle || IsChild(window.View.Handle, target)),
            $"WebView has focus for {key}");
        int flags = key == Keys.F11 ? 0x00570001 : 0x00010001;
        Check(PostMessage(target, 0x100, (IntPtr)(int)key, (IntPtr)flags) &&
              PostMessage(target, 0x101, (IntPtr)(int)key, (IntPtr)(flags | unchecked((int)0xc0000000))),
              $"send {key} only to focused WebView");
        await Task.Delay(260);
    }

    private static async Task FullScreenReading()
    {
        var frame = window.Bounds;
        var screen = Screen.FromControl(window).Bounds;
        await JS("window.sameArticle = document.querySelector('article'); document.querySelector('.full-screen').click()");
        await Until(Full, "full-screen icon enters");
        Check(window.FormBorderStyle == FormBorderStyle.None && window.Bounds == screen && !window.TopMost,
            "borderless on current monitor");
        await JS("document.querySelector('.aa').click()");
        await Until("document.querySelector('.style-panel')", "open typography in full screen");
        await Key("Escape", "Escape");
        await Until(Full + " && document.querySelector('.aa').getAttribute('aria-expanded')==='false'",
            "Esc dismisses typography before full screen");
        await Key("f", "KeyF", 2);
        await Until("document.activeElement?.id==='find'", "find in full screen");
        await Key("Escape", "Escape");
        await Until(Full + " && !document.querySelector('#find')", "Esc dismisses find first");
        await JS("document.querySelector('article img').click()");
        await Until("document.querySelector('dialog[open]')", "preview a picture in full screen");
        await Until("document.querySelector('dialog.photo img')?.naturalWidth && document.querySelector('.photo-count')?.textContent==='1 / 5'", "gallery includes five figures");
        await Key("ArrowRight", "ArrowRight");
        await Until("document.querySelector('.photo-count')?.textContent==='2 / 5'", "next figure by keyboard");
        await Key("=", "Equal");
        await Until("document.querySelector('.photo-scroller')?.dataset.zoomed==='true'", "keyboard zoom");
        await Key("0", "Digit0");
        await Until("document.querySelector('.photo-scroller')?.dataset.zoomed==='false'", "fit to window");
        await Key("Escape", "Escape");
        await Until(Full + " && !document.querySelector('dialog[open]')", "Esc dismisses picture first");
        await Key("Escape", "Escape");
        await Until(Windowed, "Esc exits from reading");
        Check(window.Bounds == frame && window.FormBorderStyle == FormBorderStyle.Sizable, "reader frame restored");
        await Key("F11", "F11");
        await Until(Full, "reader F11 enters");
        await JS("document.querySelector('.full-screen').click()");
        await Until(Windowed + " && window.sameArticle===document.querySelector('article')", "icon exits without reloading the article");
    }

    private static async Task ClickRow(string path, string button)
    {
        var bounds = JObject.Parse(await JS("""
            (name => {
              const row = [...document.querySelectorAll('.tree-row')].find(node => node.title === name);
              const rect = row.getBoundingClientRect();
              return {x:rect.left + rect.width / 2, y:rect.top + rect.height / 2};
            })(
            """ + JsonConvert.SerializeObject(path) + ")"));
        var x = bounds.Value<double>("x");
        var y = bounds.Value<double>("y");
        foreach (var type in new[] { "mousePressed", "mouseReleased" })
            await Web.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",
                JsonConvert.SerializeObject(new { type, x, y, button, clickCount = 1 }));
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetLastActivePopup(IntPtr window);
    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr target, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    private static void CheckPicker(ReaderWindow owner)
    {
        bool opened = false;
        using var timer = new Timer { Interval = 200 };
        timer.Tick += (_, _) =>
        {
            var popup = GetLastActivePopup(owner.Handle);
            if (popup == IntPtr.Zero || popup == owner.Handle) return;
            GetWindowThreadProcessId(popup, out uint pid);
            if (pid != Process.GetCurrentProcess().Id) return;
            opened = PostMessage(popup, 0x0010, IntPtr.Zero, IntPtr.Zero); // WM_CLOSE
        };
        owner.Activate();
        timer.Start();
        using var timeout = new System.Threading.Timer(_ =>
        {
            Console.WriteLine("FAIL native picker timed out");
            Environment.Exit(3);
        }, null, 25000, System.Threading.Timeout.Infinite);
        var selected = Desktop.Choose(owner);
        timer.Stop();
        Check(opened && selected == null, "open and cancel the native directory picker");
    }

    private static async Task RunUI(string temp)
    {
        var root = Directory.CreateDirectory(Path.Combine(temp, "测试笔记")).FullName;
        var profile = Directory.CreateDirectory(Path.Combine(temp, "reader")).FullName;
        var main = Path.Combine(root, "开始.md");
        var local = Directory.CreateDirectory(Path.Combine(root, "文档.assets")).FullName;
        var image = Path.Combine(local, "封面 图.svg");
        const string svg = "<svg xmlns='http://www.w3.org/2000/svg' width='62' height='50'><rect width='62' height='50' fill='#565fc2'/></svg>";
        File.WriteAllText(image, svg);
        var attachments = Directory.CreateDirectory(Path.Combine(root, ".assets", "插图")).FullName;
        var diagram = Path.Combine(attachments, "示意图.png");
        void SaveDiagram(int width)
        {
            using var bitmap = new Bitmap(width, 30);
            bitmap.Save(diagram, System.Drawing.Imaging.ImageFormat.Png);
        }
        SaveDiagram(90);
        File.WriteAllText(Path.Combine(attachments, "插图 #2 (3).svg"), svg);
        File.WriteAllText(Path.Combine(attachments, "网页.svg"), svg);
        File.WriteAllText(Path.Combine(attachments, "不可见.md"), "hidden");
        File.WriteAllText(Path.Combine(local, "隐藏.md"), "hidden");
        const string note = "# 开始\n\n**强调** [文章](网页.html)\n\n![本地图](文档.assets/封面%20图.svg)\n\n## 章节\n\n正文";
        File.WriteAllText(main, note + "\n\n![绝对路径](<" + new Uri(image).AbsoluteUri + ">)\n\n![Windows 路径](<" + image + ">)" +
            "\n\n![隐藏附件](.assets/插图/示意图.png)\n\n![图例](.assets/插图/插图 #2 (3).svg \"标题\")");
        string html = Path.Combine(root, "网页.html");
        string css = Path.Combine(local, "本地.css");
        File.WriteAllText(css, "body { background-color: rgb(248, 250, 255); }");
        File.WriteAllText(html, """
            <!doctype html><meta charset="utf-8"><link href="文档.assets/本地.css" rel="stylesheet">
            <h1>OfflineDocument</h1><p id="mode">StaticPreview</p>
            <img src="文档.assets/封面%20图.svg"><img src=".assets/插图/网页.svg"><a href="开始.md">返回</a>
            <script>document.querySelector('#mode').textContent='TrustedInteraction'</script>
            """);

        new Preferences { Folder = root, Last = "开始.md" }.Save(profile);
        var reader = new ReaderWindow(profile);
        window = reader;
        window.Show();
        await window.StartAsync();
        var responses = new List<string>();
        Web.WebResourceResponseReceived += (_, e) =>
        {
            string url = Uri.UnescapeDataString(e.Request.Uri);
            if (e.Response.StatusCode == 200) responses.Add(url);
            else Console.WriteLine("resource " + e.Response.StatusCode + " " + url);
        };
        await Until("document.querySelector('article h1')?.innerText==='开始'", "real WebView2, Markdown and last note");
        await Until("document.querySelectorAll('.tree-row').length===2", "filtered file tree");
        await Until("document.querySelector('article strong') && document.querySelectorAll('article img').length===5", "emphasis and five local images");
        await Until("document.images[0].naturalWidth===62", "relative image path");
        await Until("document.images[1].naturalWidth===62", "file URL");
        await Until("document.images[2].naturalWidth===62", "Windows drive path with underscores and spaces");
        await Until("document.images[3].naturalWidth===90 && document.images[4].naturalWidth===62 && document.images[4].title==='标题'",
            "PNG and Typora path containing spaces, hash and parentheses in .assets");
        await JS("window.originalImage=document.images[0].src");
        SaveDiagram(120);
        await Until("document.images[3].naturalWidth===120", "hidden attachment refreshes on external edit");
        Check(await JS("document.images[0].src===originalImage") == "true", "unrelated image stays loaded");
        File.Delete(diagram);
        await Until("document.querySelector('[data-image-error]')?.textContent.includes('隐藏附件')", "missing local image placeholder");
        SaveDiagram(100);
        await Until("!document.querySelector('[data-image-error]') && document.images[3].naturalWidth===100",
            "restored file replaces placeholder without reloading the note");
        await Until("document.querySelector('#files kbd')?.innerText==='Ctrl+K' && document.querySelector('.pin-title')", "Windows controls");
        await FullScreenReading();
        await Key("F5", "F5");
        await Until("document.body.innerText.includes('已刷新')", "F5 refresh");
        await Key("k", "KeyK", 2);
        await Until("document.activeElement?.id==='query'", "Ctrl+K focuses the file search");
        await Key("b", "KeyB", 2);
        await Until("document.querySelector('#files')?.classList.contains('hide')", "Ctrl+B hides sidebar");
        await Key("b", "KeyB", 2);
        await Until("!document.querySelector('#files')?.classList.contains('hide')", "Ctrl+B restores sidebar");
        await JS("window.oldWidth=document.querySelector('#files').offsetWidth;document.querySelector('.sidebar-grip').focus()");
        await Key("ArrowRight", "ArrowRight");
        await Until("document.querySelector('#files').offsetWidth>=window.oldWidth+9", "keyboard sidebar resize");
        await Key("Enter", "Enter");
        await Until("document.querySelector('#files').offsetWidth===window.oldWidth", "restore automatic width");
        await JS("document.querySelector('.pin-title').click()");
        await Until("document.querySelector('main').dataset.fixed==='false'", "toggle title pin");
        await JS("document.querySelector('.pin-title').click()");
        await JS("window.leftBefore=document.querySelector('article').getBoundingClientRect().left;document.querySelector('.aa').click()");
        await Until("document.querySelector('.style-panel')?.innerText.includes('雅黑')", "Windows typography choices");
        await JS("document.querySelector('.swatches .dark').click()");
        await Until("document.querySelector('.app.dark')", "dark theme");
        await Task.Delay(200);
        Check(window.BackColor == Color.FromArgb(28, 29, 33), "system window follows dark theme");
        await JS("document.querySelector('.swatches .light').click()");
        await JS("document.querySelector('.outline-btn').click()");
        await Until("document.querySelector('.outline-list') && document.querySelector('article').getBoundingClientRect().left===window.leftBefore", "outline and style keep horizontal position");
        await JS("document.querySelector('.outline-btn').click()");
        File.WriteAllText(main + ".tmp", note.Replace("正文", "原子替换"));
        File.Replace(main + ".tmp", main, null);
        await Until("document.querySelector('article')?.innerText.includes('原子替换')", "external atomic save");
        for (int i = 1; i <= 5; ++i) File.WriteAllText(main, note + "版本" + i);
        await Until("document.querySelector('article')?.innerText.includes('版本5')", "coalesced burst of writes");
        await Until("document.querySelector('.revision-label')", "show updates without changing the file");
        await JS("document.querySelector('.revision button:last-child').click()");
        await Until("!document.querySelector('.revision')", "acknowledge the current revision");
        var revised = note.Replace("强调", "修改后的强调") + "版本6";
        File.WriteAllText(main, revised);
        await Until("document.querySelector('.revision-label')?.textContent.includes('2 处更新')", "unchanged cached image separates two changes");
        await JS("window.beforeChanges=document.querySelector('article').offsetHeight;document.querySelector('.revision-label').click()");
        await Until("document.querySelector('[data-change-edge] strong')?.textContent==='修改后的强调'", "first changed passage");
        await JS("document.querySelector('.revision [aria-label=下一处更新]').click()");
        await Until("document.querySelector('[data-change-edge]')?.textContent.includes('版本6')", "next changed passage");
        await Shot("windows-revisions");
        await JS("document.querySelector('.revision button:last-child').click()");
        await Until("!document.querySelector('[data-change-edge],.revision') && document.querySelector('article').offsetHeight===beforeChanges", "clearing update markers does not change layout");
        Check(File.ReadAllText(main) == revised, "no change metadata written to disk");
        File.WriteAllText(image, svg.Replace("62", "82"));
        await Until("document.querySelector('article img')?.naturalWidth===82", "asset update with unchanged Markdown");
        File.WriteAllText(Path.Combine(root, "新增笔记.md"), "新增");
        await Until("document.querySelectorAll('.tree-row').length===3", "new note discovered");
        await JS("document.querySelector('.refresh-library').click()");
        await Until("document.body.innerText.includes('已刷新')", "full manual refresh");
        Check(await JS("!document.querySelector('.revision')") == "true", "no false update on image and folder refresh");
        await JS("document.querySelector('article a').click()");
        await Until("document.querySelector('iframe')?.getAttribute('sandbox')===''", "HTML sandbox by default");
        await Task.Delay(900);
        Check(responses.Exists(s => s.EndsWith("/本地.css")), "HTML stylesheet served");
        Check(responses.Exists(s => s.EndsWith("/.assets/插图/网页.svg")), "HTML image served from .assets");
        Check(await Find("StaticPreview"), "HTML find and script disabled");
        await Shot("html");
        window.Activate();
        window.View.Focus();
        await JS("window.originalFrame=document.querySelector('iframe');originalFrame.focus()");
        await Until("document.activeElement===originalFrame", "sandboxed HTML note has focus");
        await FocusedKey(Keys.F11);
        await Until(Full, "F11 in sandboxed HTML");
        await FocusedKey(Keys.F11);
        await Until(Windowed, "second F11 in sandboxed HTML");
        await FocusedKey(Keys.F11);
        await Until(Full, "HTML re-enters full screen");
        await FocusedKey(Keys.Escape);
        await Until(Windowed + " && originalFrame===document.querySelector('iframe')", "Esc keeps HTML loaded");
        await JS("document.querySelector('.interactive').click()");
        await Until("document.querySelector('dialog[open] .default')", "script consent dialog");
        await JS("document.querySelector('dialog .default').click()");
        await Until("document.querySelector('iframe')?.getAttribute('sandbox')==='allow-scripts'", "one-page interaction");
        await Task.Delay(900);
        Check(await Find("TrustedInteraction"), "local interaction and HTML find");
        File.AppendAllText(css, "\nbody { color: navy; }");
        await Until("document.querySelector('iframe')?.getAttribute('sandbox')===''", "dependency refresh revokes interaction");
        window.Send("back");
        await Until("document.querySelector('article h1')?.innerText==='开始'", "history restored");
        var chapter = Directory.CreateDirectory(Path.Combine(root, "课程")).FullName;
        File.WriteAllText(Path.Combine(chapter, "第一课.md"),
            "# 第一课\n\n![示意图](../.assets/插图/示意图.png)\n\n<img src=\"../.assets/插图/示意图.png\">");
        await Until("document.querySelector('.tree-row[title=课程]')", "nested note is visible while dot assets stay hidden");
        window.Send("navigate", "课程/第一课.md");
        await Until("document.querySelector('article h1')?.innerText==='第一课' && document.images.length===2 && [...document.images].every(img=>img.naturalWidth===100)",
            "nested Markdown and img tags read a PNG from ../.assets");
        await CheckDemos(chapter, attachments);
        await CheckAnnotations(chapter);
        await CheckFileMoves(root);
        await CheckInlineMath(root);
        await CheckReviews(profile);
        Check(File.ReadAllText(main) == revised, "no note writes by the reader");
        Check(Preferences.Load(profile).Layout.Value<bool>("fixedTitle"), "layout saved");
        CheckPicker(reader);
        reader.Close();
    }

    private static async Task CheckInlineMath(string root)
    {
        var source = Path.Combine(root, "采样间距.md");
        const string sample = """
            # 采样间距与体素

            用 `voxelCenterRangeOnAxis` 确定跨度 `lengthMm`。

            ## 沿目标轴采样

            **先区分三个方向。** 把 `‖C‖/‖R‖/‖K‖` 直接平均，会把 `0.5×0.5×5 mm` 简化成 `2 mm`。

            沿目标轴前进 `1 mm`，用 `M⁻¹` 算出索引位移的模长 `‖M⁻¹ · e_axis‖`。

            目标间距为 `targetSpacingMm = 1 / ‖M⁻¹ · e_axis‖`，绝对误差为 `|x − y|`。

            \[
            \left|\Delta s\right| = \left| \frac{L}{N} - \frac{1}{\lVert M^{-1} \cdot e_{\mathrm{axis}}\rVert} \right|
            \]

            ```ts
            // 计算采样间隔
            const intervals = Math.min(2047, Math.ceil(lengthMm / targetSpacingMm))
            ```

            保留 `a || b`、`foo_bar` 和 ``|x|``。
            """;
        File.WriteAllText(source, sample);
        await Until("document.querySelector('.tree-row[title=\"采样间距.md\"]')", "inline math note indexed");
        window.Send("navigate", "采样间距.md");
        await Until("document.querySelector('article[data-ready] h1')?.innerText==='采样间距与体素' && document.querySelectorAll('.inline-formula').length===8", "math notation in single-backtick code");
        await Until("document.fonts.status==='loaded' && document.querySelector('.inline-formula .mfrac') && document.querySelector('.katex-display') && !document.querySelector('.katex-error')",
            "norms, inline fraction, absolute value and display TeX");
        await Until("['lengthMm','a || b','foo_bar','|x|'].every(t=>[...document.querySelectorAll('article code')].some(c=>c.innerText===t)) && document.querySelector('.codeframe .hljs-keyword')",
            "literal code and double-backtick escape");
        await Shot("windows-formulas");
        await JS("paperEvent('find')");
        await Until("document.querySelector('#find')", "find literal expression");
        await JS("""
            (()=>{const el=document.querySelector('#find');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'e_axis');
            el.dispatchEvent(new Event('input',{bubbles:true}))})()
            """);
        await Until("document.querySelector('.find small')?.textContent.replaceAll(' ','')==='1/2'", "original subscript searchable exactly twice");
        await JS("document.querySelector('.find [aria-label=关闭查找]').click()");
        Check(File.ReadAllText(source)==sample, "no writes when reading formulas");
    }

    private static async Task CheckFileMoves(string root)
    {
        var folder = Directory.CreateDirectory(Path.Combine(root, "路径测试")).FullName;
        var moved = Path.Combine(root, "整理后的目录");
        File.WriteAllText(Path.Combine(folder, "说明.md"), "# 原来的位置");
        await Until("document.querySelector('.tree-row[title=路径测试]')", "directory for move tests");
        window.Send("navigate", "路径测试/说明.md");
        await Until("document.querySelector('article[data-ready] h1')?.innerText==='原来的位置'", "open note before move");
        Directory.Move(folder, moved);
        File.WriteAllText(Path.Combine(moved, "说明.md"), "# 移动并改写");
        await Until("document.querySelector('article[data-ready] h1')?.innerText==='移动并改写' && document.querySelector('article').dataset.page==='整理后的目录/说明.md'",
            "follow a real directory move even when the paragraph changed");
        var renamed = Path.Combine(moved, "新标题.md");
        File.Move(Path.Combine(moved, "说明.md"), renamed);
        await Until("document.querySelector('article[data-ready]')?.dataset.page==='整理后的目录/新标题.md'", "follow a file rename");

        var copied = Path.Combine(root, "新标题.md");
        File.Copy(renamed, copied);
        File.Delete(renamed);
        await Until("document.querySelector('article[data-ready]')?.dataset.page==='新标题.md'", "follow identical copy followed by deletion");
        File.WriteAllText(renamed, "# 内容完全不同");
        File.Delete(copied);
        await Until("!document.querySelector('article') && document.querySelector('.blank')?.innerText.includes('原笔记已移动或删除')",
            "an unrelated namesake cannot take over the reader");
        await JS("document.querySelector('.refresh-library').click()");
        await Until("!document.querySelector('.refresh-library').disabled && document.body.innerText.includes('笔记库已刷新')",
            "refresh waits for an explicit choice");
        Check(await JS("!document.querySelector('article')") == "true", "still waiting for the reader");
        window.Send("navigate", "整理后的目录/新标题.md");
        await Until("document.querySelector('article[data-ready] h1')?.innerText==='内容完全不同'", "explicit open after deletion");

        var images = new StringBuilder();
        for (int i = 0; i < 38; ++i)
        {
            var svg = $"<svg xmlns='http://www.w3.org/2000/svg' width='680' height='{200 + i%3*45}'><rect width='680' height='310' fill='#ecf0fc'/><text x='35' y='65' font-size='32'>图 {i}</text></svg>";
            File.WriteAllText(Path.Combine(moved, $"图{i}.svg"), svg);
            if (i >= 2) images.Append($"![图{i}](图{i}.svg)\n\n");
        }
        File.WriteAllText(renamed, images.ToString());
        await Until("document.querySelectorAll('article img').length===36", "open 36 image-only paragraphs");
        await JS("window.picture=()=>document.querySelector('article img[alt=图16]');window.seek=()=>{document.querySelector('.scroller').scrollTop+=picture().getBoundingClientRect().top-54}");
        await Until("(seek(),picture().naturalWidth>0 && Math.abs(picture().getBoundingClientRect().top-54)<2)", "read picture fifteen");
        await Task.Delay(500);
        await JS("seek();window.oldY=picture().getBoundingClientRect().top");
        File.WriteAllText(renamed, "![图0](图0.svg)\n\n![图1](图1.svg)\n\n" + images);
        await Until("document.querySelectorAll('article img').length===38 && picture().naturalWidth>0", "two leading images inserted");
        await Task.Delay(500);
        await Until("Math.abs(picture().getBoundingClientRect().top-oldY)<3", "current photo stays in place after delayed image loading");
    }

    private static async Task CheckAnnotations(string chapter)
    {
        var source = Path.Combine(chapter, "标注.md");
        const string draft = """
            # 一道波的旅程

            ## 一起出发

            试着想象两条曲线从同一起点出发。

            把它们向右平移，观察形状的变化。

            | 色彩 | 观察要点 |
            | --- | --- |
            | 蓝色 | 原始波形 |
            | 绿色 | 延迟后的波形 |

            ## 比一比

            第一处波峰是怎样移动的？

            频率越高，相同时间内完成的周期越多。

            比较延迟前后的曲线，找出不重合的部分。
            """;
        File.WriteAllText(source, draft);
        var stamp = File.GetLastWriteTimeUtc(source);
        await Until("document.querySelector('.tree-row[title=\"课程/标注.md\"]')", "new annotation sample appears");
        window.Send("navigate", "课程/标注.md");
        await Until("window.paperAnnotations && document.querySelector('article[data-ready] h1')?.textContent==='一道波的旅程' && document.querySelector('.ink-selection')", "local annotation controls ready");
        await JS("""
            window.pickRange=(start,end=start)=>{
              const from=document.querySelectorAll('article p,article td');
              const a=from[start],b=from[end];
              const range=new Range();
              range.setStart(a.firstChild,0);
              range.setEnd(b.lastChild,b.lastChild.length);
              getSelection().removeAllRanges();
              getSelection().addRange(range);
              b.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
            };
            window.baselineHeight=document.querySelector('article').offsetHeight;
            window.inkCount=()=>document.querySelectorAll('[data-ink]').length;
            pickRange(0,1);
            """);
        await Until("document.querySelector('.ink-set-highlight')?.getAttribute('aria-keyshortcuts')==='Control+1' && document.querySelector('.remember-selection')?.getAttribute('aria-keyshortcuts')==='Control+Shift+N'", "Windows annotation and review shortcuts");
        await Shot("windows-annotation-tools");
        await JS("document.querySelector('.remember-selection').click()");
        await Until("document.querySelector('#review-name')?.value.includes('两条曲线') && document.querySelector('.pick-note')?.title.includes('标注.md')", "review from selection keeps its source note");
        await Key("Escape", "Escape");
        await Until("!document.querySelector('dialog[open]') && !document.querySelector('.review-count')", "cancel a selection without creating a prompt");
        await JS("pickRange(0,1)");
        await Until("document.querySelector('.ink-set-highlight')", "restore the selection for marking");
        await Key("1", "Digit1", 2);
        await Until("inkCount()===1 && document.querySelector('[data-ink-style=highlight]')", "Ctrl+1 marks a range across two paragraphs");
        await JS("pickRange(2,3)");
        await Until("document.querySelector('.ink-set-underline')", "selection across table cells");
        await Key("2", "Digit2", 2);
        await Until("inkCount()===2 && document.querySelector('[data-ink-style=underline]')", "Ctrl+2 underlines across table cells");
        await JS("pickRange(6)");
        await Until("document.querySelector('.ink-set-wave')", "select a question");
        await Key("3", "Digit3", 2);
        await Until("inkCount()===3 && document.querySelector('[data-ink-style=wave]')", "Ctrl+3 wavy mark");
        await JS("pickRange(7)");
        await Until("document.querySelector('.ink-set-comment')", "select a passage to comment");
        await Key("4", "Digit4", 2);
        await Until("document.querySelector('.ink-writer textarea')===document.activeElement", "Ctrl+4 opens a comment");
        await Web.CallDevToolsProtocolMethodAsync("Input.insertText", JsonConvert.SerializeObject(new { text = "对照图形再回忆一次。" }));
        await Until("!document.querySelector('.ink-primary')?.disabled && document.querySelector('textarea')?.value.includes('回忆')", "Chinese comment accepted");
        await Key("Enter", "Enter", 2);
        await Until("inkCount()===4 && !document.querySelector('.ink-writer') && document.querySelector('[data-ink-style=comment]')", "save the comment via Ctrl+Enter");
        Check(await JS("document.querySelector('article').offsetHeight===baselineHeight") == "true", "marks never move the layout");
        await Key("z", "KeyZ", 2);
        await Until("inkCount()===3 && !document.querySelector('[data-ink-style=comment]')", "Ctrl+Z removes latest annotation");
        await Key("y", "KeyY", 2);
        await Until("inkCount()===4", "Ctrl+Y restores it");
        await JS("document.querySelector('.outline-btn').click()");
        await Until("document.querySelector('.ink-tabs button:last-child')", "annotation tab appears");
        await JS("document.querySelector('.ink-tabs button:last-child').click()");
        await Until("document.querySelectorAll('.ink-row').length===4 && document.querySelector('.ink-summary')?.textContent.includes('回忆')", "right sidebar shows all marks and the comment");
        await Shot("windows-annotations");
        Check(File.ReadAllText(source)==draft && File.GetLastWriteTimeUtc(source)==stamp, "annotate, undo and redo preserve original bytes and timestamp");
        var edited = draft.Replace("## 一起出发", "新增加的一段说明。\n\n## 一起出发");
        File.WriteAllText(source, edited);
        await Until("document.querySelector('article').innerText.includes('新增加') && inkCount()===4", "survive an external edit before marked passages");
        await JS("window.beforeReload=true");
        Web.Reload();
        await Until("!window.beforeReload && document.querySelector('article[data-ready] h1')?.textContent==='一道波的旅程' && document.querySelectorAll('[data-ink]').length===4",
            "all four annotations persist through a WebView reload");
        Check(File.ReadAllText(source)==edited, "no annotation IDs in externally edited note");
    }

    private static async Task CheckDemos(string chapter, string attachments)
    {
        string source = Path.Combine(chapter, "演示.md");
        string attachment = Path.Combine(attachments, "波形.html");
        const string demo = """
            # 观察波形

            ```zhiye-demo 波形实验
            <p id="wave">初始状态</p>
            <script>
              document.querySelector('#wave').textContent='波形已绘制';
              parent.postMessage({test:'wave', origin:self.origin},'*');
            </script>
            ```

            <iframe title="附件演示" src="../.assets/插图/波形.html"></iframe>

            > [另开窗口](../.assets/插图/波形.html)
            """;
        File.WriteAllText(attachment, "<script>parent.postMessage({test:'attached'},'*')</script>");
        File.WriteAllText(source, demo);
        await Until("document.querySelector('.tree-row[title=\"课程/演示.md\"]')", "demo note in file tree");
        window.Send("navigate", "课程/演示.md");
        await Until("document.querySelectorAll('.demo-play').length===2 && !document.querySelector('iframe') && !document.querySelector('article').innerText.includes('postMessage') && !document.querySelector('article a')",
            "fenced demo and attachment start stopped with no source or redundant link");
        await JS("window.signals=[];addEventListener('message',e=>{if(e.data?.test) signals.push([e.data.test,e.origin])});document.querySelector('.demo-play').click()");
        await Until("signals.some(([test,origin])=>test==='wave' && origin==='null') && document.querySelector('iframe').sandbox.value==='allow-scripts' && !document.querySelector('.demo-loading')",
            "in-memory demo runs in isolated frame with opaque origin");
        await Shot("windows-inline-demo");
        await JS("document.querySelector('.demo-stop').click();document.querySelectorAll('.demo-slot')[1].querySelector('.demo-play').click()");
        await Until("signals.some(([test,origin])=>test==='attached' && origin==='null') && document.querySelectorAll('iframe').length===1", "explicitly run HTML from .assets");
        File.WriteAllText(attachment, "<p>新的演示</p>");
        await Until("!document.querySelector('iframe') && document.body.innerText.includes('附件已更新')", "external attachment edit revokes consent");
        Check(File.ReadAllText(source) == demo, "viewing a demo never edits the Markdown");
    }

    private static async Task Examples(ReaderWindow example)
    {
        var view = example.View;
        view.Dock = DockStyle.None;
        view.Bounds = new Rectangle(0, 0, 1536, 1024);
        window = example;
        await window.StartAsync();
        Console.WriteLine("WebView " + Web.Environment.BrowserVersionString);
        await Until("document.querySelector('article h1')?.innerText==='阅读的节奏'", "shipped examples render");
        Console.WriteLine("viewport " + await JS("[innerWidth,innerHeight,devicePixelRatio]"));
        // Capture real high-DPI screenshots using WebView2's device emulation.
        await Web.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",
            JsonConvert.SerializeObject(new { width = 1536, height = 1024, deviceScaleFactor = 2, mobile = false }));
        await Until("devicePixelRatio===2 && innerWidth===1536", "high DPI layout");
        await Shot("windows");
        await ClickRow("读书笔记/如何做摘录.md", "right");
        await Until("document.querySelector('.context') && document.querySelector('article h1').innerText==='阅读的节奏'",
            "context menu stays open on another note");
        await Shot("windows-context");
        await ClickRow("读书笔记/重读与回忆.md", "left");
        await Until("!document.querySelector('.context') && document.querySelector('article h1').innerText==='阅读的节奏'",
            "outside click does not open another row");
        await ClickRow("读书笔记/如何做摘录.md", "right");
        await Until("document.querySelector('.context')", "right-click can reopen the menu");
        await Key("Escape", "Escape");
        await Until("!document.querySelector('.context')", "Escape closes context menu");
        await Key("k", "KeyK", 2);
        await Until("document.activeElement?.id==='query'", "focus search for IME");
        await Web.CallDevToolsProtocolMethodAsync("Input.imeSetComposition",
            JsonConvert.SerializeObject(new { text = "zhai", selectionStart = 4, selectionEnd = 4 }));
        await Web.CallDevToolsProtocolMethodAsync("Input.insertText", JsonConvert.SerializeObject(new { text = "摘录" }));
        await JS("document.querySelector('#query').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,bubbles:true}))");
        await Until("document.activeElement.id==='query' && document.activeElement.value==='摘录' && document.querySelectorAll('.tree-row').length===1 && document.querySelector('article h1').innerText==='阅读的节奏'",
            "IME commit keeps characters, focus and results without opening a note");
        await JS("document.querySelector('#query').dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}))");
        await Key("Enter", "Enter");
        await Until("document.querySelector('article h1')?.innerText==='如何做摘录' && document.querySelector('#query').value==='摘录'",
            "a separate Enter opens the selected result and keeps the query");
        await JS("document.querySelector('.search button').click()");
        await Until("document.querySelector('.show-files')", "explicitly clear a filename search");
        window.Send("back");
        await Until("document.querySelector('article h1')?.innerText==='阅读的节奏'", "return after a filename search");
        await JS("document.querySelector('#query').blur()");
        await JS("document.querySelector('.aa').click()");
        await Until("document.querySelector('.style-panel')", "display typography");
        await Shot("windows-style");
        await JS("document.querySelector('.outline-btn').click()");
        await Until("document.querySelector('.outline-list')", "display outline");
        await Until("document.querySelector('.dock-outline[aria-pressed=false] svg') && !document.querySelector('.dock-outline').innerText.trim()",
            "icon-only outline pin");
        await JS("document.querySelector('.dock-outline').click()");
        await Until("document.querySelector('[data-pinned=true]')", "pinned outline in reading area");
        await Until("document.querySelector('.dock-outline[aria-pressed=true] svg') && !document.querySelector('.dock-outline').innerText.trim()",
            "icon-only unpin");
        await Shot("windows-outline");
        await JS("document.querySelector('.dock-outline').click()");
        await JS("document.querySelector('.outline-btn').click()");
        await JS("document.querySelector('[aria-label=\\\"网页收藏.html\\\"]').click()");
        await Until("document.querySelector('iframe')", "HTML example selected");
        await Task.Delay(800);
        await Shot("windows-html");
        window.Send("back");
        await Until("document.querySelector('article h1')?.innerText==='阅读的节奏'", "return to example");
        await Web.CallDevToolsProtocolMethodAsync("Emulation.clearDeviceMetricsOverride", "{}");
        await JS("document.querySelector('[title=\"技术手记/Markdown 语法.md\"]').click()");
        await Until("document.querySelectorAll('article .katex').length===3 && document.querySelector('article .katex-display') && !document.querySelector('.katex-error') && document.querySelectorAll('article mark').length===2", "inline math, block formula and highlights");
        await JS("document.querySelector('.katex-block').scrollIntoView({block:'center'})");
        await Shot("windows-math");
        window.Send("back");
        await Until("document.querySelector('article h1')?.innerText==='阅读的节奏'", "return from math sample");
        view.Size = new Size(900, 660);
        await Shot("windows-small");
        await Key("d", "KeyD", 2);
        await Until("document.querySelector('.favorite-note')?.getAttribute('aria-pressed')==='true'", "Ctrl+D favorites current note");
        await JS("document.querySelector('.show-favorites').click()");
        await Until("document.querySelectorAll('.tree-row').length===1 && document.querySelector('.saved-star')", "favorite tab");
        await Key("F", "KeyF", 10);
        await Until("document.activeElement?.id==='query' && document.querySelector('.search-body[aria-pressed=true]')", "Ctrl+Shift+F searches note bodies");
        await Web.CallDevToolsProtocolMethodAsync("Input.insertText", JsonConvert.SerializeObject(new { text = "旧车票" }));
        await Until("document.querySelector('.snippet mark')?.textContent==='旧车票' && document.querySelectorAll('.result').length===1", "body-only hit across notes");
        await JS("document.querySelector('.tree-row.result').click()");
        await Until("document.querySelector('article h1')?.innerText==='重读与回忆' && document.querySelector('#find')?.value==='旧车票' && document.querySelector('.find small')?.innerText.includes('1')", "open body result at first match");
        // Keep the compact-window coverage above. Capture the same settled
        // search result at the gallery resolution after the favorite toast exits.
        await Web.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",
            JsonConvert.SerializeObject(new { width = 1536, height = 1024, deviceScaleFactor = 2, mobile = false }));
        await Until("!document.querySelector('.toast') && innerWidth===1536 && document.querySelector('#query').value==='旧车票' && document.querySelector('.snippet mark')?.innerText==='旧车票'",
            "body search query and result survive resizing");
        await Shot("windows-search");
        await Web.CallDevToolsProtocolMethodAsync("Emulation.clearDeviceMetricsOverride", "{}");
        await JS("document.querySelector('.search button').click()");
        await Until("document.querySelector('.show-recent')", "return to library views");
        await JS("document.querySelector('.show-recent').click()");
        await Until("document.querySelector('.tree-row .entry')?.textContent==='重读与回忆.md'", "recent items most recent first");
        await JS("document.querySelector('.show-files').click()");
        await JS("document.querySelector('[title=\"技术手记/Markdown 语法.md\"]').click()");
        await Until("document.querySelector('article[data-ready] h1')?.innerText.includes('Markdown')", "open long note");
        await JS("document.querySelector('.scroller').scrollTop=600");
        await Task.Delay(800);
        await Until("Math.abs(document.querySelector('.scroller').scrollTop-600)<4", "set reading location");
        await JS("window.detourPage=document.querySelector('article');window.detourPane=document.querySelector('.scroller');document.querySelector('.outline-btn').click()");
        await Until("document.querySelectorAll('.outline-list .outline-jump').length>2", "open live outline for long note");
        await JS("Array.from(document.querySelectorAll('.outline-list .outline-jump')).at(-1).click()");
        await Until("Math.abs(detourPane.scrollTop-600)>40 && document.querySelector('.history-back').title.includes('回到原处') && +document.querySelector('.reading-progress').getAttribute('aria-valuenow')>0", "chapter jump enables return and updates progress");
        await JS("window.destinationY=detourPane.scrollTop");
        await Shot("windows-reading-trail");
        await JS("document.querySelector('.history-back').click()");
        await Until("Math.abs(detourPane.scrollTop-600)<4 && detourPage===document.querySelector('article')", "back restores the source paragraph in place");
        await JS("document.querySelector('.history-forward').click()");
        await Until("Math.abs(detourPane.scrollTop-destinationY)<4 && detourPage===document.querySelector('article')", "forward restores the chapter in place");
        await JS("document.querySelector('.history-back').click()");
        await Until("Math.abs(detourPane.scrollTop-600)<4", "return before persistence check");
        await Task.Delay(650);
        await JS("window.beforeReload=true");
        Web.Reload();
        await Until("!window.beforeReload && document.querySelector('article[data-ready] h1')?.innerText.includes('Markdown') && Math.abs(document.querySelector('.scroller').scrollTop-600)<6", "position survives WebView reload");
        await JS("document.querySelector('.show-favorites').click()");
        await Until("document.querySelector('.tree-row .entry')?.textContent==='阅读的节奏.md'", "favorites survive WebView reload");
        await JS("document.querySelector('.show-recent').click()");
        await JS("document.querySelector('.clear-recent').click()");
        await Until("document.querySelector('dialog[open] button.default')", "history clear requires confirmation");
        await JS("document.querySelector('dialog button.default').click()");
        await Until("!document.querySelector('.tree-row')", "cleared library history");
        await JS("document.querySelector('.show-favorites').click()");
        await Until("document.querySelectorAll('.tree-row').length===1", "clearing history keeps favorites");
        example.Hide();
    }

    [STAThread]
    public static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        Console.WriteLine("Environment architecture " + Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE"));
        string temp = args[0];
        output = args[1];
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        int code = 1;
        using var example = new ReaderWindow(Path.Combine(temp, "demo-profile"));
        example.Shown += async (_, _) =>
        {
            try
            {
                await Examples(example);
                await Task.Run(() => LibraryTests.Run(temp));
                await Task.Run(() => CheckReviewStore(temp));
                await RunUI(temp);
                code = 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine(ex.ToString());
                try
                {
                    if (!window.IsDisposed)
                    {
                        Console.WriteLine(await JS("[location.href, document.body?.innerHTML.slice(-1600), [...document.images].map(i=>[i.src,i.naturalWidth])]"));
                        await Shot("diagnostic");
                    }
                }
                catch (Exception) { }
            }
            finally { example.Close(); }
        };
        Application.Run(example);
        return code;
    }
}
