using System;
using System.Collections.Generic;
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
    private bool refresh, overflow, disposed;
    private readonly Action<string[], bool, bool> publish;

    public FolderMonitor(string root, Action<string[], bool, bool> publish)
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
        source.Renamed += (_, e) => { Add(e.OldName, true); Add(e.Name, true); };
        source.Error += (_, _) => Add(null, true);
        try { source.EnableRaisingEvents = true; }
        catch { Dispose(); throw; }
    }

    private void Add(string? name, bool tree)
    {
        lock (pending)
        {
            if (disposed) return;
            if (name == null || pending.Count >= 1024) overflow = true;
            else if (!overflow) pending.Add(name.Replace('\\', '/'));
            refresh |= tree;
            timer.Change(280, Timeout.Infinite);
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
