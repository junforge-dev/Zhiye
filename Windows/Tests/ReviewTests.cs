using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using static Zhiye.LibraryTests;

namespace Zhiye;

internal static partial class ReaderTests
{
    private static string UID() => Guid.NewGuid().ToString("D");
    private static string Day(int offset) => DateTime.Today.AddDays(offset).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private static JObject Topic(string title, int offset, int step = 0)
    {
        var item = JObject.FromObject(new { title, due = Day(offset), id = UID(), created = 1L, paused = false, step });
        if (step > 0)
        {
            item["rating"] = "clear";
            item["last"] = Day(offset - 7);
            if (step > 1) item["past"] = JArray.FromObject(new[] { new { day = Day(offset - 10), rating = "clear" } });
        }
        return item;
    }

    private static void CheckReviewStore(string temp)
    {
        var data = Path.Combine(temp, "review-storage");
        var store = new ReviewStore(data);
        var state = store.Load();
        Check(!(bool)state["reminder"]!["enabled"]! && !File.Exists(store.FileName), "reading an empty review list is private and reminders are opt-in");
        var item = Topic("私有重点 📝", -3, 5);
        item["questions"] = new JArray("如何回忆？", "举个例子");
        item["link"] = JObject.FromObject(new { library = new string('a', 64), path = "课程/笔记.md" });
        item["maintenance"] = true;
        var paused = Topic("休息中", -2);
        paused["paused"] = true;
        state["items"] = new JArray(item, paused, Topic("今天", 0), Topic("明天", 1));
        state["revision"] = UID();
        var morning = DateTime.Today.AddHours(9);
        Check(ReviewAlert.Plan(state, morning).Count == 0, "no notifications without consent");
        state["reminder"]!["enabled"] = true;
        var plan = ReviewAlert.Plan(state, morning);
        Check(plan.Count == 60 && plan[0].Count == 2 && plan[1].Count == 3 && plan[0].At == DateTime.Today.AddHours(20.5),
            "60 local days start with today's eligible reviews, excluding paused topics");
        Check(ReviewAlert.Plan(state, morning, true).First().At.Date == DateTime.Today.AddDays(1)
            && ReviewAlert.Plan(state, DateTime.Today.AddHours(21)).First().At.Date == DateTime.Today.AddDays(1)
            && plan.Select(p => p.Id).Distinct().Count() == 60 && plan.All(p => !p.Body.Contains("私有") && p.Id.Length <= 16),
            "anonymous reminders, no duplicate today, skip past times");
        var saved = store.Save(state.ToString(Formatting.None), "");
        var peer = new ReviewStore(data);
        Check(JToken.DeepEquals(peer.Load(), saved), "review history, questions, weak link and maintenance survive relaunch");
        var revision = saved.Value<string>("revision")!;
        var original = File.ReadAllBytes(store.FileName);
        void Reject(Action<JObject> mutate, string label, string? prior = null)
        {
            var bad = (JObject)saved.DeepClone();
            bad["revision"] = UID();
            mutate(bad);
            try { peer.Save(bad.ToString(Formatting.None), prior ?? revision); }
            catch (IOException ex)
            {
                Check((prior == null || ex.Message == "reviewConflict") && File.ReadAllBytes(store.FileName).SequenceEqual(original), label);
                return;
            }
            throw new Exception("accepted invalid review: " + label);
        }
        Reject(_ => { }, "stale review write rejected", "");
        Reject(s => s["items"]![0]!["link"]!["path"] = "../笔记.md", "reject parent traversal");
        Reject(s => s["items"]![0]!["link"]!["path"] = @"C:\私有.md", "reject absolute links");
        Reject(s => s["items"]![0]!["body"] = "full document", "reject unrecognized private fields");
        Reject(s => s["items"]![0]!["past"]![0]!["day"] = (string)s["items"]![0]!["last"]!, "reject duplicate history days");
        Reject(s => s["items"]![0]!["step"] = 4, "validate long-term phase");
        Reject(s => s["items"]![0]!["due"] = "2026-02-29", "reject invalid dates");
        Reject(s => s["items"]![0]!["questions"] = new JArray(new string('字', 501)), "question size limit");
        Reject(s => s["reminder"]!["time"] = "24:60", "reject invalid local clock");
        File.WriteAllText(store.FileName, "broken");
        state["revision"] = UID();
        try { store.Save(state.ToString(Formatting.None), ""); throw new Exception("corrupt file replaced"); }
        catch (IOException) { Check(File.ReadAllText(store.FileName) == "broken", "corrupt review library retained"); }
    }

