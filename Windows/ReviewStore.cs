using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Zhiye;

// One private list per Windows profile, independent of the open folder. A note
// reference is only a library digest and a relative name, never a file to open.
internal sealed class ReviewStore
{
    private const int Limit = 16 * 1024 * 1024;
    private const string Invalid = "复习数据格式异常，已保留本机文件。";
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static readonly string[] Fields = {
        "id", "title", "created", "due", "step", "last", "rating", "past",
        "deferred", "paused", "questions", "link", "maintenance"
    };
    private static readonly char[] Breaks = { '\0', '\r', '\n', '\u0085', '\u2028', '\u2029' };
    internal readonly string Folder;
    internal string FileName => Path.Combine(Folder, "topics.json");

    internal ReviewStore(string data) => Folder = Path.Combine(data, "Review");

    private static void Require(bool valid)
    {
        if (!valid) throw new IOException(Invalid);
    }

    private static string Text(JToken? value) =>
        value?.Type == JTokenType.String ? (string)value! : throw new IOException(Invalid);

    private static void Line(JToken? value, int limit)
    {
        var text = Text(value);
        Require(!string.IsNullOrWhiteSpace(text) && text.IndexOfAny(Breaks) < 0 &&
            text.Length <= limit * 2 && text.Count(c => !char.IsLowSurrogate(c)) <= limit);
    }

    private static long Number(JToken? value) =>
        value?.Type == JTokenType.Integer && long.TryParse(value.ToString(), out var n)
            ? n : throw new IOException(Invalid);

    private static Guid Id(JToken? value) => Guid.TryParseExact(Text(value), "D", out var id)
        ? id : throw new IOException(Invalid);

    private static DateTime Date(JToken? value) =>
        DateTime.TryParseExact(Text(value), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)
            ? day : throw new IOException(Invalid);

    private static bool Rated(JToken? value) => Text(value) is "again" or "uncertain" or "clear";

    private static void ValidateItem(JObject item, HashSet<Guid> ids)
    {
        Require(item.Properties().All(p => Fields.Contains(p.Name)) && ids.Add(Id(item["id"])));
        Line(item["title"], 240);
        Require(Number(item["created"]) >= 0 && Number(item["step"]) is >= 0 and <= 5 &&
            item["paused"]?.Type == JTokenType.Boolean);
        Date(item["due"]);
        if (item["deferred"] != null) Date(item["deferred"]);
        if (item["maintenance"] is JToken maintenance)
            Require(maintenance.Type == JTokenType.Boolean && (!(bool)maintenance ||
                (Number(item["step"]) == 5 && Text(item["rating"]) == "clear")));
        if (item["questions"] is JToken questions)
        {
            Require(questions is JArray q && q.Count <= 50);
            foreach (var question in questions) Line(question, 500);
        }
        if (item["link"] is JToken link)
        {
            Require(link is JObject value && value.Count == 2);
            string library = Text(link["library"]), path = Text(link["path"]);
            Require(library.Length == 64 && library.All(c => c is >= 'a' and <= 'f' or >= '0' and <= '9')
                && Utf8.GetByteCount(path) <= 4096 && NoteLibrary.AllowsPath(path.Split('/'), false)
                && NoteLibrary.Notes.Contains(Path.GetExtension(path)));
        }
        if (item["last"] == null)
        {
            Require(item["rating"] == null && item["past"] == null);
            return;
        }
        Require(Rated(item["rating"]));
        var days = new HashSet<DateTime> { Date(item["last"]) };
        if (item["past"] is JToken past)
        {
            Require(past is JArray history && history.Count < 90);
            foreach (var entry in past)
                Require(entry is JObject e && e.Count == 2 && Rated(e["rating"]) && days.Add(Date(e["day"])));
        }
    }

    internal static JObject Validate(string raw)
    {
        try
        {
            Require(raw.Length <= Limit && Utf8.GetByteCount(raw) <= Limit);
            var state = AnnotationStore.ParseObject(raw);
            Require(state.Count == 4 && Number(state["version"]) == 1);
            Id(state["revision"]);
            if (state["reminder"] is not JObject reminder || state["items"] is not JArray items)
                throw new IOException(Invalid);
            Require(reminder.Count == 2 && reminder["enabled"]?.Type == JTokenType.Boolean &&
                DateTime.TryParseExact(Text(reminder["time"]), "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _));
            var ids = new HashSet<Guid>();
            foreach (var item in items)
            {
                if (item is not JObject topic) throw new IOException(Invalid);
                ValidateItem(topic, ids);
            }
            return state;
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException or OverflowException)
        { throw new IOException(Invalid); }
    }

    internal JObject Load()
    {
        try
        {
            using var input = new FileStream(FileName, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            Require(input.Length <= Limit);
            using var reader = new StreamReader(input, Utf8, false);
            return Validate(reader.ReadToEnd());
        }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            return JObject.FromObject(new {
                version = 1, revision = "", items = Array.Empty<object>(),
                reminder = new { enabled = false, time = "20:30" }
            });
        }
        catch (DecoderFallbackException) { throw new IOException(Invalid); }
    }

    // A second process can read the last committed file but cannot overwrite
    // changes made since it loaded that revision.
    internal FileStream Lock(string name)
    {
        Directory.CreateDirectory(Folder);
        for (int retry = 0; ; retry++)
        {
            try { return new FileStream(Path.Combine(Folder, name + ".lock"),
                FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
            catch (IOException) when (retry < 40) { Thread.Sleep(25); }
        }
    }

    internal JObject Save(string raw, string replacing)
    {
        var next = Validate(raw);
        Require(Text(next["revision"]) != replacing);
        var bytes = Utf8.GetBytes(next.ToString(Formatting.None));
        Require(bytes.Length <= Limit);
        using var writer = Lock("write");
        if (Text(Load()["revision"]) != replacing) throw new IOException("reviewConflict");
        string temp = FileName + "." + Guid.NewGuid().ToString("N");
        try
        {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush(true);
            }
            if (replacing.Length == 0) File.Move(temp, FileName);
            else File.Replace(temp, FileName, null);
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
        return next;
    }
}
