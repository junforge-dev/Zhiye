using System;
using System.Diagnostics;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;

namespace Zhiye;

internal static class LibraryTests
{
    internal static void Check(bool valid, string label)
    {
        if (!valid) throw new Exception("FAIL " + label);
        Console.WriteLine("PASS " + label);
    }

    private static bool Blocked(Action read)
    {
        try { read(); return false; }
        catch (IOException) { return true; }
    }

    internal static void RunAnnotations(string temp)
    {
        const string path = "学习/原文.md", copy = "副本.markdown", moved = "学习/新标题.mkd";
        const string dateText = "2026-12-26T11:35:42.090Z";
        var data = Path.Combine(temp, "annotation-data");
        var root = Directory.CreateDirectory(Path.Combine(temp, "annotation-notes")).FullName;
        Directory.CreateDirectory(Path.Combine(root, "学习"));
        Directory.CreateDirectory(Path.Combine(root, "assets"));
        var quote = "跨段文字 🔬\r\n第二段\r\n" + new string('文', 5200);
        var source = "# 只在原文中的标题\r\n\r\n" + quote;
        var originalFile = Path.Combine(root, path);
        var copyFile = Path.Combine(root, copy);
        var movedFile = Path.Combine(root, moved);
        File.WriteAllText(originalFile, source, Encoding.UTF8);
        File.Copy(originalFile, copyFile);
        File.WriteAllText(Path.Combine(root, "测试.html"), "<p>HTML</p>");
        File.WriteAllText(Path.Combine(root, "assets/隐藏.md"), source);
        var originalBytes = File.ReadAllBytes(originalFile);
        var modified = File.GetLastWriteTimeUtc(originalFile);
        var library = new NoteLibrary(root);
        var visible = new HashSet<string>(library.List(NoteLibrary.Defaults));
        var store = new AnnotationStore(data, library);
        JObject Mark(string text) => new()
        {
            ["id"] = "zy-" + Guid.NewGuid().ToString("N"), ["style"] = "highlight", ["note"] = "",
            ["original"] = text, ["quote"] = text, ["prefix"] = "前缀", ["suffix"] = "后缀",
            ["section"] = "标题", ["manual"] = true, ["location"] = "r/1z-7pq/12/d", ["revision"] = ""
        };
        JObject Request(string action, string target) => new() { ["action"] = action, ["path"] = target, ["id"] = library.Id };
        object Call(JObject message, AnnotationStore? other = null) =>
            (other ?? store).Handle(message, visible).GetAwaiter().GetResult();
        string[] Rows(string target) => (string[])Call(Request("annotationLoad", target));
        JObject Current(string target) => AnnotationStore.ParseObject(Rows(target).Single());
        JArray Pending(string target) => JArray.FromObject(Call(Request("annotationPending", target)));
        JObject History(string target, string mode)
        {
            var message = Request("annotationHistory", target);
            message["mode"] = mode;
            return JObject.FromObject(Call(message));
        }
        JObject Save(string target, string mode, JObject mark, string? text = null, string? from = null,
            AnnotationStore? other = null)
        {
            var message = Request("annotationSave", target);
            message["mode"] = mode;
            message["item"] = mark.ToString(Formatting.None);
            if (text != null) message["source"] = text;
            if (from != null) message["from"] = from;
            return AnnotationStore.ParseObject((string)Call(message, other));
        }

        Check(Rows(path).Length == 0 && Pending(path).Count == 0 && !File.Exists(store.FileName),
            "viewing a note creates no annotation file");
        var wrong = Request("annotationLoad", path); wrong["id"] = "stale";
        Check(Blocked(() => Call(wrong)) && Blocked(() => Rows("测试.html")) &&
            Blocked(() => Rows("assets/隐藏.md")) && Blocked(() => Rows("../outside.md")),
            "annotation requests require the active library and a visible Markdown note");
        foreach (var unsafePath in new[] { "../outside.md", ".assets/note.md", "学习/../副本.markdown", "测试.html" })
            Check(Blocked(() => store.Handle(Request("annotationLoad", unsafePath), new HashSet<string> { unsafePath })
                .GetAwaiter().GetResult()), "reject invalid path even with a stale index " + unsafePath);
        var mark = Mark(quote);
        var invalid = Mark("失效"); invalid["location"] = "r/abcd-efgh/2/../outside";
        var legacy = Request("annotationSave", path);
        legacy["start"] = 2; legacy["mode"] = "create"; legacy["source"] = source;
        legacy["item"] = mark.ToString(Formatting.None);
        Check(Blocked(() => Save(path, "create", mark, source + "已更新")) &&
            Blocked(() => Save(path, "create", invalid, source)) && Blocked(() => Call(legacy)) &&
            Blocked(() => Save(path, "insert", mark, source)) && Rows(path).Length == 0,
            "stale selection, malformed range and source-writing commands are rejected");
        JObject one;
        File.SetAttributes(originalFile, FileAttributes.ReadOnly);
        try { one = Save(path, "create", mark, source); }
        finally { File.SetAttributes(originalFile, FileAttributes.Normal); }
        Check((string?)Current(path)["quote"] == quote && Rows(copy).Length == 0 && Pending(copy).Count == 0 &&
            (bool?)History(copy, "state")["undo"] == false &&
            !File.ReadAllText(store.FileName).Contains("只在原文中的标题"),
            "long read-only multi-block mark is private to one path; Markdown source is never saved");
        Check(Blocked(() => Save(path, "create", mark, source)) &&
            Blocked(() => Save(copy, "relink", one, source, path)) &&
            Blocked(() => Save(copy, "remove", one, from: path)),
            "a copy cannot claim or remove an existing note's mark");
        var edit = (JObject)one.DeepClone();
        edit["style"] = "comment"; edit["note"] = "  ";
        Check(Blocked(() => Save(path, "edit", edit)), "empty comments rejected");
        edit["note"] = new string('字', 8193);
        Check(Blocked(() => Save(path, "edit", edit)), "oversized comment rejected");
        edit["note"] = dateText; edit["quote"] = "不得替换原选区";
        var two = Save(path, "edit", edit);
        Check((string?)two["quote"] == quote && (string?)Current(path)["note"] == dateText &&
            Blocked(() => Save(path, "remove", one)) && Blocked(() => Save(path, "edit", edit)),
            "edits preserve the selected range and literal date text; stale revisions rejected");
        Save(path, "remove", two);
        History(path, "undo");
        Check((string?)Current(path)["note"] == dateText && (string?)Current(path)["revision"] != (string?)two["revision"],
            "undo deletion restores the comment with a fresh revision");
        History(path, "undo");
        Check((string?)Current(path)["style"] == "highlight", "undo edit");
        History(path, "undo");
        Check(Rows(path).Length == 0, "undo creation");
        History(path, "redo"); History(path, "redo"); History(path, "redo");
        Check(Rows(path).Length == 0, "redo a full create-edit-remove chain");
        History(path, "undo");
        var branch = Current(path); branch["style"] = "wave";
        var wave = Save(path, "edit", branch);
        Check((bool?)History(path, "state")["redo"] == false, "new edit clears the prior redo branch");
        var external = new AnnotationStore(data, library);
        wave["style"] = "underline"; wave["note"] = "来自另一个窗口";
        Save(path, "edit", wave, other: external);
        Check(Blocked(() => History(path, "undo")) && (string?)Current(path)["style"] == "underline" &&
            File.ReadAllBytes(originalFile).SequenceEqual(originalBytes) && File.GetLastWriteTimeUtc(originalFile) == modified,
            "undo cannot overwrite another window; all operations preserve Markdown bytes and timestamp");

        var otherRoot = Directory.CreateDirectory(Path.Combine(temp, "other-library")).FullName;
        File.Copy(originalFile, Path.Combine(otherRoot, copy));
        var second = new NoteLibrary(otherRoot);
        var separate = new AnnotationStore(data, second);
        var otherRequest = Request("annotationLoad", copy); otherRequest["id"] = second.Id;
        Check(separate.FileName != store.FileName && ((string[])Call(otherRequest, separate)).Length == 0,
            "library directories have separate annotation files");
        library = new NoteLibrary(root);
        store = new AnnotationStore(data, library);
        Check((string?)Current(path)["note"] == "来自另一个窗口" && (bool?)History(path, "state")["undo"] == false,
            "marks persist across restarts, history is session-only");
        File.Move(originalFile, movedFile);
        visible = new HashSet<string>(library.List(NoteLibrary.Defaults));
        var missing = Pending(moved);
        var detached = AnnotationStore.ParseObject((string)missing.Single()["item"]!);
        Check((string?)missing[0]["path"] == path && Rows(moved).Length == 0 &&
            Blocked(() => Save(moved, "relink", detached, source)) &&
            Blocked(() => Save(moved, "relink", detached, "过期原文", path)),
            "relink needs a missing old path, explicit ownership and current source");
        Save(moved, "remove", detached, from: path);
        History(moved, "undo");
        var recover = AnnotationStore.ParseObject((string)Pending(moved).Single()["item"]!);
        recover["quote"] = "第二段"; recover["location"] = "r/abc-def/10";
        var movedMark = Save(moved, "relink", recover, source, path);
        Check((string?)movedMark["original"] == quote && (string?)movedMark["quote"] == "第二段" &&
            (string?)movedMark["note"] == "来自另一个窗口" && Pending(moved).Count == 0,
            "manual relink keeps the initial excerpt, comment and style");
        File.Copy(copyFile, originalFile);
        Check(Blocked(() => History(moved, "undo")), "undo refuses to overwrite a reappeared original");
        File.Delete(originalFile);
        History(moved, "undo");
        Check(Pending(moved).Count == 1 && Rows(moved).Length == 0, "undo manual relink");
        History(moved, "redo");
        Check(Rows(moved).Length == 1 && Pending(moved).Count == 0 &&
            File.ReadAllBytes(movedFile).SequenceEqual(originalBytes), "redo manual relink without rewriting notes");

        Task.WhenAll(Enumerable.Range(0, 4).Select(n =>
        {
            var message = Request("annotationSave", copy);
            message["mode"] = "create"; message["source"] = source;
            message["item"] = Mark("第二段").ToString(Formatting.None);
            return new AnnotationStore(data, library).Handle(message, visible);
        })).GetAwaiter().GetResult();
        Check(Rows(copy).Length == 4 && Rows(moved).Length == 1, "concurrent editors preserve unrelated rows");
        var stamp = File.GetLastWriteTimeUtc(store.FileName);
        var updated = File.ReadAllText(store.FileName).Replace("来自另一个窗口", "新的批注已保存");
        File.WriteAllText(store.FileName, updated, new UTF8Encoding(false));
        File.SetLastWriteTimeUtc(store.FileName, stamp);
        Check((string?)Current(moved)["note"] == "新的批注已保存", "cache detects same-size changes even with a preserved timestamp");
        var malformed = "[{\"path\":\"../outside.md\",";
        File.WriteAllText(store.FileName, malformed);
        Check(Blocked(() => Rows(copy)) && Blocked(() => Save(copy, "create", Mark("第二段"), source)) &&
            File.ReadAllText(store.FileName) == malformed, "corrupt annotation data is never silently replaced");
        using (var large = File.Create(store.FileName)) large.SetLength(64 * 1024 * 1024 + 1);
        Check(Blocked(() => Rows(copy)) && !Directory.GetFiles(Path.GetDirectoryName(store.FileName)!, "*.tmp").Any(),
            "oversized annotation file rejected before parsing; no staging files left behind");
    }

