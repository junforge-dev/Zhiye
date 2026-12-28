using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Zhiye;

// Only immutable, committed rows enter memory history. In particular neither
// a snapshot of the Markdown nor a JObject parent pointing at it is retained.
internal sealed class AnnotationStore
{
    private const int FileLimit = 64 * 1024 * 1024;
    private const int MarkLimit = 32768;
    private const int HistoryLimit = 32 * 1024 * 1024;
    private const int CacheLimit = 32 * 1024 * 1024;
    private const int CacheRows = 16384;
    private const string Invalid = "无法确定标注位置，请刷新后重新选择文字。";
    private const string Conflict = "这条标注已变更，请刷新后重试。";
    private const string Corrupt = "本机标注库无法读取或格式有误，已保留原文件。";
    private const string TooLarge = "本机标注库已达容量上限，请缩短选区或整理已有标注。";
    private static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    private static readonly Regex Key = new(@"\Azy-[0-9a-f]{32}\z", RegexOptions.CultureInvariant);
    private static readonly Regex Range = new(@"\Ar/[0-9a-z]{1,7}-[0-9a-z]{1,7}/[0-9]{1,9}(?:/d)?\z", RegexOptions.CultureInvariant);
    private static readonly JsonLoadSettings Strict = new() { DuplicatePropertyNameHandling = DuplicatePropertyNameHandling.Error };
    private readonly NoteLibrary library;
    private readonly string directory;
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly List<Change> past = new(), future = new();
    private Dictionary<string, Row>? cached;
    private byte[]? cacheVersion;
    internal string FileName { get; }

    internal AnnotationStore(string data, NoteLibrary library)
    {
        this.library = library;
        directory = Path.Combine(data, "Annotations");
        using var hash = SHA256.Create();
        var key = BitConverter.ToString(hash.ComputeHash(Utf8.GetBytes(library.Root.ToUpperInvariant()))).Replace("-", "");
        FileName = Path.Combine(directory, key + ".v1.json");
    }

    private sealed class Row
    {
        internal readonly string Path, Id, Revision, Item;
        // Account for the UTF-16 strings and a conservative per-row allowance
        // for object headers, references, dictionary buckets and alignment.
        internal long Cost => 2L * (Path.Length + Item.Length + Id.Length + Revision.Length) + 256;
        internal Row(string path, JObject mark)
        {
            Validate(mark);
            Path = path;
            Id = Text(mark, "id");
            Revision = Text(mark, "revision");
            if (Revision.Length == 0) throw new IOException(Corrupt);
            Item = mark.ToString(Formatting.None);
        }
        internal static bool Same(Row? a, Row? b) =>
            a == null ? b == null : b != null && a.Path == b.Path && a.Id == b.Id && a.Revision == b.Revision;
    }

    private sealed class Change
    {
        internal readonly string Scope, Id;
        internal readonly Row? Prior;
        internal Row? After;
        internal long Cost => (Prior?.Cost ?? 0) + (After?.Cost ?? 0);
        internal Change(string scope, string id, Row? prior, Row? after)
        { Scope = scope; Id = id; Prior = prior; After = after; }
    }

    private static string Text(JObject value, string key) => value[key]?.Type == JTokenType.String
        ? (string)value[key]! : throw new IOException(Invalid);

    // Preserve date-like excerpts verbatim. Json.NET normally converts ISO
    // timestamps into DateTime values, changing both their type and spelling.
    internal static JObject ParseObject(string raw)
    {
        using var reader = new JsonTextReader(new StringReader(raw)) { DateParseHandling = DateParseHandling.None, MaxDepth = 32 };
        var value = JObject.Load(reader, Strict);
        if (reader.Read()) throw new JsonReaderException();
        return value;
    }

