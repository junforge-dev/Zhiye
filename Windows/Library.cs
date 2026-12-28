using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace Zhiye;

internal sealed class NoteLibrary
{
    public static readonly string[] Defaults = { "asset", "assets", "*.assets", "*.asset", "node_modules" };
    public static readonly HashSet<string> Notes = new(StringComparer.OrdinalIgnoreCase)
        { ".md", ".markdown", ".mkd", ".mdown", ".htm", ".html" };
    public static bool IsHtml(string path) =>
        path.EndsWith(".htm", StringComparison.OrdinalIgnoreCase) ||
        path.EndsWith(".html", StringComparison.OrdinalIgnoreCase);
    public readonly string Id = Guid.NewGuid().ToString("N");
    public readonly string Root;
    public readonly bool Demo;
    public string Origin => "https://" + Id + ".notes.zhiye.invalid";
    public string Name => Demo ? "示例笔记" : new DirectoryInfo(Root).Name;
    private const FileAttributes Skip = FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint;
    private static readonly char[] BadChars = Path.GetInvalidFileNameChars();
    private static readonly Regex Device = new(
        @"^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$) *(?:\.|$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public NoteLibrary(string root, bool demo = false)
    {
        Demo = demo;
        Root = Path.GetFullPath(root).TrimEnd('\\') + "\\";
        if (Root.StartsWith(@"\\?\") || Root.StartsWith(@"\\.\"))
            throw new IOException("请选择普通的笔记文件夹。");
    }

    private static bool SafeName(string part) =>
        part.Length > 0 && part[0] != '.' && !part.EndsWith(" ", StringComparison.Ordinal) &&
        !part.EndsWith(".", StringComparison.Ordinal) && part.IndexOfAny(BadChars) < 0 && !Device.IsMatch(part);

    // Only '*' is a wildcard. No regex backtracking for user-defined rules.
    internal static bool Matches(string name, string pattern)
    {
        int n = 0, p = 0, star = -1, resume = 0;
        while (n < name.Length)
        {
            if (p < pattern.Length && pattern[p] == '*') { star = p++; resume = n; }
            else if (p < pattern.Length && char.ToUpperInvariant(name[n]) == char.ToUpperInvariant(pattern[p]))
            { p++; n++; }
            else if (star >= 0) { p = star + 1; n = ++resume; }
            else return false;
        }
        while (p < pattern.Length && pattern[p] == '*') p++;
        return p == pattern.Length;
    }

    private void CheckRoot()
    {
        var attr = File.GetAttributes(Root);
        if ((attr & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
            throw new IOException("请直接选择笔记所在的文件夹，不使用目录联接或符号链接。");
    }

    public List<string> List(string[] filters)
    {
        CheckRoot();
        var output = new List<string>();
        var stack = new Stack<string>();
        stack.Push("");
        while (stack.Count > 0)
        {
            var prefix = stack.Pop();
            try
            {
                var folder = new DirectoryInfo(Path.Combine(Root, prefix));
                if ((folder.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                foreach (var item in folder.EnumerateFileSystemInfos())
                {
                    if ((item.Attributes & Skip) != 0 || !SafeName(item.Name)) continue;
                    if ((item.Attributes & FileAttributes.Directory) != 0)
                    {
                        if (!Array.Exists(filters, rule => Matches(item.Name, rule)))
                            stack.Push(prefix + item.Name + "/");
                    }
                    else if (Notes.Contains(item.Extension)) output.Add(prefix + item.Name);
                }
            }
            catch (Exception e) when (prefix.Length > 0 && (e is UnauthorizedAccessException || e is IOException))
            { /* A single inaccessible subfolder should not hide its siblings. */ }
        }
        return output;
    }

    // Only image requests and explicit HTML demos can enter .assets/.asset.
    // Neither mode exposes arbitrary hidden folders, scripts or notes.
    internal static bool AllowsPath(string[] parts, bool resource, bool htmlAttachment = false)
    {
        if (parts.Length == 0 || !SafeName(parts[parts.Length - 1])) return false;
        var name = parts[parts.Length - 1];
        if (htmlAttachment && !IsHtml(name)) return false;
        bool attachment = htmlAttachment || (resource && Resources.IsImage(Path.GetExtension(name)));
        for (int i = 0; i < parts.Length - 1; i++)
        {
            if (attachment && (parts[i].Equals(".assets", StringComparison.OrdinalIgnoreCase) ||
                          parts[i].Equals(".asset", StringComparison.OrdinalIgnoreCase))) continue;
            if (!SafeName(parts[i])) return false;
        }
        return true;
    }

    public string Resolve(string path, bool noteOnly = true, bool htmlAttachment = false)
    {
        string[] parts = path.Split('/');
        if (!AllowsPath(parts, !noteOnly, htmlAttachment) || (noteOnly && !Notes.Contains(Path.GetExtension(path))))
            throw new IOException("只能打开所选文件夹内的笔记。");
        CheckRoot();
        var full = Root;
        for (int i = 0; i < parts.Length; ++i)
        {
            full = Path.Combine(full, parts[i]);
            var attr = File.GetAttributes(full);
            // A dot attachment directory can also carry the Windows Hidden flag.
            var forbidden = parts[i][0] == '.' ? Skip & ~FileAttributes.Hidden : Skip;
            if ((attr & forbidden) != 0 || ((attr & FileAttributes.Directory) != 0) != (i < parts.Length - 1))
                throw new IOException("无法读取隐藏文件、目录联接或符号链接。");
        }
        return full;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder buffer, uint size, uint flags);

    // Check the opened handle too. Editors can replace a directory between the
    // attribute checks and opening the file. Never follow such a change outside.
    public byte[] Bytes(string path, int limit, bool noteOnly, bool htmlAttachment = false)
    {
        var full = Resolve(path, noteOnly, htmlAttachment);
        using var stream = new FileStream(full, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete, 65536, FileOptions.SequentialScan);
        var actual = new StringBuilder(Math.Max(512, full.Length + 16));
        uint count = GetFinalPathNameByHandle(stream.SafeFileHandle, actual, (uint)actual.Capacity, 0);
        string expected = full.StartsWith(@"\\") ? @"\\?\UNC\" + full.Substring(2) : @"\\?\" + full;
        if (count == 0 || count >= actual.Capacity || !actual.ToString().Equals(expected, StringComparison.OrdinalIgnoreCase))
            throw new IOException("文件位置已更改，请重新选择笔记文件夹。");
        long length = stream.Length;
        if (length > limit * 1024L * 1024)
            throw new IOException($"文件超过 {limit} MB，请用外部应用打开。");
        var data = new byte[(int)length];
        for (int offset = 0; offset < data.Length;)
        {
            int n = stream.Read(data, offset, data.Length - offset);
            if (n == 0) throw new IOException("文件正在更新，请稍后刷新。");
            offset += n;
        }
        return data;
    }

    public string Read(string path, bool htmlAttachment = false)
    {
        var data = Bytes(path, IsHtml(path) ? 64 : 16, true, htmlAttachment);
        if (data.Length >= 2 && data[0] == 255 && data[1] == 254)
            return Encoding.Unicode.GetString(data, 2, data.Length - 2);
        if (data.Length >= 2 && data[0] == 254 && data[1] == 255)
            return Encoding.BigEndianUnicode.GetString(data, 2, data.Length - 2);
        int start = data.Length >= 3 && data[0] == 239 && data[1] == 187 && data[2] == 191 ? 3 : 0;
        try { return new UTF8Encoding(false, true).GetString(data, start, data.Length - start); }
        catch (DecoderFallbackException)
        {
            return Encoding.GetEncoding(54936, EncoderFallback.ExceptionFallback,
                DecoderFallback.ExceptionFallback).GetString(data);
        }
    }
}
