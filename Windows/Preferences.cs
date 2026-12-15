using System;
using System.IO;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Zhiye;

internal sealed class Preferences
{
    public string Folder = "";
    public string Last = "";
    public string[] Filters = NoteLibrary.Defaults;
    public JObject Layout = new();
    public JObject Style = new();

    // Keep files opened with Typora away from the installer-owned application
    // directory. Upgrades and uninstall must never overwrite an edited example.
    public static string Examples(string data)
    {
        string target = Path.Combine(data, "示例笔记");
        if (Directory.Exists(target)) return target;
        string stage = target + "." + Guid.NewGuid().ToString("N");
        void Copy(DirectoryInfo source, string dest)
        {
            Directory.CreateDirectory(dest);
            foreach (var entry in source.EnumerateFileSystemInfos())
            {
                if ((entry.Attributes & (FileAttributes.Hidden | FileAttributes.ReparsePoint)) != 0 ||
                    entry.Name.StartsWith(".", StringComparison.Ordinal)) continue;
                string path = Path.Combine(dest, entry.Name);
                if (entry is DirectoryInfo sub) Copy(sub, path);
                else File.Copy(entry.FullName, path);
            }
        }
        try
        {
            Copy(new DirectoryInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "examples")), stage);
            Directory.Move(stage, target);
        }
        catch (IOException) when (Directory.Exists(target)) { /* Concurrent first launch. */ }
        finally { if (Directory.Exists(stage)) Directory.Delete(stage, true); }
        return target;
    }

    public static Preferences Load(string directory)
    {
        try
        {
            var file = Path.Combine(directory, "preferences.json");
            if (File.Exists(file))
            {
                var value = JsonConvert.DeserializeObject<Preferences>(File.ReadAllText(file),
                    new JsonSerializerSettings { NullValueHandling = NullValueHandling.Ignore });
                if (value != null && (value.Folder.Length == 0 || Path.IsPathRooted(value.Folder)) &&
                    Array.TrueForAll(value.Filters, f => f != null)) return value;
            }
        }
        catch (Exception e) when (e is JsonException || e is IOException || e is UnauthorizedAccessException || e is ArgumentException)
        { /* Open the built-in examples after a corrupt preference file. */ }
        return new Preferences();
    }

    public void Save(string directory)
    {
        string target = Path.Combine(directory, "preferences.json");
        string temp = target + "." + Guid.NewGuid().ToString("N");
        try
        {
            File.WriteAllText(temp, JsonConvert.SerializeObject(this), new UTF8Encoding(false));
            if (File.Exists(target)) File.Replace(temp, target, null);
            else File.Move(temp, target);
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }
}
