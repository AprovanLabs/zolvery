import Combine
import SwiftUI
import UIKit
import WatchConnectivity

/// Talks to the Zolvery app on a paired Apple Watch.
@MainActor
final class WatchLink: NSObject, WCSessionDelegate {
  static let shared = WatchLink()
  private var keeper: WatchKeeper?
  private var watching: AnyCancellable?
  private var sent: WatchPass?

  func start(_ model: AppModel) {
    guard keeper == nil, WCSession.isSupported() else { return }
    let keeper = WatchKeeper(api: model.api, keys: .shared, source: AgeGate.standard())
    self.keeper = keeper
    watching = model.age.$state.sink { [weak self] state in
      Task { @MainActor in
        keeper.settled(state)
        self?.tell()
      }
    }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// Tells the watch when what it may have has changed.
  func tell() {
    guard let keeper else { return }
    let s = WCSession.default
    guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
    Task {
      let pass = await keeper.pass()
      guard pass != sent else { return }
      do {
        try s.updateApplicationContext(pass.message)
        sent = pass
      } catch {
        Journal.note("watch not told: \((error as NSError).code)")
      }
      if s.isReachable { s.sendMessage(pass.message, replyHandler: nil, errorHandler: nil) }
    }
  }

  /// Opens the page the watch sent, once the app is in front.
  func arrive() {
    guard UIApplication.shared.applicationState == .active, let path = keeper?.take() else { return }
    AppModel.shared.open(path)
  }

  /// Handoff brought the same page.
  func forget() { _ = keeper?.take() }

  private func answer(_ ask: WatchAsk) async -> WatchPass? {
    guard let keeper else { return nil }
    // A key from the server may take longer than the watch waits.
    let work = Task<WatchPass?, Never> {
      let pass = await keeper.answer(ask)
      tell()
      return pass
    }
    let pass = await soon(8, work)
    arrive()
    if let pass { return pass }
    return await keeper.pass()
  }

  nonisolated func session(
    _ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?
  ) {
    Task { @MainActor in
      sent = nil
      tell()
    }
  }

  nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}

  nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }

  nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
    Task { @MainActor in
      sent = nil
      tell()
    }
  }

  nonisolated func session(
    _ session: WCSession, didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    guard let ask = WatchAsk(message) else { return replyHandler([:]) }
    Task { @MainActor in replyHandler(await answer(ask)?.message ?? [:]) }
  }
}

extension View {
  /// Lets the watch hand pages to this app.
  func watchLinked() -> some View { modifier(WatchLinked()) }
}

private struct WatchLinked: ViewModifier {
  @Environment(\.scenePhase) private var phase

  func body(content: Content) -> some View {
    content
      .onContinueUserActivity(WatchAsk.activity) { a in
        WatchLink.shared.forget()
        if let path = a.userInfo?["path"] as? String { AppModel.shared.open(path) }
      }
      .onChange(of: phase) { _, now in
        if now == .active {
          Task { WatchLink.shared.arrive() }
          WatchLink.shared.tell()
        }
      }
  }
}
