import Foundation

/// Calls the widget routes. They take no account, so nothing here carries the session.
struct WidgetAPI {
  var api = API(patience: 8, config: WidgetAPI.config)

  private static var config: URLSessionConfiguration {
    let c = URLSessionConfiguration.ephemeral
    c.urlCache = nil
    // WidgetKit gives up on slow work, so a trickling answer can't run on.
    c.timeoutIntervalForResource = 15
    return c
  }

  private struct List: Decodable { let games: [WidgetGame] }

  func games() async throws -> [WidgetGame] {
    try read(List.self, try await api.data("/api/widgets", signed: false)).games
      .filter { Site.validID($0.slug) }
  }

  /// Starts a game without a token, shows it again with one, and taps `cell` when given.
  func play(_ slug: String, token: String? = nil, cell: Int? = nil) async throws -> WidgetState {
    guard Site.validID(slug) else { throw WidgetTrouble.empty }
    var body: [String: Any] = [:]
    if let token {
      body["token"] = token
      if let cell { body["cell"] = cell }
    }
    return try read(WidgetState.self, try await api.data("/api/widgets/\(slug)", body: body, signed: false))
  }

  private func read<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
    do { return try JSONDecoder().decode(type, from: data) } catch {
      Journal.note("unreadable widget answer")
      throw WidgetTrouble.unreachable
    }
  }
}

/// Games kept on this device, one for each slug.
struct WidgetShelf {
  struct Kept: Codable {
    var state: WidgetState
    /// Counts the moves, so a tap meant for an earlier board is dropped.
    var turn: Int
    var trouble: WidgetTrouble?
    var since: Date?
  }

  var dir: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("widgets", isDirectory: true)

  private func file(_ slug: String) -> URL { dir.appendingPathComponent("game-\(slug).json") }
  private var listFile: URL { dir.appendingPathComponent("games.json") }

  func read(_ slug: String) -> Kept? {
    guard Site.validID(slug), let data = try? Data(contentsOf: file(slug)) else { return nil }
    return try? JSONDecoder().decode(Kept.self, from: data)
  }

  func write(_ slug: String, _ kept: Kept?) {
    guard Site.validID(slug) else { return }
    if let kept { keep(kept, in: file(slug)) } else { try? FileManager.default.removeItem(at: file(slug)) }
  }

  /// The games last offered. A widget shows the first until the player chooses one.
  var games: [WidgetGame] {
    get {
      (try? Data(contentsOf: listFile)).flatMap { try? JSONDecoder().decode([WidgetGame].self, from: $0) } ?? []
    }
    nonmutating set { keep(newValue, in: listFile) }
  }

  private func keep<T: Encodable>(_ value: T, in file: URL) {
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    try? JSONEncoder().encode(value).write(to: file, options: .atomic)
  }
}

/// Plays the widget's games one request at a time.
actor WidgetTable {
  let api: WidgetAPI
  let shelf: WidgetShelf
  private var busy = Set<String>()
  private var starting: [String: Task<WidgetShelf.Kept, Error>] = [:]

  init(api: WidgetAPI = WidgetAPI(), shelf: WidgetShelf = WidgetShelf()) {
    self.api = api
    self.shelf = shelf
  }

  /// The games on offer, or the ones last seen when the server can't be reached.
  func games() async throws -> [WidgetGame] {
    do {
      let games = try await api.games()
      shelf.games = games
      return games
    } catch {
      let seen = shelf.games
      if seen.isEmpty { throw error }
      return seen
    }
  }

  /// The kept game, or a new one. `nil`, or a game no longer offered, means the first on offer.
  func show(_ chosen: String?) async throws -> WidgetShelf.Kept {
    var slug = chosen ?? shelf.games.first?.slug
    if slug == nil { slug = try await games().first?.slug }
    guard let slug else { throw WidgetTrouble.empty }
    if var kept = shelf.read(slug) {
      // The player's own move is shown once.
      if kept.state.before != nil {
        var rest = kept
        rest.state.before = nil
        shelf.write(slug, rest)
      }
      // A passing failure is forgotten after a while. The next tap finds out again.
      if let t = kept.trouble, !t.final, Date().timeIntervalSince(kept.since ?? .distantPast) > 60 {
        kept.trouble = nil
        shelf.write(slug, kept)
      }
      return kept
    }
    do {
      return try await start(slug)
    } catch {
      guard WidgetTrouble(error) == .empty else { throw error }
      shelf.games = []
      guard let first = try await games().first?.slug, first != slug else { throw WidgetTrouble.empty }
      if let kept = shelf.read(first) { return kept }
      return try await start(first)
    }
  }

  /// WidgetKit may ask twice at once. Both get the same new game.
  private func start(_ slug: String) async throws -> WidgetShelf.Kept {
    if let going = starting[slug] { return try await going.value }
    let going = Task { [api, shelf] in
      let kept = WidgetShelf.Kept(state: try await api.play(slug), turn: 0)
      shelf.write(slug, kept)
      return kept
    }
    starting[slug] = going
    defer { starting[slug] = nil }
    return try await going.value
  }

  /// Taps `cell`, or starts over when it is nil.
  func act(_ slug: String, turn: Int, cell: Int?) async {
    guard var kept = shelf.read(slug), kept.turn == turn, !busy.contains(slug) else { return }
    busy.insert(slug)
    defer { busy.remove(slug) }
    do {
      let next = try await api.play(slug, token: cell == nil ? nil : kept.state.token, cell: cell)
      kept = WidgetShelf.Kept(state: next, turn: turn + 1)
    } catch {
      let trouble = WidgetTrouble(error)
      // A game taken off offer makes way for another.
      if trouble == .empty {
        shelf.write(slug, nil)
        shelf.games = shelf.games.filter { $0.slug != slug }
        return
      }
      kept.trouble = trouble
      kept.since = Date()
    }
    shelf.write(slug, kept)
  }
}
