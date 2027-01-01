import Foundation

/// Decides on the iPhone what the watch may have. The watch shares the widget's key.
@MainActor
final class WatchKeeper {
  /// What the last finished age check found, for when the watch wakes the app in the background.
  static let gateName = "watchGate"
  /// How long a page sent from the watch waits for the app to come forward.
  static let patience: TimeInterval = 600

  private let api: API
  private let keys: WidgetKeys
  private let source: AgeSource?
  private let now: () -> Date
  private var page: (path: String, at: Date)?
  /// Whether this launch's age check is over.
  private var checked: WatchPass.Gate?

  init(
    api: API, keys: WidgetKeys, source: AgeSource?, now: @escaping () -> Date = Date.init
  ) {
    self.api = api
    self.keys = keys
    self.source = source
    self.now = now
  }

  private var vault: Vault { api.vault }

  /// Notes how the app's own age check came out. True when that is news.
  @discardableResult
  func settled(_ state: Age.State) -> Bool {
    let gate: WatchPass.Gate
    switch state {
    case .passed: gate = .open
    case .tooYoung: gate = .tooYoung
    case .checking, .failed, .needsApp: return false
    }
    let was = checked ?? vault.load(WatchPass.Gate.self, Self.gateName)
    checked = gate
    vault.save(gate, Self.gateName)
    return was != gate
  }

  private func gate() async -> WatchPass.Gate {
    if let checked { return checked }
    guard let source else { return .open }
    if let kept = vault.load(WatchPass.Gate.self, Self.gateName) { return kept }
    // The check itself needs the app on screen.
    return await source.applies() ? .waiting : .open
  }

  /// What the watch may have now, without asking the server.
  func pass() async -> WatchPass {
    keys.check(vault)
    return WatchPass(gate: await gate(), key: WidgetKey.current(in: vault), site: api.site.name)
  }

  func answer(_ ask: WatchAsk) async -> WatchPass {
    switch ask {
    case .open(let path):
      page = (path, now())
    case .pass(let refused):
      if let refused, let held = WidgetKey.held(in: vault), held.mark == refused {
        WidgetKey.drop(held, in: vault)
      }
      if await gate() == .open, api.credential != nil, WidgetKey.current(in: vault) == nil,
        let catalog = try? await api.catalog()
      {
        await keys.sync(api, catalog)
      }
    }
    return await pass()
  }

  /// The page the watch sent, once.
  func take() -> String? {
    defer { page = nil }
    guard let page, now().timeIntervalSince(page.at) < Self.patience else { return nil }
    return page.path
  }
}
