import SwiftUI
import UIKit
import WebKit

/// The conversation the chat screens live in: Messages, or a stand-in for tests.
@MainActor
protocol Conversation: AnyObject {
  /// Names this chat on this device.
  var key: String { get }
  func expand()
  func collapse()
  /// Sends at once. Throws when Messages wants a fresh touch.
  func send(_ bubble: Bubble) async throws
  /// Puts the bubble in the compose field.
  func stage(_ bubble: Bubble) async throws
  func stage(text: String) async throws
  func openApp(_ path: String)
}

@MainActor
final class ChatModel: ObservableObject {
  enum Screen: Equatable {
    case picker
    case lobby(String)
    case table(String)
    case gone(title: String, text: String)
  }
  enum Delivery: Equatable {
    case idle, sending, sent, staged, needsTap
    case failed(String)
  }

  @Published var screen: Screen = .picker
  @Published var expanded = false
  @Published var actor: Actor?
  @Published var tables: [TableSummary] = []
  @Published var problem: String?
  @Published var offline = false
  @Published var opening: String?
  @Published var turns = Turns()
  @Published var delivery: Delivery = .idle
  @Published var host: WebHost?
  /// A page shown over the table, such as the terms.
  @Published var aside: WebHost?

  let api: API
  weak var conversation: Conversation?
  private let store: WKWebsiteDataStore
  private var hasPreviews = true

  init(api: API = API(), store: WKWebsiteDataStore? = nil) {
    self.api = api
    self.store = store ?? .default()
  }

  /// What the last bubble said, to tell when the table has moved on from it.
  private var offered: Bubble?

  var game: ChatGame? {
    if case .lobby(let g) = screen { return ChatGame.find(g) }
    return turns.table.flatMap { ChatGame.find($0.game) }
  }

  private var bubble: Bubble? { game.flatMap { turns.bubble(game: $0.name) } }

  // MARK: Picker

  private var recent: [String] {
    (api.vault.load([String: [String]].self, "chats") ?? [:])[conversation?.key ?? ""] ?? []
  }

  private func remember(_ id: String) {
    guard let key = conversation?.key else { return }
    var all = api.vault.load([String: [String]].self, "chats") ?? [:]
    if all.count > 30 && all[key] == nil { all = [:] }
    all[key] = Array(([id] + (all[key] ?? []).filter { $0 != id }).prefix(10))
    api.vault.save(all, "chats")
  }

  func refresh() async {
    do {
      actor = try await api.actor()
      let mine = recent
      func rank(_ t: TableSummary) -> Int {
        (mine.contains(t.id) ? 0 : 2) + (t.myTurn ? 0 : 1)
      }
      let all = try await api.tables()
      tables = all.filter { ChatGame.find($0.game) != nil }.sorted { rank($0) < rank($1) }
      offline = false
    } catch let e as APIError {
      offline = e.offline
    } catch {}
  }

  func pick(_ game: ChatGame) {
    guard opening == nil else { return }
    problem = nil
    // The site asks a newcomer for a name or a sign-in, whichever it allows.
    if api.credential == nil { return lobby(game.id) }
    opening = game.id
    Task {
      defer { opening = nil }
      do {
        let t = try await api.open(game.id)
        show(t.id, known: t)
      } catch let e as APIError where e.needsSite {
        lobby(game.id)
      } catch {
        problem = error.localizedDescription
      }
    }
  }

  func signIn() {
    var next = "/"
    switch screen {
    case .table(let id): next = Site.path(table: id)
    case .lobby(let g): next = "/play/\(g)?mode=online"
    default: break
    }
    conversation?.openApp(Site.signIn(next: next))
  }

  // MARK: Table

  /// Catches up with the table, in case the hidden web view fell behind.
  func catchUp(_ id: String) {
    guard screen == .table(id) else { return }
    Task {
      if let t = try? await api.table(id), screen == .table(id) { take(t, action: nil) }
    }
  }

