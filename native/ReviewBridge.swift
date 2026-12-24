import AppKit
import UserNotifications

// Only the trusted reader's main frame can call handle. Reviews use an
// independent queue so indexing or changing a notebook cannot block them.
@MainActor final class ReviewBridge: NSObject, UNUserNotificationCenterDelegate {
  private let queue = DispatchQueue(label: "local.zhiye.reviews", qos: .userInitiated)
  private let store: ReviewStore
  let alerts: ReviewAlerts
  private let send: (String, String) -> Void
  private var ready = false
  private var showOnLaunch = false
  private var writing = 0
  private var reported = ""
  var saving: Bool { writing > 0 || alerts.running }

  init(support: URL, send: @escaping (String, String) -> Void) {
    store = ReviewStore(support: support)
    self.send = send
    #if PREVIEW_TEST
      alerts = ReviewAlerts(center: TestReviewCenter(), preferences: .standard)
    #else
      alerts = ReviewAlerts(center: MacReviewCenter(), preferences: .standard)
    #endif
    super.init()
    #if !PREVIEW_TEST
      UNUserNotificationCenter.current().delegate = self
    #endif
    alerts.onIssue = { [weak self] message in
      guard let self, reported != message else { return }
      reported = message
      send("reviewIssue", message)
    }
    for event in [
      Notification.Name.NSCalendarDayChanged, .NSSystemTimeZoneDidChange,
      .NSSystemClockDidChange, NSApplication.didBecomeActiveNotification,
    ] {
      NotificationCenter.default.addObserver(
        self, selector: #selector(resume(_:)), name: event, object: nil)
    }
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(resume(_:)), name: NSWorkspace.didWakeNotification, object: nil)
  }

  @objc private func resume(_ event: Notification) {
    if ready { send("reviewRefresh", "") }
  }

  func showDue() {
    if ready { send("reviewOpen", "") } else { showOnLaunch = true }
  }

  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler:
      @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list])
  }

  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler:
      @escaping () -> Void
  ) {
    let open =
      response.notification.request.identifier.hasPrefix(ReviewAlert.prefix)
      && response.actionIdentifier == UNNotificationDefaultActionIdentifier
    DispatchQueue.main.async { [weak self] in
      if open { self?.showDue() }
      completionHandler()
    }
  }

  func handle(_ action: String, _ params: [String: Any], reply: @escaping (Any?, String?) -> Void) {
    switch action {
    case "reviewStatus", "reviewRequest":
      Task {
        do {
          let status = try await alerts.center.permission(request: action == "reviewRequest")
          if status == "allowed" { reported = "" }
          reply(status, nil)
        } catch { reply(nil, "暂时无法获取通知权限，请检查系统设置") }
      }
    case "reviewLoad", "reviewSave":
      let writingNow = action == "reviewSave"
      let data = params["state"] as? String
      let revision = params["revision"] as? String
      if writingNow { writing += 1 }
      queue.async { [store] in
        let result = Result { () -> (ReviewData, String) in
          if writingNow {
            guard let data, let revision else { throw ReaderError.message("缺少复习数据") }
            let state = try store.save(data, replacing: revision)
            return (state, "")
          }
          let state = try store.load()
          return (state, try state.json())
        }
        DispatchQueue.main.async { [self] in
          if writingNow { writing -= 1 }
          switch result {
          case .success(let (state, json)):
            alerts.update(state)
            if writingNow { reply(true, nil) } else { reply(json, nil) }
          case .failure(let error):
            reply(nil, error.localizedDescription)
          }
          if !writingNow {
            ready = true
            if showOnLaunch {
              showOnLaunch = false
              showDue()
            }
          }
        }
      }
    default: reply(nil, "未知复习操作")
    }
  }
}
