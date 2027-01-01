import CryptoKit
import Foundation
import WidgetKit

// Level 2 of the widget contract, described in docs/widget-contract.md.

/// In the catalog while the server may give widgets a key.
struct WidgetOffer: Codable, Equatable {
  var keys: Bool
}

/// Lets this device's widgets act for the player. It opens the widget routes and nothing else.
struct WidgetKey: Codable, Equatable {
  var key: String
  /// Milliseconds since the epoch.
  var expires: Double
  /// A digest of the session it came from.
  var session: String

  static let name = "widgetKey"
  /// The `kind` of the one widget.
  static let kind = "game"

  static func valid(_ key: String) -> Bool { key.count == 43 && Site.validID(key) }

  static func digest(_ secret: String) -> String {
    SHA256.hash(data: Data(secret.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  /// Marks what was fetched with this key.
  var mark: String { Self.digest(key) }
  func good(at now: Date = Date()) -> Bool { expires > now.timeIntervalSince1970 * 1000 }

  static func held(in vault: Vault) -> WidgetKey? { vault.forWidget.load(WidgetKey.self, name) }

  static func keep(_ key: WidgetKey?, in vault: Vault) { vault.forWidget.save(key, name) }

  /// The key a widget may send now.
  static func current(in vault: Vault) -> WidgetKey? { held(in: vault).flatMap { $0.good() ? $0 : nil } }

  /// Forgets a key the server refused, unless another has taken its place.
  static func drop(_ key: WidgetKey, in vault: Vault) {
    if held(in: vault)?.key == key.key { keep(nil, in: vault) }
  }

  static func reload() { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
}