    private static void Validate(JObject item)
    {
        var style = Text(item, "style");
        var note = Text(item, "note");
        var quote = Text(item, "quote");
        var original = Text(item, "original");
        if (item.Count != 11 || !Key.IsMatch(Text(item, "id")) ||
            style is not ("highlight" or "underline" or "wave" or "comment") ||
            (style == "comment" && string.IsNullOrWhiteSpace(note)) ||
            note.Length > 8192 || note.IndexOf('\0') >= 0 ||
            item["manual"]?.Type != JTokenType.Boolean || (bool?)item["manual"] != true ||
            !Range.IsMatch(Text(item, "location")) ||
            original.Length == 0 || quote.Length == 0 ||
            original.Length > 16 * 1024 * 1024 || quote.Length > 16 * 1024 * 1024 ||
            Text(item, "prefix").Length > 128 || Text(item, "suffix").Length > 128 ||
            Text(item, "section").Length > 256 || Utf8.GetByteCount(Text(item, "revision")) > 64)
            throw new IOException("请检查选中文字和批注的长度或格式。");
    }

    private static bool ValidPath(string path) => path.Length <= 4096 && Utf8.GetByteCount(path) <= 4096 &&
        NoteLibrary.AllowsPath(path.Split('/'), false) && NoteLibrary.Notes.Contains(Path.GetExtension(path)) &&
        !NoteLibrary.IsHtml(path);