    private static async Task CheckReviews(string profile)
    {
        var store = new ReviewStore(profile);
        await Until("document.querySelector('.show-reviews')?.title.includes('Ctrl+Shift+R')", "Windows review entry and shortcut");
        await Key("r", "KeyR", 10);
        await Until("document.querySelector('.review-empty') && document.querySelector('.review-new:not(:disabled)')", "Ctrl+Shift+R opens review");
        await JS("document.querySelector('.review-alerts').click()");
        await Until("document.activeElement===document.querySelector('.reminder-title') && !document.querySelector('.review-setting input').checked", "reminder initial focus is neutral and default is off");
        await Key("Enter", "Enter");
        await Until("document.querySelector('.review-dialog[open]') && !document.querySelector('.review-dialog button:focus')", "Return does not activate close");
        await Key("Escape", "Escape");
        await Until("!document.querySelector('.review-dialog')", "Escape closes just this dialog");
        await Key("n", "KeyN", 10);
        await Until("document.activeElement===document.querySelector('#review-name')", "Ctrl+Shift+N focuses the title");
        await JS("""
            window.fillReview = (s,v) => {
              const el=document.querySelector(s)
              Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v)
              el.dispatchEvent(new Event('input',{bubbles:true}))
            }
            fillReview('#review-name','波形与延迟')
            fillReview('.recall-input','何时会产生相位差？')
            document.querySelector('.pick-note').click()
            """);
        await Until("document.querySelector('.note-picker input')", "open the library tree");
        await JS("fillReview('.note-picker input','开始')");
        await Until("document.querySelector('.picker-file[title=\"开始.md\"]')", "find held-out note by path");
        await JS("document.querySelector('.picker-file[title=\"开始.md\"]').click()");
        await Until("document.querySelector('.pick-note')?.title.includes('开始.md')", "attach a single optional note");
        await JS("document.querySelector('.review-dialog .default').click()");
        await Until("!document.querySelector('dialog[open]') && document.querySelector('.topic-row')?.innerText.includes('波形与延迟')", "add a prompt with a question");
        var list = store.Load();
        Check((string?)list["items"]![0]!["questions"]![0] == "何时会产生相位差？"
            && (string?)list["items"]![0]!["link"]!["path"] == "开始.md"
            && (string?)list["items"]![0]!["due"] == Day(1)
            && !File.ReadAllText(store.FileName).Contains(profile), "new prompt starts tomorrow with a relative reference only");
        var revision = list.Value<string>("revision")!;
        list["revision"] = UID();
        var sample = (JArray)list["items"]!;
        sample.Insert(0, Topic("采样间距与重建", -1, 2));
        sample.Insert(1, Topic("图像的对比度与分辨率", 0));
        sample.Add(Topic("如何避免混叠？", 3));
        sample.Add(Topic("傅里叶变换", 7));
        sample.Add(Topic("重读与回忆", 10));
        store.Save(list.ToString(Formatting.None), revision);
        var before = File.ReadAllBytes(store.FileName);
        await JS("location.reload()");
        await Until("document.querySelector('article[data-ready]') && document.querySelector('.review-count')?.innerText==='2'", "reload reads real current review data");
        await JS("document.querySelector('.show-reviews').click()");
        await Until("document.querySelector('.review-question h2')?.innerText==='采样间距与重建' && document.querySelector('.topic-row').title.includes('今天')", "earlier appointments join today");
        await Key("k", "KeyK", 2);
        await Until("document.activeElement?.getAttribute('aria-label')==='搜索复习标题或问题'", "Ctrl+K targets review search");
        await Key("Escape", "Escape");
        await JS("document.querySelector('.review-tabs [data-view=schedule]').click()");
        await Until("document.querySelectorAll('.month-day').length===42 && document.querySelectorAll('.plan-topic').length===2 && !/已过期|逾期/.test(document.body.innerText)", "calendar matches today's count without overdue badges");
        await Shot("review-schedule");
        await JS("document.querySelector('.review-tabs [data-view=rhythm]').click()");
        await Until("document.querySelectorAll('.recall-branch').length===3 && document.querySelectorAll('.recall-round').length===6 && document.querySelectorAll('.recall-round[data-done]').length===2 && document.querySelector('.recall-round[aria-current=step]').textContent.includes('第 3 轮')", "six-round mind map shows current progress");
        await Shot("review-map");
        Check(before.SequenceEqual(File.ReadAllBytes(store.FileName)), "calendar and rhythm are read-only");
        await JS("document.querySelector('.recall-round[aria-current] button').click()");
        await Until("document.querySelector('.review-grade.clear')", "open current round from the mind map");
        await JS("document.querySelector('.review-grade.clear').click()");
        await Until("document.querySelector('.review-count')?.innerText==='1' && document.querySelector('.review-undo')", "grading advances exactly one prompt");
        await Key("z", "KeyZ", 2);
        await Until("document.querySelector('.review-count')?.innerText==='2' && !document.querySelector('.review-undo')", "Ctrl+Z restores the review");
        Check(JToken.DeepEquals(list["items"], store.Load()["items"]), "undo restores complete review history");
        await JS("document.querySelectorAll('.topic-row')[2].click()");
        await Until("document.querySelector('.linked-note:not(.missing)')", "weak link resolves after reload");
        await JS("document.querySelector('.linked-note').click()");
        await Until("document.querySelector('article h1')?.innerText==='开始' && document.querySelector('.review-return')", "open associated note");
        await JS("document.querySelector('.review-return').click()");
        await Until("document.querySelector('.review-question h2')?.innerText==='波形与延迟'", "back to the same prompt");
        await JS("document.querySelector('.review-return').click()");
        await Until("!document.querySelector('.review-pane')", "return to reader");
    }
}
