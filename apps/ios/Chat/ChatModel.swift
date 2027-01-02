import SwiftUI
import UIKit
import WebKit

/// The conversation the chat screens live in: Messages, or a stand-in for tests.
@MainActor
protocol Conversation: AnyObject {
  /// Names this chat on this device.
  var key: String { get }
  /// How many people are in it, this player included.
  var people: Int { get }
  func expand()
  func collapse()
  /// Sends at once. Throws when Messages wants a fresh touch.
  func send(_ bubble: Bubble) async throws
  /// Puts the bubble in the compose field.
  func stage(_ bubble: Bubble) async throws
  func stage(text: String) async throws
  func open(_ link: URL)
}

@MainActor
final class ChatModel: ObservableObject {
  enum Screen: Equatable {
    case picker
    case start(String)
    case table(String)
  }
  enum Delivery: Equatable { case idle, sending, sent, staged, needsTap }

  @Published var screen: Screen = .picker
  @Published var expanded = false {
    didSet {
      guard expanded != oldValue, let host else { return }
      host.style = style
      let s = style
      Task { await host.send("style", ["style": s]) }
    }
  }
  @Published var catalog: Catalog?
  @Published var tables: [TableSummary] = []
  @Published var problem: String?
  @Published var offline = false
  @Published var opening: String?
  @Published var table: ChatTable?
  @Published var delivery: Delivery = .idle
  @Published var host: WebHost?

  let api: API
  let age: AgeGate
  weak var conversation: Conversation?
  private let store: WKWebsiteDataStore
  /// Bubble pictures fetched ahead, newest last.
  private var pictures: [(key: String, task: Task<Data?, Never>)] = []
  /// The bubble last handed to Messages.
  private var offered: Bubble?
  private var dispatchedEarly = false
  /// The session `catalog` was arranged for.
  private var catalogOwner: String?
  /// Whether `catalog` came from the server since this started.
  private var fetched = false
  /// A table chosen before the age check was over.
  private var held: (id: String, path: String?)?

  init(api: API = API(surface: .chat), store: WKWebsiteDataStore? = nil) {
    self.api = api
    self.store = store ?? .default()
    catalog = api.cachedCatalog
    catalogOwner = api.credential?.token
    age = AgeGate(.chat, vault: api.vault)
    age.prepare = { [weak self] in
      guard let self, !expanded else { return }
      conversation?.expand()
      try? await Task.sleep(nanoseconds: 600_000_000)
    }
    age.passed = { [weak self] in
      guard let self else { return }
      if let h = held {
        held = nil
        open(h.id, path: h.path)
      }
      Task { await self.refresh() }
    }
  }

  /// Runs the age check, then loads the games.
  func start() async {
    if age.open { await refresh() } else { await age.run() }
  }

  /// Forgets a table that was waiting on the age check.
  func rest() {
    held = nil
    closeWeb()
    screen = .picker
  }

  private var style: String { expanded ? "expanded" : "compact" }
  var people: Int { max(2, conversation?.people ?? 2) }
  var shelves: [Catalog.Shelf] { catalog?.shelves ?? [] }

  var game: Game? {
    if case .start(let g) = screen { return catalog?.game(g) }
    return table.flatMap { catalog?.game($0.game) }
  }

  // MARK: Picker

  private var recent: [String] {
    (api.vault.load([String: [String]].self, "chats") ?? [:])[conversation?.key ?? ""] ?? []
  }

  private func remember(_ id: String) {
    guard let key = conversation?.key else { return }
    var all = api.vault.load([String: [String]].self, "chats") ?? [:]
    if all[key]?.first == id { return }
    if all.count > 30 && all[key] == nil { all = [:] }
    all[key] = Array(([id] + (all[key] ?? []).filter { $0 != id }).prefix(10))
    api.vault.save(all, "chats")
  }

  func refresh() async {
    WidgetKeys.shared.check(api.vault)
    guard age.open else { return }
    Task { await Install.shared.link(api) }
    do {
      async let list = api.tables()
      let c = try await api.catalog(people: people)
      catalog = c
      catalogOwner = api.credential?.token
      fetched = true
      keyWidgets()
      let mine = recent
      func rank(_ t: TableSummary) -> Int {
        (mine.contains(t.id) ? 0 : 2) + (t.myTurn ? 0 : 1)
      }
      let all = (try? await list) ?? []
      tables = all.filter { c.game($0.game)?.chat != nil }.enumerated()
        .sorted { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }.map(\.element)
      offline = false
    } catch let e as APIError {
      if catalogOwner != api.credential?.token { catalog = api.cachedCatalog }
      offline = e.offline || catalog == nil
    } catch {}
  }

