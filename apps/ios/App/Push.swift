import UIKit
import UserNotifications

/// Turn alerts through APNs.
@MainActor
final class Push: ObservableObject {
  @Published private(set) var state: PushState = .none
  @Published private(set) var busy = false
  var changed: ((PushState) -> Void)?

  private let api: API
  private var token: String?
  private var waiting: [CheckedContinuation<String?, Never>] = []
  private var registered: String?
  /// The player's own choice on this phone, kept across sign-ins.
  private let wanted = "push"

  init(api: API) { self.api = api }

  static var environment: String {
    #if DEBUG
      return "sandbox"
    #else
      return "production"
    #endif
  }

  private var center: UNUserNotificationCenter { .current() }

  private func set(_ s: PushState) {
    guard s != state else { return }
    state = s
    changed?(s)
  }

  private func allowed() async -> UNAuthorizationStatus {
    await center.notificationSettings().authorizationStatus
  }

  /// Reads where things stand and registers again when the player wants alerts.
  @discardableResult
  func refresh(player: Bool) async -> PushState {
    guard player, let session = api.credential?.token else {
      registered = nil
      set(.none)
      badge(0)
      return state
    }
    guard let s = try? await api.push() else { return state }
    guard s.available else {
      set(.none)
      return state
    }
    let auth = await allowed()
    if auth == .denied {
      set(.blocked)
    } else if auth == .notDetermined || !UserDefaults.standard.bool(forKey: wanted) {
      set(.off)
    } else if registered == session && s.on {
      set(.on)
    } else {
      set(await register() ? .on : .off)
    }
    return state
  }

  func enable() async -> PushState {
    busy = true
    defer { busy = false }
    let ok = (try? await center.requestAuthorization(options: [.alert, .badge, .sound])) ?? false
    guard ok else {
      set(await allowed() == .denied ? .blocked : .off)
      return state
    }
    UserDefaults.standard.set(true, forKey: wanted)
    set(await register() ? .on : .off)
    return state
  }

  func disable() async -> PushState {
    busy = true
    defer { busy = false }
    UserDefaults.standard.set(false, forKey: wanted)
    registered = nil
    try? await api.pushOff()
    badge(0)
    set(.off)
    return state
  }

  private func register() async -> Bool {
    guard let session = api.credential?.token, let t = await deviceToken() else { return false }
    do {
      let s = try await api.pushOn(token: t, environment: Push.environment)
      registered = session
      return s.on
    } catch {
      Journal.note("push registration failed: \((error as? APIError)?.status ?? 0)")
      return false
    }
  }

  private func deviceToken() async -> String? {
    if let token { return token }
    #if DEBUG
      // Simulators on CI runners may get no token from Apple. A local server only logs.
      if !api.site.secure { return String(repeating: "ab", count: 32) }
    #endif
    return await withCheckedContinuation { c in
      waiting.append(c)
      guard waiting.count == 1 else { return }
      UIApplication.shared.registerForRemoteNotifications()
      Task {
        try? await Task.sleep(nanoseconds: 10_000_000_000)
        got(nil)
      }
    }
  }

  func got(_ data: Data?) {
    if let data { token = data.map { String(format: "%02x", $0) }.joined() }
    let all = waiting
    waiting = []
    for c in all { c.resume(returning: token) }
  }

  func badge(_ n: Int) {
    center.setBadgeCount(state == .on ? n : 0) { _ in }
  }

  func seen(_ table: String) async {
    let ids = await center.deliveredNotifications()
      .filter { Push.table(in: $0.request.content.userInfo) == table }.map(\.request.identifier)
    if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
  }

  nonisolated static func table(in info: [AnyHashable: Any]) -> String? {
    ((info["zolvery"] as? [String: Any])?["table"] as? String).flatMap { Site.validID($0) ? $0 : nil }
  }

  nonisolated static func path(in info: [AnyHashable: Any]) -> String? {
    if let p = (info["zolvery"] as? [String: Any])?["path"] as? String, Site.validPage(p) { return p }
    return table(in: info).map { Site.path(table: $0) }
  }
}
