// Compiled by the package verifier, never shipped with the application.
// Only the main window of the supplied process receives input.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class WindowChecks
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect
    {
        public int Left, Top, Right, Bottom;
        public int Width => Right - Left;
        public int Height => Bottom - Top;
        public override string ToString() => $"{Left},{Top} {Width}x{Height}";
        public bool Contains(Rect r) => r.Left >= Left - 1 && r.Top >= Top - 1 &&
            r.Right <= Right + 1 && r.Bottom <= Bottom + 1;
        public bool Same(Rect r) => Contains(r) && r.Contains(this);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo { public int Size; public Rect Display, Work; public int Flags; }

    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern uint GetWindowLongW(IntPtr h, int index);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, int flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, int msg, IntPtr key, IntPtr extra);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int width, int height, int flags);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out Rect r, int size);

    const int F11 = 0x7a, Escape = 0x1b, Maximize = 0xf030, Minimize = 0xf020, Restore = 0xf120;
    const uint Caption = 0xc00000, ResizeAndButtons = 0x70000;
    static IntPtr handle;
    static MonitorInfo monitor;
    static Rect outer, visible, client;
    static uint style;
    static bool Min => IsIconic(handle);
    static bool Max => IsZoomed(handle);
    static bool Framed => !Min && (style & (Caption | ResizeAndButtons)) == (Caption | ResizeAndButtons);
    static bool Full => !Min && (style & (Caption | 0x40000)) == 0 &&
        (GetWindowLongW(handle, -20) & 8) == 0 && visible.Same(monitor.Display) &&
        client.Width == monitor.Display.Width && client.Height == monitor.Display.Height;
    static string Details => $"outer={outer} visible={visible} client={client.Width}x{client.Height} max={Max} min={Min} style=0x{style:X}";

    static void Expect(string label, Func<bool> condition)
    {
        // Wait for a stable frame, including deferred WebView and compositor updates.
        int consecutive = 0;
        for (int i = 0; i < 100; ++i)
        {
            Thread.Sleep(70);
            if (!IsWindowVisible(handle) || !GetWindowRect(handle, out outer) || !GetClientRect(handle, out client))
                throw new Exception("Test window no longer available");
            if (DwmGetWindowAttribute(handle, 9, out visible, Marshal.SizeOf<Rect>()) != 0) visible = outer;
            style = GetWindowLongW(handle, -16);
            if (!condition()) { consecutive = 0; continue; }
            if (++consecutive < 4) continue;
            Console.WriteLine($"WINDOW PASS {label} {Details}");
            return;
        }
        throw new Exception($"Window check failed: {label}, {Details}");
    }

    static void Post(int msg, int key, int flags = 0)
    {
        if (!PostMessageW(handle, msg, (IntPtr)key, (IntPtr)flags)) throw new Exception("Window input failed");
    }

    static void Key(int key, bool repeat = false)
    {
        int flags = key == F11 ? 0x00570001 : 0x00010001;
        Post(0x100, key, flags);
        if (repeat) Post(0x100, key, flags | 0x40000000);
        Post(0x101, key, flags | unchecked((int)0xc0000000));
    }

    public static void Run(Process app)
    {
        var old = SetThreadDpiAwarenessContext((IntPtr)(-4));
        try
        {
            app.Refresh();
            if (!app.WaitForInputIdle(20000)) throw new Exception("Startup timeout");
            for (int i = 0; i < 120; ++i)
            {
                app.Refresh();
                if (app.HasExited) throw new Exception("App exited during startup");
                handle = app.MainWindowHandle;
                if (handle != IntPtr.Zero && IsWindowVisible(handle)) break;
                Thread.Sleep(100);
            }
            if (handle == IntPtr.Zero || GetWindowThreadProcessId(handle, out uint pid) == 0 || pid != app.Id)
                throw new Exception("Expected test process window");
            monitor = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
            if (!GetMonitorInfoW(MonitorFromWindow(handle, 2), ref monitor)) throw new Exception("Monitor lookup failed");
            Console.WriteLine($"WINDOW {app.ProcessName} display={monitor.Display} work={monitor.Work}");
            Expect("startup inside work area", () => Framed && !Max && monitor.Work.Contains(visible));
            var first = outer;
            Key(F11);
            Expect("F11 covers monitor without caption", () => Full);
            Post(0x112, Minimize);
            Expect("minimize in full screen", () => Min);
            Post(0x112, Restore);
            Expect("restore full screen", () => Full);
            Key(Escape);
            Expect("Esc restores normal frame", () => Framed && !Max && first.Same(outer));
            Post(0x112, Maximize);
            Expect("maximize to work area", () => Framed && Max && monitor.Work.Same(visible));
            Post(0x112, Minimize);
            Expect("minimize from maximized", () => Min);
            Post(0x112, Restore);
            Expect("restore maximized", () => Framed && Max && monitor.Work.Same(visible));
            Key(F11);
            Expect("enter from maximized", () => Full);
            Key(F11);
            Expect("F11 returns to maximized", () => Framed && Max && monitor.Work.Same(visible));
            Post(0x112, Restore);
            Expect("restore original frame", () => Framed && !Max && first.Same(outer));
            if (!SetWindowPos(handle, IntPtr.Zero, monitor.Work.Left + 14, monitor.Work.Top + 14,
                Math.Min(first.Width - 52, monitor.Work.Width - 28),
                Math.Min(first.Height - 36, monitor.Work.Height - 28), 0x14))
                throw new Exception("Resize failed");
            Expect("resize", () => Framed && !Max && monitor.Work.Contains(visible) && !first.Same(outer));
            var resized = outer;
            Key(F11, true);
            Expect("holding F11 toggles once", () => Full);
            Key(F11);
            Expect("restore resized frame", () => Framed && !Max && resized.Same(outer));
            Post(0x112, Minimize);
            Expect("minimize ordinary window", () => Min);
            Post(0x112, Restore);
            Expect("restore resized window from taskbar", () => Framed && !Max && resized.Same(outer));
            Console.WriteLine("WINDOW COMPLETE " + app.ProcessName);
        }
        finally { SetThreadDpiAwarenessContext(old); }
    }
}
