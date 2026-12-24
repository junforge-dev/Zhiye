import UserNotifications

@MainActor final class TestReviewCenter: ReviewCenter {
  var status = "unknown"
  var grant = false
  var prompts = 0
  var scheduled: [String: UNNotificationRequest] = [:]
  var sent: [String: UNNotificationRequest] = [:]
  var scheduledCount = 0
  var fail = false
  func permission(request: Bool) async throws -> String {
    if status == "unknown" && request {
      prompts += 1
      status = grant ? "allowed" : "denied"
    }
    return status
  }
  func pending() async -> [UNNotificationRequest] { Array(scheduled.values) }
  func delivered() async -> [UNNotificationRequest] { Array(sent.values) }
  func removePending(_ ids: [String]) { for id in ids { scheduled[id] = nil } }
  func removeDelivered(_ ids: [String]) { for id in ids { sent[id] = nil } }
  func schedule(_ request: UNNotificationRequest) async throws {
    if fail { throw CocoaError(.fileWriteUnknown) }
    scheduledCount += 1
    scheduled[request.identifier] = request
  }
}