    // Recovery is explicit. A filter, access error, hidden ancestor or
    // junction must never be mistaken for a missing note.
    private bool Missing(string old, string destination)
    {
        if (old == destination || !ValidPath(old)) return false;
        bool caseChange = old.Equals(destination, StringComparison.OrdinalIgnoreCase);
        var full = library.Root;
        try
        {
            var parts = old.Split('/');
            for (int i = 0; i < parts.Length; i++)
            {
                var parent = full;
                full = Path.Combine(parent, parts[i]);
                var attributes = File.GetAttributes(full);
                if ((attributes & (FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint)) != 0 ||
                    attributes.HasFlag(FileAttributes.Directory) != (i < parts.Length - 1)) return false;
                if (caseChange && !Directory.EnumerateFileSystemEntries(parent, parts[i])
                    .Any(entry => Path.GetFileName(entry) == parts[i])) return true;
            }
        }
        catch (FileNotFoundException) { return true; }
        catch (DirectoryNotFoundException) { return true; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
        return false;
    }

    internal async Task<object> Handle(JObject request, HashSet<string> visible)
    {
        var path = Text(request, "path");
        if (Text(request, "id") != library.Id || !visible.Contains(path) || !ValidPath(path))
            throw new IOException("请选择当前笔记库里的 Markdown 笔记。");
        await gate.WaitAsync().ConfigureAwait(false);
        try
        {
            return await Task.Run(() => Run(path, request)).ConfigureAwait(false);
        }
        catch (JsonException) { throw new IOException("标注格式有误，请刷新后重试。"); }
        finally { gate.Release(); }
    }

    private object Run(string path, JObject request)
    {
        library.Resolve(path);
        switch (Text(request, "action"))
        {
            case "annotationLoad":
                return Read().Values.Where(r => r.Path == path).Select(r => r.Item).ToArray();
            case "annotationPending":
                return Read().Values.GroupBy(r => r.Path).Where(group => Missing(group.Key, path))
                    .SelectMany(group => group).Select(r => new { path = r.Path, item = r.Item }).ToArray();
            case "annotationHistory":
                var mode = request["mode"] == null ? "state" : Text(request, "mode");
                if (mode is "undo" or "redo") Step(path, mode == "redo");
                else if (mode != "state") throw new IOException(Invalid);
                return new { undo = past.Any(c => c.Scope == path), redo = future.Any(c => c.Scope == path) };
            case "annotationSave": return Save(path, request);
            default: throw new IOException(Invalid);
        }
    }

    private string Save(string path, JObject request)
    {
        var mode = Text(request, "mode");
        if (mode is not ("create" or "edit" or "remove" or "relink") ||
            request["start"] != null || request["end"] != null) throw new IOException(Invalid);
        string raw = Text(request, "item");
        if (raw.Length > FileLimit) throw new IOException(TooLarge);
        var input = ParseObject(raw);
        Validate(input);
        var id = Text(input, "id");
        var revision = Text(input, "revision");
        var from = request["from"] == null ? null : Text(request, "from");
        using var writer = Lock();
        var rows = Read(out var version);
        rows.TryGetValue(id, out var old);
        if (mode == "create")
        {
            if (old != null) throw new IOException(Conflict);
            if (revision.Length != 0 || from != null || Text(input, "original") != Text(input, "quote"))
                throw new IOException(Invalid);
        }
        else
        {
            if (old == null || old.Revision != revision) throw new IOException(Conflict);
            if (old.Path == path ? from != null :
                mode is not ("relink" or "remove") || old.Path != from || !Missing(old.Path, path))
                throw new IOException(Conflict);
        }

        Row? next = null;
        if (mode == "remove") rows.Remove(id);
        else
        {
            var mark = old == null ? input : ParseObject(old.Item);
            if (mode == "edit")
            {
                mark["style"] = input["style"];
                mark["note"] = input["note"];
            }
            if (mode == "relink")
                foreach (var field in new[] { "quote", "prefix", "suffix", "section", "location" })
                    mark[field] = input[field];
            mark["revision"] = Guid.NewGuid().ToString("D");
            next = rows[id] = new Row(path, mark);
        }
        // Check against the same decoded source that was sent to the renderer.
        // Never persist this string and never open the Markdown for writing.
        Write(rows, version, () =>
        {
            if (from != null && !Missing(from, path)) throw new IOException(Conflict);
            if (mode is "create" or "relink")
            {
                if (library.Read(path) != Text(request, "source"))
                    throw new IOException("笔记已在别处修改，请刷新后重新选择文字。");
            }
            else library.Resolve(path);
        });
        Record(new Change(path, id, old, next));
        return (next ?? old!).Item;
    }

    private void Record(Change change)
    {
        future.RemoveAll(c => c.Scope == change.Scope);
        past.Add(change);
        long bytes = past.Sum(c => c.Cost) + future.Sum(c => c.Cost);
        while (past.Count + future.Count > 1 && (past.Count + future.Count > 100 || bytes > HistoryLimit))
        {
            var oldest = past.Count > 1 ? past : future;
            bytes -= oldest[0].Cost;
            oldest.RemoveAt(0);
        }
    }

    private void Step(string path, bool redo)
    {
        var source = redo ? future : past;
        var target = redo ? past : future;
        int index = source.FindLastIndex(c => c.Scope == path);
        if (index < 0) return;
        var change = source[index];
        using var writer = Lock();
        var rows = Read(out var version);
        rows.TryGetValue(change.Id, out var live);
        if (!Row.Same(live, change.After)) throw new IOException(Conflict);
        Row? restored = null;
        if (change.Prior == null) rows.Remove(change.Id);
        else
        {
            var previous = change.Prior;
            if (previous.Path != path && !Missing(previous.Path, path)) throw new IOException(Conflict);
            var item = ParseObject(previous.Item);
            item["revision"] = Guid.NewGuid().ToString("D");
            restored = rows[change.Id] = new Row(previous.Path, item);
        }
        Write(rows, version, () =>
        {
            library.Resolve(path);
            if (restored != null && restored.Path != path && !Missing(restored.Path, path))
                throw new IOException(Conflict);
        });
        source.RemoveAt(index);
        // A restored row has a new revision. Advance just its predecessor
        // on this branch, without blessing edits made by another window.
        var prior = source.FindLast(c => c.Scope == path && c.Id == change.Id);
        if (prior != null && change.Prior != null && Row.Same(prior.After, change.Prior))
            prior.After = restored;
        target.Add(new Change(path, change.Id, live, restored));
    }

    private static bool Exists(string path, bool folder = false)
    {
        try
        {
            var attributes = File.GetAttributes(path);
            if ((attributes & FileAttributes.ReparsePoint) != 0 || attributes.HasFlag(FileAttributes.Directory) != folder)
                throw new IOException(Corrupt);
            return true;
        }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
    }

    // One small lock per library, across independent processes. Re-read
    // under the lock on every write so an old window cannot lose other rows.
    private FileStream Lock()
    {
        if (!Exists(directory, true)) Directory.CreateDirectory(directory);
        if (!Exists(directory, true)) throw new IOException(Corrupt);
        string file = FileName + ".lock";
        Exists(file);
        var clock = Stopwatch.StartNew();
        while (true)
        {
            try { return new FileStream(file, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
            catch (IOException) when (File.Exists(file))
            {
                if (clock.ElapsedMilliseconds >= 3000) throw new IOException("本机标注库正在使用中，请稍后重试。");
                Thread.Sleep(25);
            }
        }
    }

    private static byte[] Fingerprint(FileStream file)
    {
        if (file.Length > FileLimit) throw new IOException(TooLarge);
        file.Position = 0;
        using var hash = SHA256.Create();
        return hash.ComputeHash(file);
    }

    // Never trust a timestamp alone. Cache just one validated snapshot and
    // share immutable rows with history, copying the index only for edits.
    private void Remember(Dictionary<string, Row> rows, byte[] version)
    {
        cached = rows.Count <= CacheRows && rows.Values.Sum(r => r.Cost) <= CacheLimit ? rows : null;
        cacheVersion = cached == null ? null : version;
    }

    private Dictionary<string, Row> Read() => Read(out _, editing: false);
    private Dictionary<string, Row> Read(out byte[]? version, bool editing = true)
    {
        version = null;
        var rows = new Dictionary<string, Row>(StringComparer.Ordinal);
        if (!Exists(directory, true) || !Exists(FileName))
        {
            cacheVersion = null; cached = null;
            return rows;
        }
        using var file = new FileStream(FileName, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        version = Fingerprint(file);
        if (cached != null && cacheVersion != null && cacheVersion.SequenceEqual(version))
            return editing ? new Dictionary<string, Row>(cached, StringComparer.Ordinal) : cached;
        cacheVersion = null; cached = null;
        file.Position = 0;
        using var text = new StreamReader(file, Utf8, false);
        using var reader = new JsonTextReader(text) { DateParseHandling = DateParseHandling.None, MaxDepth = 5 };
        try
        {
            if (!reader.Read() || reader.TokenType != JsonToken.StartArray) throw new IOException(Corrupt);
            while (reader.Read() && reader.TokenType == JsonToken.StartObject)
            {
                var entry = JObject.Load(reader, Strict);
                var path = Text(entry, "path");
                if (entry.Count != 2 || !ValidPath(path) || entry["item"] is not JObject mark)
                    throw new IOException(Corrupt);
                var row = new Row(path, mark);
                if (rows.ContainsKey(row.Id) || rows.Count >= MarkLimit) throw new IOException(Corrupt);
                rows.Add(row.Id, row);
            }
            if (reader.TokenType != JsonToken.EndArray || reader.Read()) throw new IOException(Corrupt);
            if (!editing) Remember(rows, version);
            return rows;
        }
        catch (Exception e) when (e is JsonException or DecoderFallbackException) { throw new IOException(Corrupt); }
    }

    private void Write(Dictionary<string, Row> rows, byte[]? version, Action recheck)
    {
        if (rows.Count > MarkLimit) throw new IOException(TooLarge);
        var temp = FileName + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            byte[] updated;
            using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
            using (var text = new StreamWriter(file, Utf8))
            using (var writer = new JsonTextWriter(text))
            {
                writer.WriteStartArray();
                foreach (var row in rows.Values)
                {
                    writer.WriteStartObject();
                    writer.WritePropertyName("path"); writer.WriteValue(row.Path);
                    writer.WritePropertyName("item"); writer.WriteRawValue(row.Item);
                    writer.WriteEndObject();
                    if (file.Position > FileLimit) throw new IOException(TooLarge);
                }
                writer.WriteEndArray();
                writer.Flush();
                if (file.Length > FileLimit) throw new IOException(TooLarge);
                file.Flush(true);
                updated = Fingerprint(file);
            }
            if (Exists(FileName))
            {
                using var previous = new FileStream(FileName, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
                if (version == null || !Fingerprint(previous).SequenceEqual(version)) throw new IOException(Conflict);
            }
            else if (version != null) throw new IOException(Conflict);
            recheck();
            if (version != null) File.Replace(temp, FileName, null);
            else File.Move(temp, FileName);
            Remember(rows, updated);
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }
}
