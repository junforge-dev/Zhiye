using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace Zhiye;

// Both HTTPS origins are intercepted in-process. No web server, exposed
// filesystem mapping or host objects are required.
internal sealed class Resources
{
    public const string App = "https://app.zhiye.invalid/";
    public const string Index = App + "index.html";
    private readonly CoreWebView2 browser;
    private readonly Func<NoteLibrary> current;
    private readonly Action<string, string> send;
    private readonly HashSet<string> dependencies = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, byte[]> staged = new(StringComparer.Ordinal);
    private const string DemoHeaders =
        "Content-Security-Policy: sandbox allow-scripts; default-src 'none'; " +
        "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
        "font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; " +
        "frame-ancestors https://app.zhiye.invalid\r\nReferrer-Policy: no-referrer\r\n";
    private string? page;
    public string Selected { get; set; } = "";

    private static readonly Dictionary<string, string> Mime = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8", [".htm"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript", [".mjs"] = "text/javascript", [".css"] = "text/css",
        [".apng"] = "image/apng", [".svg"] = "image/svg+xml", [".png"] = "image/png", [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg", [".gif"] = "image/gif", [".avif"] = "image/avif",
        [".webp"] = "image/webp", [".bmp"] = "image/bmp", [".ico"] = "image/x-icon",
        [".woff2"] = "font/woff2", [".woff"] = "font/woff", [".ttf"] = "font/ttf",
        [".otf"] = "font/otf", [".mp3"] = "audio/mpeg", [".ogg"] = "audio/ogg",
        [".m4a"] = "audio/mp4", [".wav"] = "audio/wav", [".mp4"] = "video/mp4",
        [".webm"] = "video/webm", [".mov"] = "video/quicktime"
    };

    internal static bool IsImage(string extension) =>
        Mime.TryGetValue(extension, out var type) && type.StartsWith("image/", StringComparison.Ordinal);

    internal static bool IsAsset(string extension) =>
        Mime.ContainsKey(extension) && !NoteLibrary.Notes.Contains(extension);

