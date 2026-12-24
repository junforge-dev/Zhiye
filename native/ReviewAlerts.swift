import Foundation
import UserNotifications

// At most one anonymous notification per local day, even if the app stays
// closed. Rebuild a rolling schedule from the earliest non-paused due day.
struct ReviewAlert: Equatable {
  static let prefix = "paper.review."
  let day: String
  let time: String
  let count: Int
  var id: String { Self.prefix + day }
  var body: String { "今天还有 \(count) 个重点待复习" }

  static func dayString(_ date: Date, _ calendar: Calendar) -> String {
    let c = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
  }

  static func plan(
    _ state: ReviewData, now: Date, calendar: Calendar,
    skipToday: Bool = false
  ) -> [ReviewAlert] {
    guard state.reminder.enabled else { return [] }
    let deadlines = state.items.filter { !$0.paused }.map(\.due).sorted()
    guard let first = deadlines.first else { return [] }
    let today = dayString(now, calendar)
    let values = max(today, first).split(separator: "-").compactMap { Int($0) }
    let clock = state.reminder.time.split(separator: ":").compactMap { Int($0) }
    guard values.count == 3, clock.count == 2,
      let start = calendar.date(
        from: DateComponents(year: values[0], month: values[1], day: values[2]))
    else { return [] }
    var result: [ReviewAlert] = []
    var count = 0
    for i in 0..<60 {
      guard let day = calendar.date(byAdding: .day, value: i, to: start),
        let at = calendar.date(
          bySettingHour: clock[0], minute: clock[1], second: 0, of: day,
          matchingPolicy: .nextTime, repeatedTimePolicy: .first),
        at > now, calendar.isDate(day, inSameDayAs: at)
      else { continue }
      let date = dayString(at, calendar)
      if skipToday && date == today { continue }
      while count < deadlines.count && deadlines[count] <= date { count += 1 }
      let time = String(
        format: "%02d:%02d", calendar.component(.hour, from: at),
        calendar.component(.minute, from: at))
      if count > 0 { result.append(ReviewAlert(day: date, time: time, count: count)) }
    }
    return result
  }

  func request() -> UNNotificationRequest {
    let parts = day.split(separator: "-").compactMap { Int($0) }
    let at = time.split(separator: ":").compactMap { Int($0) }
    var date = DateComponents(
      year: parts[0], month: parts[1], day: parts[2],
      hour: at[0], minute: at[1])
    date.calendar = Calendar(identifier: .gregorian)
    let content = UNMutableNotificationContent()
    content.title = "纸页 · 今日复习"
    content.body = body
    content.threadIdentifier = Self.prefix
    return UNNotificationRequest(
      identifier: id, content: content,
      trigger: UNCalendarNotificationTrigger(dateMatching: date, repeats: false))
  }
}

// Keep notification APIs behind a small interface. The verification app uses
// an in-memory center so running its tests never requests or grants permission.
@MainActor protocol ReviewCenter: AnyObject {
  func permission(request: Bool) async throws -> String
  func pending() async -> [UNNotificationRequest]
  func delivered() async -> [UNNotificationRequest]
  func removePending(_ ids: [String])
  func removeDelivered(_ ids: [String])
  func schedule(_ request: UNNotificationRequest) async throws
}

@MainActor final class MacReviewCenter: ReviewCenter {
  private let center = UNUserNotificationCenter.current()
  func permission(request: Bool) async throws -> String {
    let status = await center.notificationSettings().authorizationStatus
    switch status {
    case .notDetermined:
      if !request { return "unknown" }
      return try await center.requestAuthorization(options: [.alert]) ? "allowed" : "denied"
    case .authorized, .provisional: return "allowed"
    default: return "denied"
    }
  }
  func pending() async -> [UNNotificationRequest] { await center.pendingNotificationRequests() }
  func delivered() async -> [UNNotificationRequest] {
    await center.deliveredNotifications().map(\.request)
  }
  func removePending(_ ids: [String]) {
    center.removePendingNotificationRequests(withIdentifiers: ids)
  }
  func removeDelivered(_ ids: [String]) {
    center.removeDeliveredNotifications(withIdentifiers: ids)
  }
  func schedule(_ request: UNNotificationRequest) async throws { try await center.add(request) }
}

@MainActor final class ReviewAlerts {
  let center: ReviewCenter
  private let preferences: UserDefaults
  private let key = "reviewNotificationDates"
  private var next: ReviewData?
  private var updating = false
  var onIssue: ((String) -> Void)?
  var running: Bool { updating }

  init(center: ReviewCenter, preferences: UserDefaults) {
    self.center = center
    self.preferences = preferences
  }

  // Serialize OS requests. If a second edit lands while scheduling, reconcile
  // against the latest state before finishing, including after a cancellation.
  func update(_ state: ReviewData) {
    if !state.reminder.enabled && !updating && preferences.object(forKey: key) == nil { return }
    next = state
    guard !updating else { return }
    updating = true
    Task {
      while let state = next {
        next = nil
        do { try await reconcile(state) } catch { onIssue?("系统提醒暂时未更新，复习进度已保存在本机") }
      }
      updating = false
    }
  }

  func reconcile(
    _ state: ReviewData, now: Date = Date(),
    calendar: Calendar = Calendar(identifier: .gregorian)
  ) async throws {
    let allowed =
      state.reminder.enabled ? try await center.permission(request: false) == "allowed" : false
    let pending = await center.pending().filter { $0.identifier.hasPrefix(ReviewAlert.prefix) }
    let delivered = await center.delivered().filter { $0.identifier.hasPrefix(ReviewAlert.prefix) }
    let today = ReviewAlert.dayString(now, calendar)
    let todayID = ReviewAlert.prefix + today
    let minute = String(
      format: "%02d:%02d", calendar.component(.hour, from: now),
      calendar.component(.minute, from: now))
    let previous = preferences.dictionary(forKey: key) as? [String: String] ?? [:]
    // Remember a passed reminder even after it was dismissed. Editing the
    // time later in the day must not generate a second banner for today.
    let sent =
      delivered.contains { $0.identifier == todayID }
      || (previous[today].map { $0 <= minute } ?? false)
    let plan = allowed ? ReviewAlert.plan(state, now: now, calendar: calendar, skipToday: sent) : []
    let wanted = Set(plan.map(\.id))
    let obsolete = pending.map(\.identifier).filter { !wanted.contains($0) }
    if !obsolete.isEmpty { center.removePending(obsolete) }
    let count = state.items.filter { !$0.paused && $0.due <= today }.count
    let stale = delivered.filter {
      !allowed || $0.identifier != todayID || count == 0
        || $0.content.body != ReviewAlert(day: today, time: minute, count: count).body
    }.map(\.identifier)
    if !stale.isEmpty { center.removeDelivered(stale) }
    var dates: [String: String] = sent ? [today: "00:00"] : [:]
    defer {
      if dates.isEmpty && !state.reminder.enabled {
        preferences.removeObject(forKey: key)
      } else {
        preferences.set(dates, forKey: key)
      }
    }
    let existing = Dictionary(uniqueKeysWithValues: pending.map { ($0.identifier, $0) })
    for alert in plan {
      if next != nil { break }
      let request = alert.request()
      if existing[alert.id]?.content.body != alert.body
        || existing[alert.id]?.trigger != request.trigger
      {
        try await center.schedule(request)
      }
      dates[alert.day] = alert.time
    }
    if state.reminder.enabled && !allowed {
      onIssue?("macOS 通知未开启，仍可在复习图标上查看到期数")
    }
  }
}
