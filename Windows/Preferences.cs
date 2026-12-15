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
