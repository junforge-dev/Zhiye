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
internal static class ReaderTests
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
        int windowsVirtualKeyCode = key switch { "Escape" => 27, "F11" => 122, _ => 0 };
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
        Check(window.BackColor == Color.FromArgb(28, 29, 35), "system window follows dark theme");
        await JS("document.querySelector('.swatches .light').click()");
        await JS("document.querySelector('.outline-btn').click()");
        await Until("document.querySelector('.outline-list') && document.querySelector('article').getBoundingClientRect().left===window.leftBefore", "outline and style keep horizontal position");
        await JS("document.querySelector('.outline-btn').click()");
        File.WriteAllText(main + ".tmp", note.Replace("正文", "原子替换"));
        File.Replace(main + ".tmp", main, null);
        await Until("document.querySelector('article')?.innerText.includes('原子替换')", "external atomic save");
        for (int i = 1; i <= 5; ++i) File.WriteAllText(main, note + "版本" + i);
        await Until("document.querySelector('article')?.innerText.includes('版本5')", "coalesced burst of writes");
        File.WriteAllText(image, svg.Replace("62", "82"));
        await Until("document.querySelector('article img')?.naturalWidth===82", "asset update with unchanged Markdown");
        File.WriteAllText(Path.Combine(root, "新增笔记.md"), "新增");
        await Until("document.querySelectorAll('.tree-row').length===3", "new note discovered");
        await JS("document.querySelector('.refresh-library').click()");
        await Until("document.body.innerText.includes('已刷新')", "full manual refresh");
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
        Check(File.ReadAllText(main) == note + "版本5", "no note writes by the reader");
        Check(Preferences.Load(profile).Layout.Value<bool>("fixedTitle"), "layout saved");
        CheckPicker(reader);
        reader.Close();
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
