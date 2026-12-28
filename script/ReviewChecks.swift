import Foundation
import UserNotifications

@main enum ReviewChecks {
  @MainActor static func main() async throws {
    let root = fm.temporaryDirectory.appendingPathComponent("ZhiyeReview-" + UUID().uuidString)
    let store = ReviewStore(support: root)
    let suite = "test.zhiye." + UUID().uuidString
    let prefs = UserDefaults(suiteName: suite)!
    defer {
      try? fm.removeItem(at: root)
      prefs.removePersistentDomain(forName: suite)
    }

    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
    func date(_ day: Int, _ hour: Int) -> Date {
      calendar.date(from: DateComponents(year: 2026, month: 3, day: day, hour: hour))!
    }
    func item(_ day: String, paused: Bool = false) -> ReviewData.Item {
      ReviewData.Item(
        id: UUID().uuidString, title: "私有问题", created: 1_791_001_000_000, due: day,
        step: 0, last: nil, rating: nil, deferred: nil, paused: paused)
    }
    func state(_ items: [ReviewData.Item], _ time: String = "20:30", enabled: Bool = true)
      -> ReviewData
    {
      ReviewData(
        version: 1, revision: UUID().uuidString, items: items,
        reminder: ReviewData.Reminder(enabled: enabled, time: time))
    }

    let t = try store.load()
    precondition(t.items.isEmpty && !t.reminder.enabled && t.revision.isEmpty)
    precondition(!fm.fileExists(atPath: root.path))
    let first = item("2026-03-01")
    let paused = item("2025-12-15", paused: true)
    let list = state([first, paused, item("2026-03-08")])
    var foreign = try JSONSerialization.jsonObject(with: Data(list.json().utf8)) as! [String: Any]
    var notes = foreign["items"] as! [[String: Any]]
    notes[0]["path"] = "forbidden.md"
    notes[0]["anchor"] = "sensitive"
    foreign["items"] = notes
    foreign["library"] = "hidden"
    let incoming = String(
      decoding: try JSONSerialization.data(withJSONObject: foreign), as: UTF8.self)
    let saved = try store.save(incoming, replacing: "")
    let raw = try String(contentsOf: store.file, encoding: .utf8)
    precondition(
      !raw.contains("forbidden") && !raw.contains("hidden") && !raw.contains("sensitive"))
    let reopened = try ReviewStore(support: root).load()
    precondition(reopened.revision == saved.revision && reopened.items[0].title == "私有问题")
    let updated = state([first])
    precondition((try? store.save(updated.json(), replacing: "")) == nil)
    for invalid in [state([first, first]), state([item("2025-02-29")]), state([], "25:80")] {
      precondition((try? store.save(invalid.json(), replacing: saved.revision)) == nil)
    }
    var linked = first
    let digest = String(repeating: "a", count: 64)
    linked.link = ReviewData.Link(library: digest, path: "影像基础/灰阶映射.md")
    linked.questions = ["窗宽改变了什么？", "窗位呢？"]
    let withQuestions = try store.save(
      state([item("2026-03-01"), linked]).json(), replacing: saved.revision)
    let checkLinks = try store.load()
    precondition(checkLinks.items[0].questions == nil && checkLinks.items[0].link == nil)
    precondition(
      checkLinks.items[1].questions == linked.questions
        && checkLinks.items[1].link?.path == linked.link?.path)
    for path in [
      "../hidden.md", "/private/a.md", ".assets/cover.html", "a/../../b.md", "x.jpg", "foo/", "",
    ] {
      var wrong = linked
      wrong.link = ReviewData.Link(library: digest, path: path)
      precondition(
        (try? store.save(state([wrong]).json(), replacing: withQuestions.revision)) == nil)
    }
    var wrong = linked
    wrong.link = ReviewData.Link(library: "library", path: "notes/index.htm")
    precondition((try? store.save(state([wrong]).json(), replacing: withQuestions.revision)) == nil)
    for queries in [
      ["   "], ["first\nsecond"], [String(repeating: "字", count: 501)],
      Array(repeating: "?", count: 51),
    ] {
      var wrong = linked
      wrong.questions = queries
      precondition(
        (try? store.save(state([wrong]).json(), replacing: withQuestions.revision)) == nil)
    }
    let unchanged = try store.load()
    precondition(unchanged.revision == withQuestions.revision)
    let request = ReviewAlert.plan(unchanged, now: date(7, 19), calendar: calendar)[0].request()
    precondition(!request.content.body.contains("窗宽") && !request.content.body.contains("灰阶"))
    print(
      "PASS optional link, multiple questions, old records, invalid payloads and notification privacy"
    )
    func result(_ day: String, _ rating: String = "clear") -> ReviewData.Result {
      .init(day: day, rating: rating)
    }
    let past = [result("2026-02-28", "uncertain"), result("2026-02-26")]
    var reviewed = ReviewData.Item(
      id: linked.id, title: linked.title, created: linked.created, due: "2026-03-04", step: 1,
      last: "2026-03-01", rating: "clear", deferred: nil, paused: false,
      link: linked.link, questions: linked.questions, past: past)
    let withHistory = try store.save(state([reviewed]).json(), replacing: withQuestions.revision)
    let roundTrip = try store.load()
    precondition(roundTrip == withHistory && roundTrip.items[0].past == past)
    for history in [
      [result("2026-03-01")], [result("2026-02-29")], [result("2026-02-28", "bad")],
      [past[0], past[0]], (1900..<1990).map { result(String($0) + "-02-01") },
    ] {
      reviewed.past = history
      precondition((try? store.save(state([reviewed]).json(), replacing: withHistory.revision)) == nil)
    }
    var ungraded = first
    ungraded.past = past
    precondition((try? store.save(state([ungraded]).json(), replacing: withHistory.revision)) == nil)
    let preserved = try store.load()
    precondition(preserved == withHistory)
    print("PASS actual review history round trip, invalid results rejected without overwriting")
    let invalid = Data("invalid".utf8)
    try invalid.write(to: store.file)
    precondition((try? store.load()) == nil)
    precondition((try? store.save(updated.json(), replacing: "")) == nil)
    precondition((try? Data(contentsOf: store.file)) == invalid)
    print("PASS private schema, relaunch, stale revision and invalid data retained")

    let before = date(7, 19)
    let plan = ReviewAlert.plan(list, now: before, calendar: calendar)
    precondition(plan.count == 60 && Set(plan.map(\.id)).count == plan.count)
    precondition(plan[0].day == "2026-03-07" && plan[0].count == 1 && plan[1].count == 2)
    precondition(!plan[1].request().content.body.contains("私有"))
    precondition(plan[1].request().content.userInfo.isEmpty)
    precondition(ReviewAlert.plan(state([paused]), now: before, calendar: calendar).isEmpty)
    precondition(
      ReviewAlert.plan(state([first], enabled: false), now: before, calendar: calendar).isEmpty)
    precondition(
      ReviewAlert.plan(list, now: date(7, 21), calendar: calendar)[0].day == "2026-03-08")
    let gap = ReviewAlert.plan(state([first], "02:30"), now: before, calendar: calendar)
    precondition(gap[0].day == "2026-03-08" && gap[0].time == "03:00")
    let far = ReviewAlert.plan(state([item("2026-06-30")]), now: before, calendar: calendar)
    precondition(far[0].day == "2026-06-30")
    print("PASS local deadlines, DST, overdue count, privacy and future scheduling")

    let center = TestReviewCenter()
    let alerts = ReviewAlerts(center: center, preferences: prefs)
    try await alerts.reconcile(list, now: before, calendar: calendar)
    precondition(center.prompts == 0 && center.scheduled.isEmpty)
    let refused = try await center.permission(request: true)
    precondition(refused == "denied")
    try await alerts.reconcile(list, now: before, calendar: calendar)
    precondition(center.scheduled.isEmpty)
    center.status = "allowed"
    try await alerts.reconcile(list, now: before, calendar: calendar)
    precondition(center.scheduled.count == 60 && center.scheduledCount == 60)
    try await alerts.reconcile(list, now: before, calendar: calendar)
    precondition(center.scheduledCount == 60)
    let other = UNNotificationRequest(
      identifier: "other", content: UNMutableNotificationContent(), trigger: nil)
    center.scheduled[other.identifier] = other
    let one = plan[0].id
    center.sent[one] = center.scheduled.removeValue(forKey: one)
    try await alerts.reconcile(state([first], "22:00"), now: date(7, 21), calendar: calendar)
    precondition(center.scheduled[one] == nil)
    center.sent.removeAll()
    try await alerts.reconcile(state([first], "23:00"), now: date(7, 21), calendar: calendar)
    precondition(center.scheduled[one] == nil)
    try await alerts.reconcile(state([paused]), now: date(7, 21), calendar: calendar)
    precondition(center.scheduled.count == 1 && center.scheduled["other"] != nil)
    try await alerts.reconcile(state([first], enabled: false), now: date(7, 21), calendar: calendar)
    precondition(center.scheduled.count == 1)
    print("PASS opt-in, denial, idempotence, updates, pause, cancellation and no repeat")
    center.status = "allowed"
    alerts.update(list)
    alerts.update(state([paused]))
    while alerts.running { await Task.yield() }
    precondition(center.scheduled.count == 1)
    print("PASS latest review wins when edits overlap")
  }
}
