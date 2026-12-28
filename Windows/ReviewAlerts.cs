using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;
using Newtonsoft.Json.Linq;

namespace Zhiye;

// Only a date, a time and an anonymous count cross the notification boundary.
// No user text is interpolated into the toast, including its identifier.
internal sealed class ReviewAlert
{
    internal readonly DateTime At;
    internal readonly int Count;
    internal ReviewAlert(DateTime at, int count) { At = at; Count = count; }
    internal string Id => "zyR" + At.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
    internal string Body => "今天可以复习 " + Count + " 个重点";

    internal static List<ReviewAlert> Plan(JObject state, DateTime now, bool skipToday = false)
    {
        var result = new List<ReviewAlert>();
        var reminder = state["reminder"]!;
        if (!(bool)reminder["enabled"]!) return result;
        var dates = state["items"]!.Where(t => !(bool)t["paused"]!)
            .Select(t => DateTime.ParseExact((string)t["due"]!, "yyyy-MM-dd", CultureInfo.InvariantCulture))
            .OrderBy(day => day).ToArray();
        if (dates.Length == 0) return result;
        var time = TimeSpan.ParseExact((string)reminder["time"]!, @"hh\:mm", CultureInfo.InvariantCulture);
        var first = dates[0] > now.Date ? dates[0] : now.Date;
        int count = 0;
        for (int i = 0; i < 60 && (DateTime.MaxValue.Date - first).Days >= i; i++)
        {
            var day = first.AddDays(i);
            while (count < dates.Length && dates[count] <= day) count++;
            var at = DateTime.SpecifyKind(day + time, DateTimeKind.Unspecified);
            while (TimeZoneInfo.Local.IsInvalidTime(at) && at.Date == day) at = at.AddMinutes(1);
            if (at <= now || at.Date != day || (skipToday && day == now.Date)) continue;
            result.Add(new ReviewAlert(at, count));
        }
        return result;
    }
}

// The installed application has a Start menu identity for scheduled Windows
// notifications. A portable copy does not register itself or install a service.
internal sealed class ReviewAlerts : IDisposable
{
    private const string AppId = "Junforge.Zhiye";
    private readonly ReaderWindow owner;
    private readonly ReviewStore store;
    private readonly Timer timer = new() { Interval = 15000 };
    private NotifyIcon? icon;
    private DateTime hideIcon;
    private ReviewAlert? pending;
    private int generation;
    private bool disposed;
    private string applied = "";
    private bool runningOnly;

    internal ReviewAlerts(ReaderWindow window, ReviewStore reviews)
    {
        owner = window;
        store = reviews;
        timer.Tick += Tick;
    }

