using System;
using System.Drawing;
using System.Collections.Generic;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

[assembly: InternalsVisibleTo("Zhiye.Tests")]
namespace Zhiye;

internal sealed partial class ReaderWindow : Form
{
    internal readonly WebView2 View = new() { Dock = DockStyle.Fill, AllowExternalDrop = false };
    private readonly string data;
    private readonly Preferences settings;
    private readonly ReadingStore readingStore;
    private readonly ReviewStore reviews;
    private readonly ReviewAlerts reviewAlerts;
    private AnnotationStore annotations;
    private int pendingWrites;
    private bool closeAfterSave;
    internal bool InkEditing { get; private set; }
    internal bool InkUndo { get; private set; }
    internal bool InkRedo { get; private set; }
    private HashSet<string> visible = new(StringComparer.Ordinal);
    private NoteLibrary library;
    private FolderMonitor? monitor;
    private string pendingMove = "";
    private Resources resources = null!;
    private CoreWebView2 Browser => View.CoreWebView2;
    private string findTerm = "";

    internal ReaderWindow(string directory)
    {
        data = directory;
        Directory.CreateDirectory(data);
        settings = Preferences.Load(data);
        readingStore = new ReadingStore(data);
        library = settings.Folder.Length == 0
            ? new NoteLibrary(Preferences.Examples(data), true)
            : new NoteLibrary(settings.Folder);
        annotations = new AnnotationStore(data, library);
        reviews = new ReviewStore(data);
        reviewAlerts = new ReviewAlerts(this, reviews);
        Text = "纸页";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(540, 420);
        ClientSize = new Size(1240, 820);
        BackColor = Color.White;
        Controls.Add(View);
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        // Keep the resize handles and caption reachable on a small or scaled display.
        Rectangle work = Screen.FromControl(this).WorkingArea;
        if (Width > work.Width || Height > work.Height)
        {
            Size = new Size(Math.Min(Width, work.Width), Math.Min(Height, work.Height));
            CenterToScreen();
        }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    private void ApplyAppearance(string? theme)
    {
        if (SystemInformation.HighContrast) return;
        const int immersiveDarkMode = 20;
        int dark = theme == "dark" ? 1 : 0;
        // Older builds simply leave the original caption in place.
        _ = DwmSetWindowAttribute(Handle, immersiveDarkMode, ref dark, sizeof(int));
        BackColor = dark != 0 ? Color.FromArgb(28, 29, 33)
            : theme == "cream" ? Color.FromArgb(252, 248, 239) : Color.White;
    }

    internal async Task StartAsync()
    {
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "WebView2"));
        if (IsDisposed) return;
        await View.EnsureCoreWebView2Async(env);
        if (IsDisposed) return;
        var options = Browser.Settings;
        options.AreHostObjectsAllowed = false;
        options.AreDevToolsEnabled = false;
        options.IsStatusBarEnabled = false;
        options.IsZoomControlEnabled = false;
        options.IsSwipeNavigationEnabled = false;
        options.IsGeneralAutofillEnabled = false;
        options.IsPasswordAutosaveEnabled = false;
        options.AreDefaultContextMenusEnabled = false;
        options.AreDefaultScriptDialogsEnabled = false;
        options.AreBrowserAcceleratorKeysEnabled = false;
        resources = new Resources(Browser, () => library, Send);
        Browser.WebMessageReceived += Message;
        View.KeyDown += Shortcut;
        View.KeyUp += WebKeyUp;
        View.LostFocus += (_, _) => webF11Down = false;
        Browser.Navigate(Resources.Index);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (pendingWrites > 0 && e.CloseReason == CloseReason.UserClosing)
        {
            closeAfterSave = true;
            e.Cancel = true;
        }
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { monitor?.Dispose(); monitor = null; reviewAlerts.Dispose(); }
        base.Dispose(disposing);
    }

    private void Queue(Action action)
    {
        try
        {
            if (!IsDisposed && IsHandleCreated)
                BeginInvoke((Action)(() => { if (!IsDisposed && !Disposing) action(); }));
        }
        catch (InvalidOperationException) { /* Window closed during folder notification. */ }
    }

    private void Post(object payload)
    {
        if (IsDisposed || Disposing) return;
        try
        {
            if (Browser.Source == Resources.Index)
                Browser.PostWebMessageAsJson(JsonConvert.SerializeObject(payload));
        }
        catch (InvalidOperationException) { }
        catch (COMException) { }
    }

    internal void Send(string command, string value = "") => Post(new { @event = command, value });

    private void Shortcut(object? sender, KeyEventArgs e)
    {
        // WebView2 also routes accelerators here when the HTML frame has focus.
        if (e.KeyData == Keys.F11)
        {
            e.Handled = true;
            if (!webF11Down) Queue(() => SetFullScreen(!FullScreen));
            webF11Down = true;
            return;
        }
        // Escape belongs to the focused editor or popup first. A sandboxed
        // HTML frame cannot bubble a key event to the trusted reader page.
        if (e.KeyData == Keys.Escape && FullScreen && NoteLibrary.IsHtml(resources.Selected))
            Queue(() => Send("frameEscape"));
        string? command = e.KeyData switch
        {
            Keys.Control | Keys.O => "choose",
            Keys.Control | Keys.K => "search",
            Keys.Control | Keys.F => "find",
            Keys.Control | Keys.Shift | Keys.F => "searchText",
            Keys.Control | Keys.D => "favorite",
            Keys.Control | Keys.B => "sidebar",
            Keys.Control | Keys.J => "reveal",
            Keys.Control | Keys.Oemcomma => "typesetting",
            Keys.Control | Keys.Shift | Keys.T => "pinTitle",
            Keys.Control | Keys.OemOpenBrackets or Keys.Alt | Keys.Left => "back",
            Keys.Control | Keys.OemCloseBrackets or Keys.Alt | Keys.Right => "forward",
            Keys.Control | Keys.Shift | Keys.R => "reviewToggle",
            Keys.Control | Keys.Shift | Keys.N => "reviewAdd",
            Keys.Control | Keys.R or Keys.F5 => "reload",
            _ => null
        };
        if (command == null) return;
        e.Handled = e.SuppressKeyPress = true;
        // Accelerator events run synchronously inside the WebView2 COM callback.
        Queue(() => Send(command));
    }

    private void Watch(NoteLibrary folder)
    {
        if (monitor != null || IsDisposed || folder != library) return;
        try
        {
            monitor = new FolderMonitor(folder.Root, (paths, refresh, overflow) => Queue(() =>
            {
                if (library != folder) return;
                if (overflow)
                {
                    monitor?.Dispose();
                    monitor = null;
                    pendingMove = "";
                    Send("reload");
                    return;
                }
                Send("changed", JsonConvert.SerializeObject(new
                {
                    id = folder.Id, paths, refresh, html = resources.Affected(paths)
                }));
            }), (from, to) => Queue(() =>
            {
                // A real file or parent rename is stronger evidence than a
                // same-named file appearing elsewhere. Only follow the active
                // selection and only to a visible result of the next scan.
                if (library != folder || resources.Selected.Length == 0) return;
                string current = pendingMove.Length == 0 ? resources.Selected : pendingMove;
                if (current.Equals(from, StringComparison.OrdinalIgnoreCase) ||
                    current.StartsWith(from + "/", StringComparison.OrdinalIgnoreCase))
                    pendingMove = to + current.Substring(from.Length);
            }));
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is ArgumentException)
        { /* Offline volumes can still be retried with Ctrl+R. */ }
    }

    private async Task<object> Scan(NoteLibrary folder)
    {
        var filters = settings.Filters;
        string last = settings.Last;
        var files = new System.Collections.Generic.List<string>();
        string error = "";
        try
        {
            files = await Task.Run(() => folder.List(filters));
            if (folder == library && settings.Filters == filters) visible = new(files, StringComparer.Ordinal);
            Watch(folder);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        { error = "笔记文件夹暂时不可用，请检查权限或重新打开文件夹。"; }
        var reading = await readingStore.Load(folder);
        string movedFrom = "", movedTo = "";
        if (folder == library && settings.Filters == filters && error == "" && pendingMove.Length > 0)
        {
            if (!files.Contains(resources.Selected) && files.Contains(pendingMove))
            {
                movedFrom = resources.Selected;
                movedTo = pendingMove;
            }
            // Retain the mapping until the new path is acknowledged in case
            // a second refresh supersedes this response.
            else pendingMove = "";
        }
        return new
        {
            id = folder.Id, root = folder.Root.Replace('\\', '/'), name = folder.Name, movedFrom, movedTo,
            reviewKey = ReadingStore.LibraryKey(folder).ToLowerInvariant(),
            demo = folder.Demo, files, filters, last, fullScreen = FullScreen, reading, layout = settings.Layout, style = settings.Style, error
        };
    }

    private async Task<bool> Find(string text, bool backwards)
    {
        var find = Browser.Find;
        if (text.Length == 0) { findTerm = ""; find.Stop(); return false; }
        if (text == findTerm)
        {
            if (backwards) find.FindPrevious(); else find.FindNext();
        }
        else
        {
            var options = Browser.Environment.CreateFindOptions();
            options.FindTerm = findTerm = text;
            options.IsCaseSensitive = false;
            options.ShouldMatchWord = false;
            options.ShouldHighlightAllMatches = true;
            options.SuppressDefaultFindDialog = true;
            await find.StartAsync(options);
        }
        return find.MatchCount != 0;
    }

    private void Message(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != Resources.Index || Browser.Source != Resources.Index) return;
        JObject message;
        try { message = AnnotationStore.ParseObject(e.WebMessageAsJson); }
        catch (JsonException) { return; }
        if (message["request"]?.Type != JTokenType.Integer) return;
        var request = message["request"];
        bool writing = message["action"]?.Type == JTokenType.String &&
            ((string?)message["action"] is "annotationSave" or "reviewSave" ||
             ((string?)message["action"] == "annotationHistory" && message["mode"]?.ToString() is "undo" or "redo"));
        if (writing) pendingWrites++;
        // In particular, do not show a modal folder picker inside a WebView2 event.
        Queue(async () =>
        {
            try { Post(new { request, result = await HandleRequest(message) }); }
            catch (Exception ex)
            {
                if (writing) closeAfterSave = false;
                Post(new { request, error = Describe(ex) });
            }
            finally
            {
                if (writing && --pendingWrites == 0 && closeAfterSave)
                {
                    closeAfterSave = false;
                    Queue(Close);
                }
            }
        });
    }

    private static string Describe(Exception e) => e switch
    {
        DirectoryNotFoundException or FileNotFoundException => "找不到原文件，请刷新笔记库。",
        UnauthorizedAccessException => "没有读取权限，请检查文件夹的权限。",
        System.Text.DecoderFallbackException => "无法识别文字编码，请尝试用 UTF-8 保存。",
        IOException io => io.Message,
        NotImplementedException => "请先更新 Microsoft Edge WebView2 运行时。",
        _ => "暂时无法完成此操作，请稍后重试。"
    };

    internal async Task<object> HandleRequest(JObject message)
    {
        var folder = library;
        var path = (string?)message["path"] ?? "";
        if (message["id"] is JToken id && (string?)id != folder.Id) throw new IOException("笔记库已切换。");
        switch ((string?)message["action"])
        {
            case "appearance": ApplyAppearance((string?)message["theme"]); return true;
            case "scan": return await Scan(folder);
            case "reviewStatus":
            case "reviewRequest":
                return reviewAlerts.Permission();
            case "reviewLoad":
                var state = await Task.Run(reviews.Load);
                await reviewAlerts.Update(state, false);
                return state.ToString(Formatting.None);
            case "reviewSave":
                if (message["state"]?.Type != JTokenType.String || message["revision"]?.Type != JTokenType.String)
                    throw new IOException("复习清单无效。");
                var savedReviews = await Task.Run(() => reviews.Save((string)message["state"]!, (string)message["revision"]!));
                await reviewAlerts.Update(savedReviews, true);
                return true;
            case "inkControls":
                if ((string?)message["id"] != folder.Id) throw new IOException("笔记库已切换。");
                InkEditing = (bool?)message["editing"] == true;
                InkUndo = (bool?)message["undo"] == true;
                InkRedo = (bool?)message["redo"] == true;
                return true;
            case "annotationLoad":
            case "annotationPending":
            case "annotationSave":
            case "annotationHistory":
                var store = annotations;
                var result = await store.Handle(message, visible);
                if (store != annotations || !visible.Contains(path)) throw new IOException("笔记库已切换。");
                return result;
            case "fullScreen":
                SetFullScreen((bool?)message["enabled"] == true);
                return FullScreen;
            case "writeReading":
                if ((bool?)message["forgetLast"] == true) { settings.Last = ""; settings.Save(data); }
                return await readingStore.Save(folder, (string?)message["state"] ?? "");
            case "searchText":
                var current = visible;
                var query = (string?)message["query"] ?? "";
                var paths = message["paths"]?.ToObject<string[]>() ?? Array.Empty<string>();
                return await Task.Run(() => TextSearch.Search(folder, current, paths, query));
            case "read": return await Task.Run(() => folder.Read(path));
            case "readEmbedded":
            case "inlineDemo":
                if ((string?)message["id"] != folder.Id || !visible.Contains(path) ||
                    resources.Selected != path || NoteLibrary.IsHtml(path))
                    throw new IOException("当前笔记已变更，请重新打开。");
                if ((string?)message["action"] == "inlineDemo")
                    return resources.StageDemo((string?)message["document"] ?? "");
                string attachment = (string?)message["attachment"] ?? "";
                string body = await Task.Run(() => folder.Read(attachment, htmlAttachment: true));
                if (folder != library || resources.Selected != path)
                    throw new IOException("当前笔记已变更，请重新打开。");
                return body;
            case "choose":
                var selected = Desktop.Choose(this);
                if (selected == null) return false;
                var next = new NoteLibrary(selected);
                monitor?.Dispose();
                monitor = null;
                resources.Reset();
                resources.ClearDemos();
                resources.Selected = "";
                pendingMove = "";
                settings.Folder = selected;
                settings.Last = "";
                visible = new(StringComparer.Ordinal);
                library = next;
                annotations = new AnnotationStore(data, library);
                InkEditing = InkUndo = InkRedo = false;
                break;
            case "remember":
                if (!NoteLibrary.Notes.Contains(Path.GetExtension(path))) return false;
                if (resources.Selected != path)
                {
                    pendingMove = "";
                    resources.ClearDemos();
                    InkEditing = InkUndo = InkRedo = false;
                }
                resources.Selected = path;
                if (!NoteLibrary.IsHtml(path)) resources.Reset();
                if (settings.Last == path) return true;
                settings.Last = path;
                break;
            case "filters":
                visible = new(StringComparer.Ordinal);
                settings.Filters = message["filters"]?.ToObject<string[]>() ?? NoteLibrary.Defaults;
                break;
            case "layout":
                if (message["layout"] is JObject layout) settings.Layout.Merge(layout);
                break;
            case "style":
                if (message["style"] is JObject style) settings.Style = style;
                break;
            case "find":
                return await Find((string?)message["text"] ?? "", (bool?)message["backwards"] ?? false);
            case "copy":
                string text = (string?)message["text"] ?? "";
                if (text.Length != 0) Clipboard.SetText(text);
                return true;
            case "typora": Desktop.Edit(folder.Resolve(path)); return true;
            case "reveal": Desktop.Reveal(folder.Resolve(path)); return true;
            case "external": Desktop.External(path); return true;
            default: throw new IOException("当前版本不支持此操作。");
        }
        settings.Save(data);
        return true;
    }
}
