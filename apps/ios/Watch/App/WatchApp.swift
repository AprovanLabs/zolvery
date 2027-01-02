import SwiftUI
import UserNotifications
import WatchConnectivity
import WatchKit

@main
struct ZolveryWatchApp: App {
  @WKApplicationDelegateAdaptor(WatchDelegate.self) private var delegate

  var body: some Scene {
    WindowGroup { WatchRoot(model: WatchDelegate.model, icons: WatchDelegate.icons) }
  }
}

@MainActor
final class WatchDelegate: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {
  private static let api = WidgetAPI(surface: WatchFit.surface)
  static let model: WatchModel = {
    let shelf = WidgetShelf()
    let table = WidgetTable(api: api, shelf: shelf, swaps: false)
    let vault = api.api.vault
    #if DEBUG
      if let phone = WatchLaunch.phone(shelf, vault) {
        return WatchModel(table: table, shelf: shelf, vault: vault, phone: phone)
      }
    #endif
    return WatchModel(table: table, shelf: shelf, vault: vault, phone: PhoneLink())
  }()
  static let icons = WatchIcons(api: api.api)

  func applicationDidFinishLaunching() {
    UNUserNotificationCenter.current().delegate = self
  }

  /// The iPhone sent something while the app slept.
  func handle(_ tasks: Set<WKRefreshBackgroundTask>) {
    for task in tasks {
      if let link = task as? WKWatchConnectivityRefreshBackgroundTask {
        Task {
          await PhoneLink.shared?.drain()
          link.setTaskCompletedWithSnapshot(false)
        }
      } else {
        task.setTaskCompletedWithSnapshot(false)
      }
    }
  }

  // These take completion handlers, called on the main thread. The async forms finish on
  // a background thread, where the system aborts the app.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    DispatchQueue.main.async {
      MainActor.assumeIsolated { _ = Task { await WatchDelegate.model.refresh() } }
      done([.banner, .list, .sound])
    }
  }

  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let z = response.notification.request.content.userInfo["zolvery"] as? [String: Any]
    let news = z?.compactMapValues { $0 as? String }
    DispatchQueue.main.async {
      if let news { MainActor.assumeIsolated { WatchDelegate.model.open(["zolvery": news]) } }
      done()
    }
  }
}

/// Talks to the Zolvery app on the paired iPhone.
@MainActor
final class PhoneLink: NSObject, WatchPhone, WCSessionDelegate {
  static weak var shared: PhoneLink?
  var heard: (WatchPass) -> Void = { _ in }
  private let session = WCSession.default
  private var started = false

  override init() {
    super.init()
    Self.shared = self
  }

  func start() {
    guard !started else { return }
    started = true
    session.delegate = self
    session.activate()
  }

  func ask(_ what: WatchAsk) async -> WatchPass? {
    start()
    // The session takes a moment to come up after launch.
    for _ in 0..<10 where session.activationState != .activated {
      try? await Task.sleep(nanoseconds: 200_000_000)
    }
    for _ in 0..<5 where !session.isReachable {
      try? await Task.sleep(nanoseconds: 200_000_000)
    }
    guard session.activationState == .activated, session.isReachable else { return nil }
    let session = session
    let message = what.message
    return await withCheckedContinuation { c in
      let once = Once(c)
      session.sendMessage(
        message, replyHandler: { @Sendable in once.finish(WatchPass($0)) },
        errorHandler: { @Sendable _ in once.finish(nil) })
      Task {
        try? await Task.sleep(nanoseconds: 12_000_000_000)
        once.finish(nil)
      }
    }
  }

  func drain() async {
    start()
    for _ in 0..<25 where session.activationState != .activated || session.hasContentPending {
      try? await Task.sleep(nanoseconds: 200_000_000)
    }
    try? await Task.sleep(nanoseconds: 200_000_000)
  }

  private final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var c: CheckedContinuation<WatchPass?, Never>?
    init(_ c: CheckedContinuation<WatchPass?, Never>) { self.c = c }
    func finish(_ pass: WatchPass?) {
      lock.lock()
      let c = self.c
      self.c = nil
      lock.unlock()
      c?.resume(returning: pass)
    }
  }

  nonisolated func session(
    _ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?
  ) {
    guard state == .activated, let pass = WatchPass(session.receivedApplicationContext) else { return }
    Task { @MainActor in heard(pass) }
  }

  nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
    guard let pass = WatchPass(context) else { return }
    Task { @MainActor in heard(pass) }
  }

  nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    guard let pass = WatchPass(message) else { return }
    Task { @MainActor in heard(pass) }
  }

  nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
    guard session.isReachable else { return }
    Task { @MainActor in await WatchDelegate.model.resume() }
  }
}
