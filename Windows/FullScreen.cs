using System;
using System.Drawing;
using System.Windows.Forms;

namespace Zhiye;

internal sealed partial class ReaderWindow
{
    private Rectangle? ordinaryFrame;
    private bool wasMaximized;
    private bool webF11Down;
    private bool FullScreen => ordinaryFrame.HasValue;

    private void SetFullScreen(bool enabled)
    {
        if (enabled == FullScreen || WindowState == FormWindowState.Minimized) return;
        SuspendLayout();
        try
        {
            if (enabled)
            {
                Rectangle display = Screen.FromHandle(Handle).Bounds;
                wasMaximized = WindowState == FormWindowState.Maximized;
                WindowState = FormWindowState.Normal;
                ordinaryFrame = Bounds;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = display;
            }
            else
            {
                var frame = ordinaryFrame!.Value;
                ordinaryFrame = null;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.Sizable;
                // Recover a reachable title bar if the original screen was removed.
                var work = Screen.FromRectangle(frame).WorkingArea;
                if (frame.Top < work.Top || frame.Top >= work.Bottom || frame.Left >= work.Right || frame.Right <= work.Left)
                {
                    frame.Size = new Size(Math.Min(frame.Width, work.Width), Math.Min(frame.Height, work.Height));
                    frame.X = Math.Max(work.Left, Math.Min(frame.X, work.Right - frame.Width));
                    frame.Y = Math.Max(work.Top, Math.Min(frame.Y, work.Bottom - frame.Height));
                }
                Bounds = frame;
                if (wasMaximized) WindowState = FormWindowState.Maximized;
            }
        }
        finally { ResumeLayout(true); }
        if (View.CoreWebView2 != null) Send("fullScreenChanged", enabled ? "true" : "false");
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        // The form can receive keys itself before the WebView takes focus.
        if (msg.HWnd == Handle && (keyData == Keys.F11 || (keyData == Keys.Escape && FullScreen)))
        {
            const long previousKeyState = 1L << 30;
            if ((msg.LParam.ToInt64() & previousKeyState) == 0)
                SetFullScreen(keyData == Keys.F11 && !FullScreen);
            return true;
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    protected override void WndProc(ref Message message)
    {
        const int displayChange = 0x007e, dpiChanged = 0x02e0;
        base.WndProc(ref message);
        if (FullScreen && message.Msg is displayChange or dpiChanged)
            Queue(() =>
            {
                if (FullScreen && WindowState == FormWindowState.Normal)
                    Bounds = Screen.FromHandle(Handle).Bounds;
            });
    }

    private void WebKeyUp(object? sender, KeyEventArgs e)
    {
        if (e.KeyCode == Keys.F11) webF11Down = false;
    }
}
