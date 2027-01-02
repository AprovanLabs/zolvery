import Foundation

/// `GET /api/app/catalog`: the games this app offers.
struct Catalog: Codable, Equatable {
  struct Category: Codable, Equatable, Identifiable {
    var id: String
    var name: String
  }

  /// A titled run of games in a chat's list, in the order the server chose.
  struct Section: Codable, Equatable, Identifiable {
    var id: String
    var title: String
    var games: [String]
  }

  struct Shelf: Identifiable, Equatable {
    var id: String
    var title: String
    var games: [Game]
  }

  var v: Int
  var terms: Int
  var pages: Pages
  var categories: [Category]
  var games: [Game]
  var sections: [Section]
  var browse: Finder?
  var widget: WidgetOffer?

  private enum CodingKeys: String, CodingKey {
    case v, terms, pages, categories, games, sections, browse, widget
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    v = try c.decode(Int.self, forKey: .v)
    terms = try c.decode(Int.self, forKey: .terms)
    pages = (try? c.decode(Pages.self, forKey: .pages)) ?? Pages()
    categories = (try? c.decode([Category].self, forKey: .categories)) ?? []
    // One unreadable game shouldn't hide the rest.
    games = try c.decode([Lossy<Game>].self, forKey: .games).compactMap(\.value).filter(\.isValid)
    sections = c.list(.sections)
    browse = (try? c.decode(Finder.self, forKey: .browse)).flatMap { $0.isValid ? $0 : nil }
    widget = try? c.decode(WidgetOffer.self, forKey: .widget)
  }

  func game(_ slug: String) -> Game? { games.first { $0.slug == slug } }

  /// The games with these slugs, in that order and each once. Unknown slugs are skipped.
  func listed(_ slugs: [String]) -> [Game] {
    let bySlug = Dictionary(games.map { ($0.slug, $0) }, uniquingKeysWith: { a, _ in a })
    var seen = Set<String>()
    return slugs.compactMap { bySlug[$0] }.filter { seen.insert($0.slug).inserted }
  }
  func name(_ slug: String) -> String {
    game(slug)?.name ?? slug.replacingOccurrences(of: "-", with: " ").capitalized
  }

  /// A chat's games as the server arranged them. A server that sends no sections gets one untitled shelf.
  var shelves: [Shelf] {
    let all = games.filter { $0.chat != nil }
    let bySlug = Dictionary(all.map { ($0.slug, $0) }, uniquingKeysWith: { a, _ in a })
    var seen = Set<String>()
    let out = sections.compactMap { s -> Shelf? in
      let list = s.games.compactMap { bySlug[$0] }.filter { seen.insert($0.slug).inserted }
      return list.isEmpty ? nil : Shelf(id: s.id, title: trim(s.title, 60), games: list)
    }
    return out.isEmpty ? [Shelf(id: "all", title: "", games: all)] : out
  }
}

private struct Lossy<T: Decodable>: Decodable {
  var value: T?
  init(from decoder: Decoder) throws { value = try? T(from: decoder) }
}

extension KeyedDecodingContainer {
  /// The entries of a list that can be read. One odd entry shouldn't hide the rest.
  func list<T: Decodable>(_ key: Key) -> [T] {
    ((try? decode([Lossy<T>].self, forKey: key)) ?? []).compactMap(\.value)
  }
}

/// Pages of the site that native menus open.
struct Pages: Codable, Equatable {
  var home = "/"
  var turns = "/tables"
  var account = "/account"
  var delete = "/account?delete=1"
  var signin = "/signin"
  var support = "/support"
  var index = "/games"
  var terms = "/terms"
  var privacy = "/privacy"

  init() {}

  init(from decoder: Decoder) throws {
    let given = try decoder.singleValueContainer().decode([String: String].self)
    let fields: [(String, WritableKeyPath<Pages, String>)] = [
      ("home", \.home), ("turns", \.turns), ("account", \.account), ("delete", \.delete),
      ("signin", \.signin), ("support", \.support), ("index", \.index), ("terms", \.terms),
      ("privacy", \.privacy),
    ]
    for (k, f) in fields {
      if let p = given[k], Site.validPage(p) { self[keyPath: f] = p }
    }
  }
}

struct Game: Codable, Equatable, Identifiable, Hashable {
  struct Seats: Codable, Equatable, Hashable {
    var min: Int
    var max: Int
  }

  struct Chat: Codable, Equatable, Hashable {
    var players: Int
    var sizes: [Int]
    var firstMove: Bool?
    var start: String

    func fits(_ people: Int) -> Bool { sizes.contains(people) }
    func size(for people: Int) -> Int { fits(people) ? people : players }
    func start(players n: Int) -> String {
      n == players || start.contains("players=") ? start : Site.query(start, "players", "\(n)")
    }
  }

  var slug: String
  var name: String
  var description: String?
  var category: String?
  var length: String?
  var icon: String?
  var path: String
  var quick: String?
  var invite: String?
  var seats: Seats?
  var daily: Bool?
  var realtime: Bool?
  var featured: Bool?
  var favorite: Bool?
  var chat: Chat?
  var detail: String?

  var id: String { slug }

  var isValid: Bool {
    Site.validID(slug) && !name.isEmpty
      && [path, quick, invite, chat?.start].allSatisfy { $0.map(Site.validPage) ?? true }
  }