  func show(_ id: String, known: TableState? = nil) {
    if screen == .table(id), host != nil {
      conversation?.expand()
      return
    }
    closeWeb()
    turns = Turns(table: known, me: actor?.id)
    delivery = .idle
    screen = .table(id)
    remember(id)
    conversation?.expand()
    let h = makeHost()
    host = h
    h.load(Site.path(table: id))
    if known == nil {
      Task {
        if actor == nil { actor = try? await api.actor() }
        turns.me = turns.me ?? actor?.id
        do {
          let t = try await api.table(id)
          if screen == .table(id) { take(t, action: nil) }
        } catch let e as APIError where [403, 404, 410].contains(e.status) {
          if screen == .table(id) { gone(e.status, e.message) }
        } catch {}
      }
    }
  }

  private func lobby(_ game: String) {
    closeWeb()
    turns = Turns(me: actor?.id)
    delivery = .idle
    screen = .lobby(game)
    conversation?.expand()
    let h = makeHost()
    host = h
    h.load("/play/\(game)?mode=online")
  }

  func back() {
    closeWeb()
    screen = .picker
    turns = Turns()
    delivery = .idle
    Task { await refresh() }
  }

  func resume() {
    host?.resume()
    Task { await refresh() }
  }

  func closeWeb() {
    host?.close()
    host = nil
    closeAside()
  }

  func closeAside() {
    aside?.close()
    aside = nil
  }

  private func makeHost() -> WebHost {
    let h = WebHost(site: api.site, chat: true, store: store)
    h.allows = { [weak self] p in self?.allows(p) ?? true }
    h.onLeave = { [weak self] p in self?.leave(to: p) }
    h.onEvent = { [weak self] e in self?.hear(e) }
    return h
  }

  private func allows(_ p: String) -> Bool {
    switch screen {
    case .table(let id): return Site.table(inPath: p) == id
    case .lobby(let g): return p.hasPrefix("/play/\(g)") || Site.table(inPath: p) != nil
    default: return true
    }
  }

  private func leave(to p: String) {
    let page = String(p.split(separator: "?").first ?? "")
    if page.hasPrefix("/signin") || page.hasPrefix("/api/auth") || page == "/welcome" {
      host?.settle()
      signIn()
    } else if ["/terms", "/privacy"].contains(page) || page.hasPrefix("/players/") {
      host?.settle()
      closeAside()
      let a = WebHost(site: api.site, chat: true, store: store)
      a.allows = { !$0.hasPrefix("/signin") && !$0.hasPrefix("/api/auth") }
      a.onLeave = { [weak self] _ in self?.signIn() }
      aside = a
      a.load(p)
    } else if let id = Site.table(inPath: p) {
      show(id)
    } else {
      back()
    }
  }

  private func hear(_ e: BridgeEvent) {
    switch e {
    case .route(let p):
      if case .lobby = screen, let id = Site.table(inPath: p) { adopt(id) }
    case .session(let id, _):
      turns.me = id
      if id != actor?.id { Task { actor = try? await api.actor() } }
    case .table(let t, let action):
      if case .lobby = screen, action == "open" { adopt(t.id) }
      if screen == .table(t.id) { take(t, action: action) }
    case .moved(let m):
      if turns.moved(m) { deliver(auto: true) }
    case .left: back()
    case .unavailable(let status, let reason):
      if [403, 404, 410].contains(status) { gone(status, reason) }
    case .share(let url):
      guard api.site.owns(url) else { return }
      if let id = api.site.table(in: url), screen == .table(id) {
        deliver(auto: false)
      } else {
        Task { try? await conversation?.stage(text: url.absoluteString) }
      }
    case .ready, .auth, .orientation: break
    }
  }

  /// Follows a table the site opened, in the same web view.
  private func adopt(_ id: String) {
    screen = .table(id)
    remember(id)
  }

  private func take(_ t: TableState, action: String?) {
    guard ChatGame.find(t.game) != nil else {
      closeWeb()
      screen = .gone(
        title: "This game isn't in Messages yet",
        text: "Open the link in the Zolvery app or a browser to play.")
      return
    }
    if turns.take(t, action: action) {
      deliver(auto: true)
    } else if delivery != .sending, bubble != offered {
      delivery = .idle
    }
  }

