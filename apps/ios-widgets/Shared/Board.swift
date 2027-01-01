import Foundation

// The server's widget routes, described in docs/widgets.md.

struct Listing: Codable, Hashable {
  let slug: String
  let name: String
  let icon: String?
  let path: String
}

struct Catalog: Codable {
  let v: Int
  let games: [Listing]
}

/// One moment of a game. Cells count row by row from the top left.
struct Picture: Codable, Equatable {
  /// A PNG. JSON carries it as base64, which `JSONDecoder` reads by default.
  let image: Data
  let rows: Int
  let cols: Int
  let taps: [Int]
  let holding: Bool
  let labels: [String]
  var status: String
  let over: Bool
  let won: Bool

  func takes(_ cell: Int) -> Bool { holding || taps.contains(cell) }
  func label(_ cell: Int) -> String { cell < labels.count ? labels[cell] : "" }
}

struct GameState: Codable, Equatable {
  let v: Int
  let game: Listing
  let token: String
  var picture: Picture
  /// The player's own move, shown for `wait` milliseconds before the answer.
  var before: Picture?
  let wait: Int?

  private enum Keys: String, CodingKey { case v, game, token, before, wait }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    v = try c.decode(Int.self, forKey: .v)
    game = try c.decode(Listing.self, forKey: .game)
    token = try c.decode(String.self, forKey: .token)
    before = try c.decodeIfPresent(Picture.self, forKey: .before)
    wait = try c.decodeIfPresent(Int.self, forKey: .wait)
    picture = try Picture(from: decoder)
  }

  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    try c.encode(v, forKey: .v)
    try c.encode(game, forKey: .game)
    try c.encode(token, forKey: .token)
    try c.encodeIfPresent(before, forKey: .before)
    try c.encodeIfPresent(wait, forKey: .wait)
    try picture.encode(to: encoder)
  }
}

struct Refusal: Error {
  let status: Int
  let message: String
}

/// What to tell the player when a request fails.
func explain(_ error: Error) -> String {
  if let r = error as? Refusal, [422, 429, 503].contains(r.status), !r.message.isEmpty {
    return r.message
  }
  return "Can't reach Zolvery"
}

struct BoardAPI {
  var origin: URL = BoardAPI.configured

  static var configured: URL {
    let given = Bundle.main.object(forInfoDictionaryKey: "ZolveryOrigin") as? String
    return URL(string: given ?? "") ?? URL(string: "https://zolvery.com")!
  }

  private struct Tap: Encodable {
    let token: String?
    let cell: Int?
  }
  private struct Failure: Decodable { let error: String }

  func games() async throws -> [Listing] {
    let catalog: Catalog = try await call("api/widgets", body: nil)
    return catalog.games
  }

  /// Starts a game without a token, shows it again with one, and taps `cell` when given.
  func play(_ slug: String, token: String? = nil, cell: Int? = nil) async throws -> GameState {
    let body = try JSONEncoder().encode(Tap(token: token, cell: token == nil ? nil : cell))
    return try await call("api/widgets/\(slug)", body: body)
  }

  private func call<T: Decodable>(_ path: String, body: Data?) async throws -> T {
    var req = URLRequest(url: origin.appendingPathComponent(path), timeoutInterval: 8)
    if let body {
      req.httpMethod = "POST"
      req.httpBody = body
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    let (data, res) = try await URLSession.shared.data(for: req)
    let status = (res as? HTTPURLResponse)?.statusCode ?? 0
    guard status == 200 else {
      let said = (try? JSONDecoder().decode(Failure.self, from: data))?.error ?? ""
      throw Refusal(status: status, message: said)
    }
    return try JSONDecoder().decode(T.self, from: data)
  }
}

/// Games kept on this device, one for each slug.
struct Shelf {
  struct Kept: Codable {
    var state: GameState
    /// Counts the moves, so a tap meant for an earlier board is dropped.
    var turn: Int
    var trouble: String?
  }

  var dir: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("widgets", isDirectory: true)

  private func file(_ slug: String) -> URL {
    let safe = slug.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
    return dir.appendingPathComponent("\(safe).json")
  }

  func read(_ slug: String) -> Kept? {
    guard let data = try? Data(contentsOf: file(slug)) else { return nil }
    return try? JSONDecoder().decode(Kept.self, from: data)
  }

  /// The game a widget shows until the player chooses one.
  var first: String? {
    get { try? String(contentsOf: dir.appendingPathComponent("first.txt"), encoding: .utf8) }
    nonmutating set {
      try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      try? newValue?.write(
        to: dir.appendingPathComponent("first.txt"), atomically: true, encoding: .utf8)
    }
  }

  func write(_ slug: String, _ kept: Kept) {
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    try? JSONEncoder().encode(kept).write(to: file(slug), options: .atomic)
  }
}

/// Plays the widget's games one request at a time.
actor Table {
  static let shared = Table()
  let api: BoardAPI
  let shelf: Shelf
  private var busy = Set<String>()

  init(api: BoardAPI = BoardAPI(), shelf: Shelf = Shelf()) {
    self.api = api
    self.shelf = shelf
  }

  /// The kept game, or a new one. `nil`, or a game no longer offered, means the first on offer.
  func show(_ slug: String?) async throws -> Shelf.Kept {
    let chosen = slug
    var slug = slug ?? shelf.first
    if slug == nil {
      slug = try await api.games().first?.slug
      shelf.first = slug
    }
    guard let slug else { throw Refusal(status: 404, message: "No games") }
    if var kept = shelf.read(slug) {
      // The player's own move is shown once.
      if kept.state.before != nil {
        var rest = kept
        rest.state.before = nil
        shelf.write(slug, rest)
      }
      kept.state.picture.status = kept.trouble ?? kept.state.picture.status
      return kept
    }
    let state: GameState
    do {
      state = try await api.play(slug)
    } catch let r as Refusal where r.status == 404 {
      guard let first = try await api.games().first?.slug, first != slug else { throw r }
      if chosen == nil { shelf.first = first }
      return try await show(first)
    }
    let kept = Shelf.Kept(state: state, turn: 0)
    shelf.write(slug, kept)
    return kept
  }

  /// Taps `cell`, or starts over when it is nil.
  func act(_ slug: String, turn: Int, cell: Int?) async {
    guard var kept = shelf.read(slug), kept.turn == turn, !busy.contains(slug) else { return }
    busy.insert(slug)
    defer { busy.remove(slug) }
    do {
      let next = try await api.play(slug, token: cell == nil ? nil : kept.state.token, cell: cell)
      kept = Shelf.Kept(state: next, turn: turn + 1)
    } catch {
      kept.trouble = explain(error)
    }
    shelf.write(slug, kept)
  }
}