  private func keyWidgets() {
    WidgetKeys.shared.check(api.vault)
    guard age.open, fetched, let catalog else { return }
    Task { await WidgetKeys.shared.sync(api, catalog) }
  }

  func pick(_ game: Game) {
    guard opening == nil, let chat = game.chat else { return }
    problem = nil
    Haptics.play(.tap)
    let n = chat.size(for: people)
    let start = chat.start(players: n)
    // The site asks a newcomer for a name.
    if api.credential == nil { return show(.start(game.slug), start) }
    opening = game.slug
    Task {
      defer { opening = nil }
      do {
        open(try await api.open(game.slug, players: n))
      } catch let e as APIError where e.needsSite {
        show(.start(game.slug), start)
      } catch {
        problem = error.localizedDescription
      }
    }
  }

  // MARK: Table

  func open(_ id: String, path: String? = nil) {
    guard age.open else { return held = (id, path) }
    if screen == .table(id), let host {
      conversation?.expand()
      Task { await host.send("bubble", ["table": id]) }
      return
    }
    remember(id)
    show(.table(id), path ?? Site.path(table: id))
  }

  private func show(_ s: Screen, _ path: String) {
    guard age.open else { return }
    closeWeb()
    screen = s
    conversation?.expand()
    let h = WebHost(site: api.site, surface: .chat, store: store)
    h.style = style
    h.allows = { p in
      Site.table(inPath: p) != nil || Site.parts(p).first == "chat"
    }
    h.onLeave = { [weak self] p in self?.leave(to: p) }
    h.onOutside = { [weak self] url in
      if Site.isOutside(url) { self?.conversation?.open(Site.outsideLink(url)) }
    }
    h.onCall = { [weak self] call in await self?.answer(call) ?? .failure(.failed) }
    h.session.changed = { [weak self] in self?.keyWidgets() }
    host = h
    h.load(path)
  }

  func back() {
    closeWeb()
    screen = .picker
    Task { await refresh() }
  }

  func resume() {
    host?.resume()
    Task { await refresh() }
  }

  func closeWeb() {
    host?.close()
    host = nil
    table = nil
    delivery = .idle
    offered = nil
    pictures = []
  }

  private func leave(to p: String) {
    if Site.isSignIn(p) {
      host?.settle()
      var next = "/"
      switch screen {
      case .table(let id): next = Site.path(table: id)
      case .start(let g): next = "/play/\(g)?mode=online"
      case .picker: break
      }
      conversation?.open(Site.appLink(Site.validPage(p) ? p : Site.signIn(next: next)))
    } else {
      back()
    }
  }

  private func adopt(_ id: String) {
    if case .start = screen {
      screen = .table(id)
      remember(id)
    }
  }

  private func answer(_ call: Call) async -> Reply {
    switch call {
    case .route(let p, _, _):
      if let id = Site.table(inPath: p) {
        adopt(id)
        if screen != .table(id) {
          // The page moved on to another table, such as a rematch at a new one.
          screen = .table(id)
          table = nil
          delivery = .idle
          offered = nil
          remember(id)
        }
      }
    case .session:
      Task { await Install.shared.link(api) }
      keyWidgets()
    case .table(let t):
      take(t)
    case .turnDone(let why, let t):
      take(t)
      WidgetKeys.shared.nudge(api.vault)
      return outcome(await deliver(t, tapped: false, stay: why == .over))
    case .share(let s):
      if let id = s.table, let t = table, t.id == id {
        let o = await deliver(t, tapped: true, stay: false)
        return outcome(o == .needsTap ? .failed : o)
      }
      let words = [s.text, s.url.absoluteString].compactMap { $0 }.joined(separator: "\n")
      return outcome(await stage(text: words))
    case .expand:
      conversation?.expand()
    case .close:
      // Reply before the web view goes.
      Task { back() }
    case .openApp(let p):
      conversation?.open(Site.appLink(p))
    default: break
    }
    return .success([:])
  }

  private func outcome(_ o: Outcome) -> Reply { .success(["outcome": o.rawValue]) }

  private func take(_ t: ChatTable) {
    adopt(t.id)
    guard screen == .table(t.id) else { return }
    if let old = table, old.id == t.id, t.rev < old.rev { return }
    table = t
    if t.seated { remember(t.id) }
    if delivery != .sending, let offered, offered != Bubble(t) {
      delivery = .idle
      self.offered = nil
    }
    if t.seated { _ = picture(for: t) }
  }

