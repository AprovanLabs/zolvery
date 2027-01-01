import Foundation

/// Gets the widget its key with the session. Only the app and the Messages extension have this.
@MainActor
final class WidgetKeys {
  static let shared = WidgetKeys()
  static let path = "/api/widget-key"
  /// When this device last asked, and for which session.
  nonisolated static let tried = "widgetKeyTried"
  static let gap: TimeInterval = 180
  static let refusedGap: TimeInterval = 3600

  private struct Tried: Codable {
    var session: String
    var at: Date
    var refused: Bool
  }
  private struct Answer: Decodable {
    var key: String
    var expires: Double
  }

  private let reload: () -> Void
  private let now: () -> Date
  private var asking = false
  private var again = false
  /// The session whose key this launch has confirmed.
  private var confirmed: String?

  init(reload: @escaping () -> Void = WidgetKey.reload, now: @escaping () -> Date = Date.init) {
    self.reload = reload
    self.now = now
  }

  /// Deletes a key that came from another session. True when one went.
  @discardableResult
  static func forgetOthers(_ vault: Vault, reload: () -> Void = WidgetKey.reload) -> Bool {
    guard let held = WidgetKey.held(in: vault) else { return false }
    if let token = Credential.current(in: vault)?.token, WidgetKey.digest(token) == held.session {
      return false
    }
    WidgetKey.keep(nil, in: vault)
    Journal.note("widget key dropped")
    reload()
    return true
  }

  func check(_ vault: Vault) { Self.forgetOthers(vault, reload: reload) }

  /// Has widgets look again, after the player may have moved elsewhere.
  func nudge(_ vault: Vault) {
    if !Self.forgetOthers(vault, reload: reload), WidgetKey.held(in: vault) != nil { reload() }
  }

  /// Brings the key in line with the session and a catalog just fetched. Call it only
  /// once the age check has passed.
  func sync(_ api: API, _ catalog: Catalog) async {
    check(api.vault)
    guard !asking else {
      again = true
      return
    }
    asking = true
    defer { asking = false }
    repeat {
      again = false
      await ask(api, offered: catalog.widget?.keys == true)
    } while again
  }

  private func ask(_ api: API, offered: Bool) async {
    let vault = api.vault
    check(vault)
    let held = WidgetKey.held(in: vault)
    guard offered else {
      if held != nil {
        WidgetKey.keep(nil, in: vault)
        reload()
      }
      return
    }
    guard let token = api.credential?.token else { return }
    let session = WidgetKey.digest(token)
    if let held, held.good(at: now()), confirmed == session { return }
    if let t = vault.load(Tried.self, Self.tried), t.session == session {
      let since = now().timeIntervalSince(t.at)
      let wait = t.refused ? Self.refusedGap : Self.gap
      // A fresh launch confirms a good key at once.
      let confirming = !t.refused && held?.good(at: now()) == true && confirmed != session
      if since >= 0, since < wait, !confirming { return }
    }
    vault.save(Tried(session: session, at: now(), refused: false), Self.tried)
    if held != nil { confirmed = session }
    do {
      let body: [String: Any] = held.map { ["key": $0.key] } ?? [:]
      let a = try await api.get(Answer.self, Self.path, body: body)
      guard api.credential?.token == token else {
        again = true
        return
      }
      guard WidgetKey.valid(a.key) else { return Journal.note("unreadable widget key") }
      confirmed = session
      let next = WidgetKey(key: a.key, expires: a.expires, session: session)
      guard WidgetKey.held(in: vault) != next else { return }
      WidgetKey.keep(next, in: vault)
      if held?.key != next.key || held?.good(at: now()) == false {
        Journal.note("widget key saved")
        reload()
      }
    } catch let e as APIError where [401, 403, 404].contains(e.status) {
      guard api.credential?.token == token else {
        again = true
        return
      }
      vault.save(Tried(session: session, at: now(), refused: true), Self.tried)
      if WidgetKey.held(in: vault) != nil {
        WidgetKey.keep(nil, in: vault)
        reload()
      }
    } catch {
      // What is held stays. Without a key the gap above spaces out the next try.
    }
  }
}