    public static void Run(string temp)
    {
        RunAnnotations(temp);
        var root = Directory.CreateDirectory(Path.Combine(temp, "中文 # 100%")).FullName;
        void Write(string name, string body, Encoding? encoding = null) =>
            File.WriteAllText(Path.Combine(root, name), body, encoding ?? new UTF8Encoding(false));
        string text = "一棵树 · 跨平台笔记";
        foreach (string folder in new[] { "ASSETS", "书.资产", "中文.assets", ".git", ".assets/示意图", "父目录/.asset", ".assets/.secret", "父目录/子目录" })
            Directory.CreateDirectory(Path.Combine(root, folder));
        Write("文 稿 #1%.md", text, Encoding.UTF8);
        Write("ASSETS/隐藏.md", text);
        Write("ASSETS/封面.svg", "<svg/>");
        Write("中文.assets/隐藏.html", text);
        Write(".git/隐藏.md", text);
        Write(".git/photo.png", text);
        Write(".assets/示意图/插图.png", text);
        Write("父目录/.asset/test.SVG", text);
        Write(".assets/hidden.md", text);
        Write(".assets/site.js", text);
        Write(".assets/示意图/演示页.html", text);
        Write(".assets/.private.png", text);
        Write(".assets/.secret/test.png", text);
        File.SetAttributes(Path.Combine(root, ".assets"), FileAttributes.Hidden);
        Write("书.资产/第二篇.HTML", text, Encoding.BigEndianUnicode);
        Write("父目录/子目录/书签.mkd", text, Encoding.Unicode);
        Write("中文.markdown", text, Encoding.GetEncoding(54936));
        Write("隐藏.md", text);
        File.SetAttributes(Path.Combine(root, "隐藏.md"), FileAttributes.Hidden);
        Write("杂项.txt", text);
        var library = new NoteLibrary(root);
        Check(library.List(NoteLibrary.Defaults).Count == 4, "tree, default filters, hidden files and case");
        Check(library.List(new[] { "中文.*", "书*产", "*目录", "asse*ts" }).Count == 2, "wildcard filters");
        var visible = new HashSet<string>(library.List(NoteLibrary.Defaults));
        var match = JObject.FromObject(TextSearch.Search(library, visible, new[] { "文 稿 #1%.md", "ASSETS/隐藏.md", "书.资产/第二篇.HTML" }, "跨平台"));
        var hits = (JArray)match["hits"]!;
        Check(hits.Count == 1 && (string?)hits[0]["path"] == "文 稿 #1%.md" && (string?)hits[0]["match"] == "跨平台",
            "body search returns a snippet and omits excluded folders and HTML");
        Check(Blocked(() => TextSearch.Search(library, visible, new string[49], "test")), "bounded search batches");
        Check(library.Read("文 稿 #1%.md") == text, "Unicode name, space, percent, hash and UTF-8 BOM");
        Check(library.Read("父目录/子目录/书签.mkd") == text && library.Read("书.资产/第二篇.HTML") == text,
            "UTF-16 big/little endian and nested files");
        Check(library.Read("中文.markdown") == text, "GB18030");
        Check(library.Bytes("ASSETS/封面.svg", 100, false).Length == 6, "images from filtered folder");
        Check(library.Bytes(".assets/示意图/插图.png", 100, false).Length > 0 &&
            library.Bytes("父目录/.asset/test.SVG", 100, false).Length > 0 &&
            !library.List(Array.Empty<string>()).Contains(".assets/hidden.md"), "images from hidden attachment folders");
        const string embedded = ".assets/示意图/演示页.html";
        Check(library.Read(embedded, htmlAttachment: true) == text &&
            Blocked(() => library.Read(embedded)) &&
            Blocked(() => library.Read(".assets/hidden.md", htmlAttachment: true)) &&
            !NoteLibrary.AllowsPath(new[] { ".git", "hidden.html" }, false, htmlAttachment: true) &&
            !NoteLibrary.AllowsPath(new[] { ".assets", "..", "other.html" }, false, htmlAttachment: true),
            "only explicit HTML demos can use attachment access");
        foreach (string invalid in new[] { ".assets/hidden.md", ".assets/site.js", ".assets/.secret/test.png",
            ".assets/.private.png", ".git/photo.png", ".assets/../ASSETS/封面.svg", "./ASSETS/封面.svg" })
            Check(Blocked(() => library.Bytes(invalid, 100, false)), "reject resource " + invalid);
        foreach (string invalid in new[] { ".assets/hidden.md", "../outside.md", @"..\outside.md", ".git/隐藏.md", "隐藏.md",
            "杂项.txt", @"C:\文 稿 #1%.md", "文 稿 #1%.md:extra.md", "NUL.md", "//file.md" })
            Check(Blocked(() => library.Read(invalid)), "reject " + invalid);
        using (var large = File.Create(Path.Combine(root, "大文件.md"))) large.SetLength(16 * 1024 * 1024 + 1);
        Check(Blocked(() => library.Read("大文件.md")), "size limit before reading");

        string target = Directory.CreateDirectory(Path.Combine(temp, "outside")).FullName;
        File.WriteAllText(Path.Combine(target, "outside.md"), "outside");
        string junction = Path.Combine(root, "link");
        using (var proc = Process.Start(new ProcessStartInfo(
            Path.Combine(Environment.SystemDirectory, "cmd.exe"),
            "/d /c mklink /J \"" + junction + "\" \"" + target + "\"") { UseShellExecute = false }))
        {
            proc.WaitForExit();
            Check(proc.ExitCode == 0 && Blocked(() => library.Read("link/outside.md"))
                && !library.List(NoteLibrary.Defaults).Any(x => x.StartsWith("link/")), "skip directory junction");
        }
        Directory.Delete(junction);
        string many = Directory.CreateDirectory(Path.Combine(temp, "many")).FullName;
        for (int i = 0; i < 10000; i++) File.WriteAllText(Path.Combine(many, i + ".md"), "");
        var watch = Stopwatch.StartNew();
        Check(new NoteLibrary(many).List(NoteLibrary.Defaults).Count == 10000,
            "index 10,000 notes in " + watch.ElapsedMilliseconds + " ms");
    }
}