    private static bool Registered => File.Exists(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Programs), "纸页.lnk"));

    internal string Permission()
    {
        if (!Registered || runningOnly) return "running";
        try
        {
            var status = ToastNotificationManager.CreateToastNotifier(AppId).Setting;
            return status == NotificationSetting.Enabled ? "allowed" :
                status == NotificationSetting.DisabledByManifest ? "running" : "denied";
        }
        catch (Exception) { return "running"; } // e.g. a Windows image without toast services
    }

    internal static void CancelSchedule()
    {
        if (!Registered) return;
        try { Schedule(Array.Empty<ReviewAlert>()); } catch (Exception) { }
    }

    private static void Schedule(IReadOnlyList<ReviewAlert> plan)
    {
        var native = ToastNotificationManager.CreateToastNotifier(AppId);
        var wanted = plan.ToDictionary(a => a.Id);
        foreach (var current in native.GetScheduledToastNotifications())
        {
            if (current.Id?.StartsWith("zyR", StringComparison.Ordinal) != true) continue;
            if (wanted.TryGetValue(current.Id, out var same) &&
                current.DeliveryTime == new DateTimeOffset(same.At) &&
                current.Content.InnerText.EndsWith(same.Body, StringComparison.Ordinal))
                wanted.Remove(current.Id);
            else native.RemoveFromSchedule(current);
        }
        foreach (var alert in wanted.Values.OrderBy(a => a.At))
        {
            if (alert.At <= DateTime.Now) continue;
            var xml = new XmlDocument();
            xml.LoadXml("<toast><visual><binding template=\"ToastGeneric\"><text>纸页 · 今日复习</text><text>"
                + alert.Body + "</text></binding></visual></toast>");
            native.AddToSchedule(new ScheduledToastNotification(xml, new DateTimeOffset(alert.At)) { Id = alert.Id });
        }
    }

    // Serialize reconciliation across open windows, using the latest committed
    // revision. A notification error must not make a successful edit look lost.
    internal async Task Update(JObject state, bool force)
    {
        if (disposed) return;
        var now = DateTime.Now;
        string key = (string?)state["revision"] + "|" + now.Date.Ticks + "|" + TimeZoneInfo.Local.GetUtcOffset(now);
        if (!force && key == applied) return;
        int ticket = ++generation;
        bool enabled = (bool)state["reminder"]!["enabled"]!;
        bool fallback = false;
        string warning = "";
        ReviewAlert? first = null;
        try
        {
            await Task.Run(() =>
            {
                bool registered = Registered;
                if (!enabled && !force && !File.Exists(Path.Combine(store.Folder, "schedule.txt"))) return;
                using var sync = store.Lock("notifications");
                if ((string?)store.Load()["revision"] != (string?)state["revision"]) return;
                var marker = Path.Combine(store.Folder, "schedule.txt");
                var prior = File.Exists(marker) ? File.ReadAllLines(marker) : Array.Empty<string>();
                string today = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
                bool sent = prior.Any(line => line.StartsWith(today, StringComparison.Ordinal) &&
                    string.CompareOrdinal(line, now.ToString("yyyyMMddHHmm", CultureInfo.InvariantCulture)) <= 0);
                var plan = ReviewAlert.Plan(state, now, sent);
                first = plan.FirstOrDefault();
                if (registered)
                {
                    try
                    {
                        Schedule(plan);
                        var days = plan.Select(a => a.At.ToString("yyyyMMddHHmm", CultureInfo.InvariantCulture)).ToList();
                        if (sent) days.Insert(0, today);
                        File.WriteAllLines(marker, days);
                        return;
                    }
                    catch (Exception)
                    {
                        // Leave no partial schedule behind when falling back.
                        try { Schedule(Array.Empty<ReviewAlert>()); } catch (Exception) { }
                        warning = enabled ? "系统预排不可用，纸页运行时会提醒。" : "系统提醒未能清理，请重新打开纸页。";
                    }
                }
                fallback = enabled;
                if (sent) File.WriteAllText(marker, today);
                else if (File.Exists(marker)) File.Delete(marker);
            });
        }
        catch (Exception) { warning = "复习已保存，系统提醒暂时无法更新。"; }
        if (disposed || ticket != generation) return;
        applied = warning.Length == 0 ? key : "";
        runningOnly = fallback;
        pending = fallback ? first : null;
        timer.Enabled = pending != null || icon != null;
        if (warning.Length > 0 || force) owner.Send("reviewIssue", warning);
    }

    // A portable reminder is claimed once across processes, with a fresh count.
    private ReviewAlert? Claim(ReviewAlert next)
    {
        using var sync = store.Lock("notifications");
        string file = Path.Combine(store.Folder, "schedule.txt");
        var now = DateTime.Now;
        string today = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        if (File.Exists(file) && File.ReadLines(file).Any(line => line.StartsWith(today, StringComparison.Ordinal))) return null;
        var current = ReviewAlert.Plan(store.Load(), next.At.AddTicks(-1)).FirstOrDefault();
        if (current == null || current.At != next.At || current.At.Date != now.Date) return null;
        File.WriteAllText(file, today);
        return current;
    }

    private async void Tick(object? sender, EventArgs e)
    {
        if (disposed) return;
        if (icon != null && DateTime.Now >= hideIcon) HideIcon();
        var next = pending;
        if (next == null) { timer.Enabled = icon != null; return; }
        if (DateTime.Now < next.At) return;
        pending = null;
        try
        {
            var alert = await Task.Run(() => Claim(next));
            if (disposed) return;
            if (alert != null)
            {
                HideIcon();
                icon = new NotifyIcon { Text = "纸页", Icon = owner.Icon, Visible = true };
                icon.BalloonTipClicked += (_, _) =>
                {
                    if (owner.WindowState == FormWindowState.Minimized) owner.WindowState = FormWindowState.Normal;
                    owner.Activate();
                    owner.Send("reviewOpen");
                    HideIcon();
                };
                icon.ShowBalloonTip(10000, "纸页 · 今日复习", alert.Body, ToolTipIcon.Info);
                hideIcon = DateTime.Now.AddSeconds(45);
            }
            await Update(await Task.Run(store.Load), true);
        }
        catch (Exception) { if (!disposed) owner.Send("reviewIssue", "暂时无法发送提醒，仍可在侧栏查看复习数量。"); }
    }

    private void HideIcon() { icon?.Dispose(); icon = null; }
    public void Dispose() { disposed = true; timer.Dispose(); HideIcon(); }
}
