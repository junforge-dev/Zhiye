using System;
using System.Diagnostics;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using System.IO;
using System.Linq;
using System.Text;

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

    public static void Run(string temp)
    {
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