  private func gone(_ status: Int, _ reason: String) {
    closeWeb()
    switch status {
    case 403:
      screen = .gone(
        title: "You can't be at this table",
        text: reason.isEmpty ? "Someone here may have blocked the other." : reason)
    case 410:
      screen = .gone(title: "This game was removed", text: "This table has closed.")
    default:
      screen = .gone(
        title: "This table has closed", text: "Tables close when everyone leaves or time runs out.")
    }
  }

  // MARK: Sending

  private func picture(for b: Bubble, game: ChatGame) async -> UIImage? {
    if hasPreviews {
      if let d = await api.preview(b.path), let p = UIImage(data: d) {
        return p
      }
      hasPreviews = false
    }
    if game.open, turns.table?.match != nil {
      // Let the piece land first.
      try? await Task.sleep(nanoseconds: 450_000_000)
      if let s = await host?.snapshot() { return Card.fit(s) }
    }
    return Card.icon(GameIcon.image(game.id))
  }

  func deliver(auto: Bool) {
    guard delivery != .sending, let game, let made = bubble, let conversation else { return }
    delivery = .sending
    offered = made
    let at = screen
    Task {
      var b = made
      b.image = await picture(for: b, game: game)?.jpegData(compressionQuality: 0.85)
      do {
        try await conversation.send(b)
        Journal.note(auto ? "sent after a move" : "sent from the button")
        guard screen == at else { return }
        delivery = bubble == made ? .sent : .idle
        // Messages may hold the bubble in the compose field, which the open sheet covers.
        conversation.collapse()
      } catch {
        let e = error as NSError
        Journal.note("send refused (\(auto ? "auto" : "button")): \(e.domain) \(e.code)")
        guard screen == at else { return }
        if auto {
          delivery = bubble == made ? .needsTap : .idle
          return
        }
        do {
          try await conversation.stage(b)
          Journal.note("staged in the compose field")
          delivery = bubble == made ? .staged : .idle
          conversation.collapse()
        } catch {
          delivery = .failed("Couldn't send that. Try again.")
        }
      }
    }
  }

  /// The player sent a bubble from the compose field.
  func dispatched(_ id: String) {
    if screen == .table(id), delivery == .staged { delivery = .sent }
  }

  /// The player took a bubble back out of the compose field.
  func withdrawn(_ id: String) {
    if screen == .table(id), (delivery == .sent || delivery == .staged) { delivery = .idle }
  }

  func sendLink() {
    guard let t = turns.table else { return }
    let link = api.site.url(Site.path(table: t.id, match: t.match)).absoluteString
    Task {
      do {
        try await conversation?.stage(text: link)
        conversation?.collapse()
      } catch {
        delivery = .failed("Couldn't add the link.")
      }
    }
  }
}

/// Draws bubble pictures at one size.
enum Card {
  static let size = CGSize(width: 600, height: 400)

  private static func draw(_ paint: (CGRect) -> Void) -> UIImage {
    let f = UIGraphicsImageRendererFormat()
    f.scale = 1
    f.opaque = true
    return UIGraphicsImageRenderer(size: size, format: f).image { c in
      UIColor(red: 0.953, green: 0.953, blue: 0.961, alpha: 1).setFill()
      c.fill(CGRect(origin: .zero, size: size))
      paint(CGRect(origin: .zero, size: size))
    }
  }

  static func fit(_ image: UIImage) -> UIImage {
    draw { box in
      let area = box.insetBy(dx: 24, dy: 16)
      let s = min(area.width / image.size.width, area.height / image.size.height)
      let w = image.size.width * s
      let h = image.size.height * s
      image.draw(in: CGRect(x: box.midX - w / 2, y: box.midY - h / 2, width: w, height: h))
    }
  }

  static func icon(_ image: UIImage?) -> UIImage? {
    guard let image else { return nil }
    return draw { box in
      let r = CGRect(x: box.midX - 110, y: box.midY - 110, width: 220, height: 220)
      UIBezierPath(roundedRect: r, cornerRadius: 48).addClip()
      image.draw(in: r)
    }
  }
}