  var dailyPath: String? { daily == true ? Site.query(path, "mode", "daily") : nil }

  /// "2–4 players · Under 5 min"
  var facts: String {
    if let detail, !detail.isEmpty { return detail }
    var out: [String] = []
    if let s = seats, s.max > 0 {
      if s.min != s.max { out.append("\(s.min)–\(s.max) players") }
      else { out.append(s.max == 1 ? "1 player" : "\(s.max) players") }
    }
    if let l = ["quick": "Under 5 min", "medium": "5–20 min", "long": "Over 20 min"][length ?? ""] { out.append(l) }
    return out.joined(separator: " · ")
  }

  /// For a catalog from a server that doesn't search. Otherwise the server matches.
  func matches(_ text: String) -> Bool {
    let words = text.lowercased().split(separator: " ")
    let hay = "\(name) \(description ?? "") \(category ?? "")".lowercased()
    return words.allSatisfy { hay.contains($0) }
  }
}

/// Where a table stands, as the page reports it. Holds nothing hidden.
struct ChatTable: Decodable, Equatable {
  struct Player: Decodable, Equatable {
    var id: String
    var name: String
  }
  struct Match: Decodable, Equatable {
    var id: String
    var seq: Int
  }

  var id: String
  var game: String
  var title: String
  var rev: Int
  var status: String
  var seated: Bool
  var myTurn: Bool
  var invite: Bool
  var players: [Player]
  var match: Match?
  var caption: String
  var subcaption: String
  var summary: String

  private enum CodingKeys: String, CodingKey {
    case id, game, title, rev, status, seated, myTurn, invite, players, match, caption, subcaption,
      summary
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    game = try c.decode(String.self, forKey: .game)
    rev = try c.decode(Int.self, forKey: .rev)
    status = try c.decode(String.self, forKey: .status)
    seated = try c.decode(Bool.self, forKey: .seated)
    myTurn = try c.decode(Bool.self, forKey: .myTurn)
    invite = try c.decodeIfPresent(Bool.self, forKey: .invite) ?? false
    players = try c.decodeIfPresent([Player].self, forKey: .players) ?? []
    match = try c.decodeIfPresent(Match.self, forKey: .match)
    title = trim(try c.decode(String.self, forKey: .title), 80)
    let cap = trim(try c.decodeIfPresent(String.self, forKey: .caption), 80)
    caption = cap.isEmpty ? title : cap
    subcaption = trim(try c.decodeIfPresent(String.self, forKey: .subcaption), 80)
    let sum = trim(try c.decodeIfPresent(String.self, forKey: .summary), 160)
    summary = sum.isEmpty ? caption : sum
    let matchOK = match.map { Site.validID($0.id) && (0..<10_000_000).contains($0.seq) } ?? true
    guard Site.validID(id), Site.validID(game), ["waiting", "playing", "over"].contains(status),
      players.count <= 64, matchOK
    else { throw DecodingError.dataCorruptedError(forKey: .id, in: c, debugDescription: "invalid") }
  }

  var path: String { Site.path(table: id, match: match) }

  /// The line for this player while the board is folded away.
  var line: String {
    if status == "over" { return subcaption.isEmpty ? "Game over" : subcaption }
    if !seated { return invite ? "Join to play" : "Watching" }
    if myTurn { return "Your turn" }
    if invite { return "Waiting for someone to join" }
    return subcaption.isEmpty ? "In progress" : subcaption
  }
}

func trim(_ s: String?, _ most: Int) -> String {
  String((s ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(most))
}

/// What a bubble says. Everyone in the chat reads the same words.
struct Bubble: Equatable {
  var table: String
  var path: String
  var caption: String
  var subcaption: String
  var summary: String
  var image: Data?

  init(_ t: ChatTable) {
    table = t.id
    path = t.path
    caption = t.caption
    subcaption = t.subcaption
    summary = t.summary
  }
}

struct Actor: Decodable, Equatable {
  var id: String?
  var name: String
  var guest: Bool

  private enum Keys: String, CodingKey { case id, name, guest }
  /// The server marks a guest with details such as `{ "until": … }`.
  private struct Guest: Decodable {}

  init(id: String?, name: String, guest: Bool) {
    self.id = id
    self.name = name
    self.guest = guest
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    id = try c.decodeIfPresent(String.self, forKey: .id)
    name = try c.decode(String.self, forKey: .name)
    guest = try c.decodeIfPresent(Guest.self, forKey: .guest) != nil
  }

  var hasAccount: Bool { id != nil && !guest }
}

struct TableSummary: Decodable, Identifiable, Equatable {
  var id: String
  var game: String
  var status: String
  var others: [String]
  var myTurn: Bool

  var line: String {
    let who = others.isEmpty ? "" : " with \(ListFormatter.localizedString(byJoining: others))"
    if myTurn { return "Your turn\(who)" }
    if others.isEmpty { return "Waiting for someone to join" }
    if status == "waiting" { return "Waiting to start\(who)" }
    return "In progress\(who)"
  }
}

struct TableInvite: Decodable, Identifiable, Equatable {
  var table: String
  var game: String
  var title: String
  var from: ChatTable.Player
  var id: String { table }
}

struct PushSettings: Decodable, Equatable {
  var on: Bool
  var transports: [String]
  var available: Bool { transports.contains("apns") }
}
