using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Zhiye;

// A separate file per library keeps scroll-position saves small and never
// modifies notes. Serialize I/O across navigation and folder switches.
internal sealed class ReadingStore
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly string directory;
    private const int Limit = 1024 * 1024;

    public ReadingStore(string data) { directory = Path.Combine(data, "Reading"); }
    internal static string LibraryKey(NoteLibrary library)
    {
        using var hash = SHA256.Create();
        return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(library.Root.ToUpperInvariant()))).Replace("-", "");
    }

    private string FileName(NoteLibrary library) => Path.Combine(directory, LibraryKey(library) + ".json");

    public async Task<string> Load(NoteLibrary library)
    {
        await gate.WaitAsync();
        try
        {
            return await Task.Run(() =>
            {
                var file = FileName(library);
                return File.Exists(file) && new FileInfo(file).Length <= Limit ? File.ReadAllText(file) : "";
            });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return ""; }
        finally { gate.Release(); }
    }

    public async Task<bool> Save(NoteLibrary library, string state)
    {
        if (Encoding.UTF8.GetByteCount(state) > Limit) throw new IOException("阅读记录已达容量上限。");
        await gate.WaitAsync();
        try
        {
            await Task.Run(() =>
            {
                Directory.CreateDirectory(directory);
                string file = FileName(library), temp = file + "." + Guid.NewGuid().ToString("N");
                try
                {
                    File.WriteAllText(temp, state, new UTF8Encoding(false));
                    if (File.Exists(file)) File.Replace(temp, file, null);
                    else File.Move(temp, file);
                }
                finally { if (File.Exists(temp)) File.Delete(temp); }
            });
            return true;
        }
        finally { gate.Release(); }
    }
}

internal static class TextSearch
{
    public static object Search(NoteLibrary library, HashSet<string> visible, string[] paths, string query)
    {
        if (query.Length == 0 || query.Length > 128 || paths.Length > 48)
            throw new IOException("搜索词或查询范围过长。");
        var hits = new List<object>();
        int processed = 0, skipped = 0;
        var timer = Stopwatch.StartNew();
        foreach (var path in paths)
        {
            if (processed > 0 && timer.ElapsedMilliseconds >= 80) break;
            processed++;
            if (!visible.Contains(path) || NoteLibrary.IsHtml(path)) continue;
            try
            {
                string text = library.Read(path);
                int index = text.IndexOf(query, StringComparison.OrdinalIgnoreCase);
                if (index < 0) continue;
                int end = index + query.Length, left = Math.Max(index - 24, 0), right = Math.Min(text.Length, end + 56);
                if (left > 0 && char.IsLowSurrogate(text[left])) left--;
                if (right < text.Length && char.IsLowSurrogate(text[right])) right++;
                hits.Add(new { path, before = text.Substring(left, index - left), match = text.Substring(index, query.Length),
                    after = text.Substring(end, right - end) });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) { skipped++; }
        }
        return new { hits, processed, skipped };
    }
}
