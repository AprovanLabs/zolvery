import Foundation

/// What the iPhone tells the watch. Neither the session nor an age range leaves the iPhone.
struct WatchPass: Codable, Equatable {
  enum Gate: String, Codable {
    /// The iPhone's age check let the player through, or doesn't apply.
    case open
    /// The check applies and has to be passed in the iPhone app.
    case waiting
    case tooYoung
  }

  var gate: Gate
  var key: WidgetKey?
  /// The site this pass is for.
  var site: String

  private static let field = "pass"

  init(gate: Gate, key: WidgetKey? = nil, site: String = Site.current.name) {
    self.gate = gate
    // The watch has no session to compare a digest with.
    self.key = gate == .open ? key.map { WidgetKey(key: $0.key, expires: $0.expires, session: "") } : nil
    self.site = site
  }

  init?(_ message: [String: Any], site: String = Site.current.name) {
    guard let data = message[Self.field] as? Data,
      let pass = try? JSONDecoder().decode(WatchPass.self, from: data), pass.site == site
    else { return nil }
    self.init(
      gate: pass.gate, key: pass.key.flatMap { WidgetKey.valid($0.key) && $0.good() ? $0 : nil },
      site: site)
  }

  var message: [String: Any] {
    (try? JSONEncoder().encode(self)).map { [Self.field: $0] } ?? [:]
  }
}

/// What the watch asks of the iPhone.
enum WatchAsk: Equatable {
  /// The current pass. `refused` marks a key the server turned down.
  case pass(refused: String?)
  /// A page to open when the iPhone app next comes forward.
  case open(String)

  /// The Handoff activity that carries a page to the iPhone.
  static let activity = "app.aprovan.zolvery.continue"

  var message: [String: Any] {
    switch self {
    case .pass(let refused): ["ask": "pass", "refused": refused ?? ""]
    case .open(let path): ["ask": "open", "path": path]
    }
  }

  init?(_ message: [String: Any]) {
    switch message["ask"] as? String {
    case "pass":
      let refused = message["refused"] as? String ?? ""
      self = .pass(refused: refused.isEmpty ? nil : refused)
    case "open":
      guard let path = message["path"] as? String, Site.validPage(path) else { return nil }
      self = .open(path)
    default: return nil
    }
  }
}
