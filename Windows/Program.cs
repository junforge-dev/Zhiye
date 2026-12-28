using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Zhiye;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--clear-review-schedule")
        {
            ReviewAlerts.CancelSchedule();
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Zhiye");
            using var window = new ReaderWindow(folder);
            window.Shown += async (_, _) =>
            {
                try { await window.StartAsync(); }
                catch (Exception e)
                {
                    if (window.IsDisposed) return;
                    if (e is WebView2RuntimeNotFoundException || e is NotImplementedException)
                    {
                        if (MessageBox.Show(window, "阅读界面需要新版 Microsoft Edge WebView2 运行时。\n打开微软官方下载页吗？",
                            "纸页", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                            Desktop.External("https://developer.microsoft.com/microsoft-edge/webview2/#download-section");
                    }
                    else MessageBox.Show(window, "无法打开阅读界面。\n" + e.Message, "纸页", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    window.Close();
                }
            };
            Application.Run(window);
        }
        catch (Exception e) { MessageBox.Show("纸页启动失败。\n" + e.Message, "纸页", MessageBoxButtons.OK, MessageBoxIcon.Error); }
    }
}
