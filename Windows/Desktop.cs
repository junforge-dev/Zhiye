using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Zhiye;

internal static class Desktop
{
    private static void Run(string exe, string arguments) =>
        Process.Start(new ProcessStartInfo(exe, arguments) { UseShellExecute = false });

    internal static void Reveal(string file) =>
        Run(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"),
            "/select,\"" + file + "\"");

    internal static void Edit(string file)
    {
        if (NoteLibrary.IsHtml(file)) throw new IOException("请用 Typora 打开 Markdown 笔记。");
        foreach (var appRoot in new[] {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs")
        })
        {
            if (string.IsNullOrEmpty(appRoot)) continue;
            var exe = Path.Combine(appRoot, "Typora", "Typora.exe");
            if (File.Exists(exe)) { Run(exe, "\"" + file + "\""); return; }
        }
        foreach (string hive in new[] { "HKEY_CURRENT_USER", "HKEY_LOCAL_MACHINE" })
        {
            var key = hive + @"\Software\Microsoft\Windows\CurrentVersion\App Paths\Typora.exe";
            if (Registry.GetValue(key, "", null) is string exe && Path.IsPathRooted(exe)
                && string.Equals(Path.GetFileName(exe), "Typora.exe", StringComparison.OrdinalIgnoreCase)
                && File.Exists(exe)) { Run(exe, "\"" + file + "\""); return; }
        }
        throw new IOException("未找到 Typora。按 Ctrl+J 可在资源管理器中定位原文件。");
    }

    internal static void External(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp) || uri.Host.Length == 0)
            throw new IOException("仅支持网页链接。");
        Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
    }

    // The shell's modern folder picker supports typing paths and pinned folders.
    internal static string? Choose(IWin32Window owner)
    {
        var dialog = (IFileDialog)Activator.CreateInstance(
            Type.GetTypeFromCLSID(new Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")));
        try
        {
            dialog.GetOptions(out uint options);
            dialog.SetOptions(options | 0x20 | 0x40 | 0x800 | 0x2000000); // pick folders, filesystem, existing, no recent
            dialog.SetTitle("选择笔记文件夹");
            dialog.SetOkButtonLabel("打开笔记库");
            int hr = dialog.Show(owner.Handle);
            if (hr == unchecked((int)0x800704C7)) return null;
            Marshal.ThrowExceptionForHR(hr);
            dialog.GetResult(out var item);
            try { item.GetDisplayName(0x80058000, out string path); return path; }
            finally { Marshal.ReleaseComObject(item); }
        }
        finally { Marshal.ReleaseComObject(dialog); }
    }

    [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex();
        void Advise(); void Unadvise();
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(); void SetFolder(); void GetFolder(); void GetCurrentSelection();
        void SetFileName(); void GetFileName();
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void SetFileNameLabel();
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(); void GetParent();
        void GetDisplayName(uint type, [MarshalAs(UnmanagedType.LPWStr)] out string path);
    }
}