    public Resources(CoreWebView2 browser, Func<NoteLibrary> current, Action<string, string> send)
    {
        this.browser = browser;
        this.current = current;
        this.send = send;
        browser.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
            CoreWebView2WebResourceRequestSourceKinds.All);
        browser.WebResourceRequested += Serve;
        browser.NavigationStarting += (_, e) => e.Cancel = e.Uri != Index;
        browser.FrameNavigationStarting += NavigateFrame;
        browser.NewWindowRequested += (_, e) => e.Handled = true;
        browser.DownloadStarting += (_, e) => e.Cancel = true;
        browser.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        browser.LaunchingExternalUriScheme += (_, e) => e.Cancel = true;
    }

    public string? Affected(string[] paths) => page != null && dependencies.Overlaps(paths) ? page : null;
    public void Reset() { page = null; dependencies.Clear(); }
    public void ClearDemos() => staged.Clear();

    // Each explicit Run gets a fresh origin and exactly one document response.
    // A stopped card can disappear before WebView2 requests it.
    public string StageDemo(string html)
    {
        if (html.Length == 0 || html.Length > 68 * 1024 * 1024)
            throw new IOException("演示为空或过大。");
        var url = $"https://{Guid.NewGuid():N}.demo.zhiye.invalid/index.html";
        staged.Add(url, Encoding.UTF8.GetBytes(html));
        ExpireDemo(url);
        return url;
    }

    private async void ExpireDemo(string url)
    {
        await Task.Delay(TimeSpan.FromSeconds(20));
        staged.Remove(url);
    }

    private static string? Relative(NoteLibrary library, string raw)
    {
        if (!raw.StartsWith(library.Origin + "/", StringComparison.Ordinal) ||
            !Uri.TryCreate(raw, UriKind.Absolute, out var uri)) return null;
        return Uri.UnescapeDataString(uri.AbsolutePath.Substring(1));
    }

    private void NavigateFrame(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (e.Uri == "about:blank" || staged.ContainsKey(e.Uri)) return;
        e.Cancel = true;
        var path = Relative(current(), e.Uri);
        if (path == null) return;
        if (e.IsUserInitiated && !string.Equals(path, Selected, StringComparison.OrdinalIgnoreCase))
        {
            if (NoteLibrary.Notes.Contains(Path.GetExtension(path))) send("navigate", path);
            return;
        }
        // Only the reader creates an HTML preview. Cross-document links must go
        // through the reader so that prior script consent is never inherited.
        if (NoteLibrary.IsHtml(path) && path == Selected)
            e.Cancel = false;
    }

    private CoreWebView2WebResourceResponse Reply(byte[] data, string type, int status = 200,
        string headers = "") => browser.Environment.CreateWebResourceResponse(
            new MemoryStream(data, false), status, status == 200 ? "OK" : "Not Found",
            "Content-Type: " + type + "\r\nContent-Length: " + data.Length +
            "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n" + headers);

    private CoreWebView2WebResourceResponse Missing(bool html = false)
    {
        if (!html) return Reply(Array.Empty<byte>(), "text/plain", 404);
        const string text = "<!doctype html><meta charset=utf-8><body style='margin:12%;font:16px/1.8 system-ui'>" +
            "<h2>无法打开这篇网页</h2>请确认文件仍在笔记目录内、大小未超过 64 MB，然后按 Ctrl+R 刷新。</body>";
        return Reply(Encoding.UTF8.GetBytes(text), Mime[".html"], 404,
            "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'");
    }

    private static byte[] Embedded(string name)
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)
            ?? throw new IOException("阅读界面缺失。");
        using var output = new MemoryStream();
        stream.CopyTo(output);
        if (name != "index.html") return output.ToArray();
        string html = Encoding.UTF8.GetString(output.ToArray())
            .Replace("paperres:", "https://*.notes.zhiye.invalid")
            .Replace("paperdemo:", "https://*.demo.zhiye.invalid");
        return Encoding.UTF8.GetBytes(html);
    }

    private async void Serve(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var raw = e.Request.Uri;
        if (raw.StartsWith("blob:" + App, StringComparison.Ordinal)) return;
        var deferral = e.GetDeferral();
        bool html = false;
        try
        {
            if (e.Request.Method != "GET") { e.Response = Missing(); return; }
            if (e.ResourceContext == CoreWebView2WebResourceContext.Document &&
                staged.TryGetValue(raw, out var document))
            {
                staged.Remove(raw);
                e.Response = Reply(document, Mime[".html"], headers: DemoHeaders);
                return;
            }
            if (raw == Index || raw == App + "paper.css" || raw == App + "paper.js" || raw == App + "diagrams.js")
            {
                string name = raw.Substring(App.Length);
                e.Response = Reply(Embedded(name), Mime[Path.GetExtension(name)]);
                return;
            }
            var library = current();
            string? path = Relative(library, raw);
            if (path == null || !Mime.TryGetValue(Path.GetExtension(path), out var type))
            { e.Response = Missing(); return; }
            html = NoteLibrary.IsHtml(path);
            var origin = library.Origin;
            string headers = "Access-Control-Allow-Origin: *\r\n";
            if (html)
            {
                if (e.ResourceContext != CoreWebView2WebResourceContext.Document || path != Selected)
                { e.Response = Missing(); return; }
                Reset();
                page = path;
                headers += "Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; " +
                    $"style-src 'unsafe-inline' {origin} data:; img-src {origin} data: blob:; " +
                    $"media-src {origin} data: blob:; font-src {origin} data:; " +
                    $"script-src 'unsafe-inline' {origin}; connect-src 'none'\r\n";
            }
            else if (page != null) dependencies.Add(path);
            var bytes = await Task.Run(() => html
                ? Encoding.UTF8.GetBytes(library.Read(path)) : library.Bytes(path, 100, false));
            e.Response = current() == library ? Reply(bytes, type, 200, headers) : Missing();
        }
        catch (Exception)
        {
            try { e.Response = Missing(html); }
            catch (Exception) { /* The containing window has been closed. */ }
        }
        finally
        {
            try { deferral.Complete(); }
            catch (InvalidOperationException) { }
            catch (System.Runtime.InteropServices.COMException) { }
        }
    }
}