  /// A newer bubble for a table arrived while the extension was open.
  func arrived(_ id: String) {
    guard screen == .table(id), let host else {
      Task { await refresh() }
      return
    }
    Task { await host.send("bubble", ["table": id]) }
  }

  // MARK: Sending

  private func picture(for t: ChatTable) -> Task<Data?, Never> {
    let key = "\(t.path) \(t.status) \(t.invite) \(t.players.count) \(t.subcaption)"
    if let hit = pictures.first(where: { $0.key == key }) { return hit.task }
    let api = api
    let icon = catalog?.game(t.game)?.icon
    let path = t.path
    let task = Task<Data?, Never> { @MainActor in
      if let d = await api.preview(path), let i = UIImage(data: d) {
        return Card.shrink(i).jpegData(compressionQuality: 0.85)
      }
      return Card.icon(await Pictures.shared.image(icon))?.jpegData(compressionQuality: 0.85)
    }
    pictures.append((key, task))
    if pictures.count > 4 { pictures.removeFirst() }
    return task
  }

  /// Messages takes a send only soon after a touch, so a slow picture gives way to an older one.
  private func pictureSoon(for t: ChatTable) async -> Data? {
    let task = picture(for: t)
    let earlier = pictures.dropLast().last?.task
    if let got = await within(2, task) { return got }
    if let earlier, let d = await within(0.2, earlier) { return d }
    return Card.icon(Pictures.shared.held(catalog?.game(t.game)?.icon))?.jpegData(compressionQuality: 0.85)
  }

  private func within(_ seconds: Double, _ task: Task<Data?, Never>) async -> Data? {
    await soon(seconds, task)
  }

  private func deliver(_ t: ChatTable, tapped: Bool, stay: Bool) async -> Outcome {
    guard let conversation else { return .failed }
    guard delivery != .sending else { return .failed }
    let made = Bubble(t)
    let at = host
    delivery = .sending
    offered = made
    dispatchedEarly = false
    var b = made
    b.image = await pictureSoon(for: t)

    var result = Outcome.failed
    do {
      try await conversation.send(b)
      Journal.note(tapped ? "sent from the button" : "sent after a move")
      result = .sent
    } catch {
      let e = error as NSError
      Journal.note("send refused (\(tapped ? "button" : "auto")): \(e.domain) \(e.code)")
      if !tapped {
        result = .needsTap
      } else {
        do {
          try await conversation.stage(b)
          Journal.note("staged in the compose field")
          result = .staged
        } catch {}
      }
    }

    guard host === at else { return result }
    switch result {
    case .sent: delivery = .sent
    case .staged: delivery = dispatchedEarly ? .sent : .staged
    case .needsTap: delivery = .needsTap
    default:
      delivery = .idle
      offered = nil
    }
    if result == .staged || (result == .sent && !stay) {
      // Let the reply reach the page first.
      Task { conversation.collapse() }
    }
    return result
  }

  private func stage(text: String) async -> Outcome {
    guard let conversation else { return .failed }
    do {
      try await conversation.stage(text: text)
      Task { conversation.collapse() }
      return .staged
    } catch {
      return .failed
    }
  }

  /// The player sent a bubble from the compose field.
  func dispatched(_ id: String) {
    if delivery == .sending { dispatchedEarly = true }
    guard screen == .table(id), let host else { return }
    if delivery == .staged { delivery = .sent }
    // The page tells the server, which then drops the push it held back.
    Task { await host.send("sent", ["table": id]) }
  }

  /// The player took a bubble back out of the compose field.
  func withdrawn(_ id: String) {
    guard screen == .table(id), let host else { return }
    delivery = .needsTap
    Task { await host.send("withdrawn", ["table": id]) }
  }

  func sendLink() {
    guard let t = table else { return }
    let link = api.site.url(t.path).absoluteString
    Task { _ = await stage(text: link) }
  }
}

/// Draws bubble pictures at one size.
enum Card {
  static let size = CGSize(width: 600, height: 315)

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

  static func shrink(_ image: UIImage) -> UIImage {
    draw { box in
      let s = max(box.width / image.size.width, box.height / image.size.height)
      let w = image.size.width * s
      let h = image.size.height * s
      image.draw(in: CGRect(x: box.midX - w / 2, y: box.midY - h / 2, width: w, height: h))
    }
  }

  static func icon(_ image: UIImage?) -> UIImage? {
    guard let image else { return nil }
    return draw { box in
      let r = CGRect(x: box.midX - 100, y: box.midY - 100, width: 200, height: 200)
      UIBezierPath(roundedRect: r, cornerRadius: 44).addClip()
      image.draw(in: r)
    }
  }
}
