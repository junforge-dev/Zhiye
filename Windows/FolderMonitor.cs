using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;

namespace Zhiye;

// A save from Typora or an AI editor may be a write, or a temporary file
// renamed over the original. Deliver one notification after the burst ends.
internal sealed class FolderMonitor : IDisposable
{
    private readonly HashSet<string> pending = new(StringComparer.OrdinalIgnoreCase);
    private readonly FileSystemWatcher source;
    private readonly Timer timer;
    private readonly Stopwatch burst = new();
    private bool refresh, overflow, disposed;
    private readonly Action<string[], bool, bool> publish;

    public FolderMonitor(string root, Action<string[], bool, bool> publish, Action<string, string> moved)
    {
        this.publish = publish;
        source = new FileSystemWatcher(root)
        {
            IncludeSubdirectories = true,
            InternalBufferSize = 32768,
            NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName |
                           NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.Attributes
        };
        timer = new Timer(Flush, null, Timeout.Infinite, Timeout.Infinite);
        source.Changed += (_, e) => Add(e.Name, false);
        source.Created += (_, e) => Add(e.Name, true);
        source.Deleted += (_, e) => Add(e.Name, true);
        source.Renamed += (_, e) =>
        {
            if (e.OldName != null && e.Name != null)
                moved(e.OldName.Replace('\\', '/'), e.Name.Replace('\\', '/'));
            Add(e.OldName, true);
            Add(e.Name, true);
        };
        source.Error += (_, _) => Add(null, true);
        try { source.EnableRaisingEvents = true; }
        catch { Dispose(); throw; }
    }

    private void Add(string? name, bool tree)
    {
        if (name != null)
        {
            name = name.Replace('\\', '/');
            if (name.StartsWith(".", StringComparison.Ordinal) || name.Contains("/."))
            {
                var parts = name.Split('/');
                if (!NoteLibrary.AllowsPath(parts, true) &&
                    !NoteLibrary.AllowsPath(parts, false, htmlAttachment: true)) return;
                tree = false;
            }
            string ext = Path.GetExtension(name);
            bool note = NoteLibrary.Notes.Contains(ext);
            // Ignore unrelated writes. Asset changes refresh only dependent pages.
            if (Resources.IsAsset(ext)) tree = false;
            else if (!note && (!tree || name.EndsWith("~", StringComparison.Ordinal) ||
                     ext.Equals(".tmp", StringComparison.OrdinalIgnoreCase))) return;
        }
        lock (pending)
        {
            if (disposed) return;
            if (name == null || pending.Count >= 1024) overflow = true;
            else if (!overflow) pending.Add(name);
            refresh |= tree;
            // A continuous stream of edits must not postpone refresh indefinitely.
            if (!burst.IsRunning) burst.Restart();
            timer.Change((int)Math.Max(0, Math.Min(280, 1200 - burst.ElapsedMilliseconds)), Timeout.Infinite);
        }
    }

    private void Flush(object state)
    {
        string[] paths;
        bool tree, full;
        lock (pending)
        {
            if (disposed || (!overflow && pending.Count == 0)) return;
            paths = new string[pending.Count];
            pending.CopyTo(paths);
            full = overflow;
            tree = refresh;
            refresh = overflow = false;
            pending.Clear();
            burst.Reset();
        }
        publish(paths, tree, full);
    }

    public void Dispose()
    {
        lock (pending) disposed = true;
        timer.Dispose();
        source.Dispose();
    }
}
