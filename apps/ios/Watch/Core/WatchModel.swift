#if ZOLVERY_WATCH_TESTS
  @testable import Zolvery
#endif

import Combine
import Foundation

/// The line to the iPhone.
@MainActor
protocol WatchPhone: AnyObject {
  var heard: (WatchPass) -> Void { get set }
  func start()
  /// Nil when the iPhone can't be reached.
  func ask(_ what: WatchAsk) async -> WatchPass?
}

/// The watch app: whether it may show games, and which.
@MainActor
final class WatchModel: ObservableObject {
  enum Gate: Equatable { case checking, open, waiting, tooYoung }

  @Published private(set) var gate = Gate.checking
  @Published private(set) var games: [WidgetGame] = []
  @Published private(set) var trouble: WidgetTrouble?
  @Published private(set) var loading = false
  /// Games with one in progress.
  @Published private(set) var going: Set<String> = []
  /// The game open over the list.
  @Published var path: [String] = []
  /// Names a match already open that a notification has news of.
  let stirred = PassthroughSubject<String, Never>()

  let table: WidgetTable
  private let shelf: WidgetShelf
  private let phone: WatchPhone
  private let vault: Vault
  private var held: WidgetKey?
  private var news: [AnyHashable: Any]?
  private var listed: Date?
  private var again = false
  private var listing: Task<Void, Never>?

  static let gateName = "watchGate"
  /// The mark of a key the server refused, which an old message from the iPhone may repeat.
  static let refusedName = "watchRefused"

  /// `shelf` and `vault` are the ones `table` uses.
  init(table: WidgetTable, shelf: WidgetShelf, vault: Vault, phone: WatchPhone) {
    self.table = table
    self.shelf = shelf
    self.phone = phone
    self.vault = vault
    held = WidgetKey.current(in: vault)
    phone.heard = { [weak self] in self?.take($0) }
  }

  func play(_ slug: String) -> WatchPlay { WatchPlay(slug: slug, table: table, shelf: shelf) }

  private var remembered: WatchPass.Gate? { vault.load(WatchPass.Gate.self, Self.gateName) }

  func start() async {
    phone.start()
    if let g = remembered { settle(g) }
    if gate == .open {
      recall()
      Task { await askPhone() }
    } else if let pass = await phone.ask(.pass(refused: nil)) {
      accept(pass)
    } else if gate == .checking {
      gate = .waiting
    }
    await refresh()
  }

  /// Asks the iPhone again, as when the player comes back.
  func resume() async {
    await askPhone()
    if gate == .open, Date().timeIntervalSince(listed ?? .distantPast) > 30 { await refresh() }
  }

  /// Back at the list from `left`. A move in a match changes what the list says.
  func back(from left: String?) async {
    count()
    if let left, WidgetGame.isEntry(left) { listed = nil }
    await resume()
  }

  func askPhone() async {
    if let pass = await phone.ask(.pass(refused: nil)) { take(pass) }
  }

  func take(_ pass: WatchPass) {
    if accept(pass) { Task { await refresh() } }
  }

  /// True when the list has to be fetched.
  @discardableResult
  private func accept(_ pass: WatchPass) -> Bool {
    var pass = pass
    if let key = pass.key, key.mark == vault.load(String.self, Self.refusedName) {
      if held != nil { return false }
      pass.key = nil
    }
    if remembered != pass.gate { vault.save(pass.gate, Self.gateName) }
    let changed = pass.key?.key != held?.key
    if WidgetKey.held(in: vault) != pass.key { WidgetKey.keep(pass.key, in: vault) }
    held = pass.key
    let opened = gate != .open && pass.gate == .open
    settle(pass.gate)
    if pass.gate != .open {
      forget()
      path = []
      games = []
    } else if changed {
      forget()
      path = path.filter { !WidgetGame.isEntry($0) }
      games = games.filter { !WidgetGame.isEntry($0.slug) }
    }
    guard opened || (changed && gate == .open) else { return false }
    if listing != nil { again = true }
    return true
  }

  private func settle(_ g: WatchPass.Gate) {
    switch g {
    case .open: gate = .open
    case .waiting: gate = .waiting
    case .tooYoung: gate = .tooYoung
    }
  }

  private func forget() {
    for id in shelf.entries { shelf.write(id, nil) }
    if shelf.owner != nil {
      shelf.games = []
      shelf.owner = nil
    }
  }

  private func recall() {
    if shelf.owner == held?.mark { games = WatchFit.offer(shelf.games, chosen: shelf.chosen) }
    count()
  }

  func refresh() async {
    guard gate == .open else { return }
    if let listing { return await listing.value }
    loading = true
    let work = Task {
      repeat {
        again = false
        await list()
      } while again && gate == .open
      loading = false
      listing = nil
    }
    listing = work
    await work.value
  }

  private func list() async {
    do {
      let all = try await table.games()
      noticed()
      guard gate == .open, !again else { return }
      games = WatchFit.offer(all, chosen: shelf.chosen)
      trouble = games.isEmpty ? .empty : nil
      listed = Date()
      let id = news.flatMap { WatchFit.entry(for: $0, in: all, keyed: held != nil) }
      news = nil
      await table.prune(placed: games.map(\.slug) + path + [id])
      count()
      if let id { show(id) }
    } catch {
      noticed()
      if games.isEmpty { trouble = WidgetTrouble(error) }
      if let news, !games.isEmpty {
        self.news = nil
        if let id = WatchFit.entry(
          for: news, in: shelf.owner == held?.mark ? shelf.games : games, keyed: held != nil)
        {
          show(id)
        }
      }
    }
  }

  /// The table drops a key the server refused. The iPhone can get another.
  func noticed() {
    guard let was = held, WidgetKey.current(in: vault) == nil else { return }
    held = nil
    vault.save(was.mark, Self.refusedName)
    games = games.filter { !WidgetGame.isEntry($0.slug) }
    Task { if let pass = await phone.ask(.pass(refused: was.mark)) { take(pass) } }
  }

  func count() {
    going = Set(
      games.map(\.slug).filter { id in
        guard !WidgetGame.isEntry(id), let k = shelf.read(id) else { return false }
        return k.turn > 0 && !k.state.picture.over
      })
  }

  /// Opens the match a notification is about.
  func open(_ info: [AnyHashable: Any]) {
    news = info
    // The match may be new, so the list comes first.
    if listing != nil { again = true }
    if gate == .open { Task { await refresh() } }
  }

  private func show(_ id: String) {
    // The news is newer than anything kept.
    if var k = shelf.read(id) {
      k.got = nil
      shelf.write(id, k)
    }
    // A match already on screen has to be told.
    if path == [id] { stirred.send(id) } else { path = [id] }
  }

  /// Leaves a page waiting in the iPhone app.
  func send(_ page: String) async -> Bool { await phone.ask(.open(page)) != nil }
}
