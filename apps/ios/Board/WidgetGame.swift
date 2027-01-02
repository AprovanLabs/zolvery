import Foundation

// The server's widget routes, described in docs/widgets.md and docs/widget-contract.md.

/// What a tap in the widget means.
enum WidgetTap: Equatable {
  case cell(Int)
  case again
  /// The action the server offered.
  case action(String)
  /// Takes a touch that would otherwise open the app, and has the widget look again.
  case nothing
  /// Opens the picker or acts inside it.
  case pick(WidgetPicking)
}

struct WidgetGame: Codable, Hashable {
  let slug: String
  let name: String
  let path: String
  /// The path of a finished tile.
  var icon: String?
  /// Only in the list of games.
  var subtitle: String?
  var section: String?
  /// Emphasizes the subtitle, as when it is the player's turn.
  var strong: Bool?
  /// Names the turn a `strong` entry waits on. Compared only for equality.
  var turn: String?

  private enum Keys: String, CodingKey { case slug, name, path, icon, subtitle, section, strong, turn }

  init(
    slug: String, name: String, path: String, icon: String? = nil, subtitle: String? = nil,
    section: String? = nil, strong: Bool? = nil, turn: String? = nil
  ) {
    self.strong = strong
    self.turn = turn
    self.slug = slug
    self.name = name
    self.path = path
    self.icon = icon
    self.subtitle = subtitle
    self.section = section
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    slug = try c.decode(String.self, forKey: .slug)
    name = try c.decode(String.self, forKey: .name)
    path = try c.decode(String.self, forKey: .path)
    func words(_ k: Keys, _ most: Int) -> String? {
      guard let s = (try? c.decodeIfPresent(String.self, forKey: k))?
        .trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty
      else { return nil }
      return String(s.prefix(most))
    }
    icon = (try? c.decodeIfPresent(String.self, forKey: .icon)).flatMap { WidgetIcons.valid($0) ? $0 : nil }
    subtitle = words(.subtitle, 80)
    section = words(.section, 30)
    strong = try? c.decodeIfPresent(Bool.self, forKey: .strong)
    turn = words(.turn, 40)
  }

  /// Opens the full game in the app.
  var link: URL { Site.appLink(Site.validPage(path) ? path : "/") }

  /// Whether the server fills in this entry. No game's own slug starts this way.
  static func isEntry(_ id: String) -> Bool { id.hasPrefix("_") && Site.validID(id) }
}

/// The button the server puts at the end of the bar.
struct WidgetAction: Codable, Equatable {
  var id: String
  var icon: String
  var label: String
  var strong: Bool?

  static func valid(_ id: String) -> Bool {
    (1...40).contains(id.unicodeScalars.count)
      && id.unicodeScalars.allSatisfy { "abcdefghijklmnopqrstuvwxyz0123456789_-".unicodeScalars.contains($0) }
  }

  var symbol: String {
    switch icon {
    case "again": "arrow.counterclockwise"
    case "refresh": "arrow.clockwise"
    default: "chevron.right"
    }
  }
}

/// What sits at the end of the bar.
enum WidgetSlot: Equatable {
  /// The usual button that starts over.
  case again
  case empty
  case action(WidgetAction)
}

/// A short message in place of the board.
struct WidgetCard: Codable, Equatable {
  var icon: String
  var title: String
  var text: String?

  var symbol: String {
    switch icon {
    case "play": "gamecontroller"
    case "signin": "person.crop.circle"
    case "wait": "hourglass"
    default: "info.circle"
    }
  }
}

/// One moment of a game. Cells count row by row from the top left.
struct WidgetPicture: Codable, Equatable {
  /// A PNG. JSON carries it as base64, which `JSONDecoder` reads by default.
  var image: Data
  var rows: Int
  var cols: Int
  var taps: [Int]
  var holding: Bool
  var labels: [String]
  var status: String
  var over: Bool
  var won: Bool
  // Older servers leave these out. Sides count from the player's, which is 0.
  var up: Int?
  var winner: Int?
  var scores: [Double]?
  var note: String?
  /// A tap anywhere on the board opens the game.
  var opens: Bool?
  var title: String?
  var result: String?
  private var staged: Staged?
  private var felt: Felt?

  /// How this moment should feel on a watch.
  var feel: String? { felt?.feel }

  private struct Felt: Codable, Equatable {
    var feel: String?
    init(from decoder: Decoder) throws { feel = try? String(from: decoder) }
    func encode(to encoder: Encoder) throws { try feel.encode(to: encoder) }
  }

  /// Takes the place of the grid.
  var stage: WidgetStage? { staged?.stage }

  /// A stage that can't be read leaves the grid.
  private struct Staged: Codable, Equatable {
    var stage: WidgetStage?
    init(from decoder: Decoder) throws { stage = try? WidgetStage(from: decoder) }
    func encode(to encoder: Encoder) throws { try stage.encode(to: encoder) }
  }

  private enum CodingKeys: String, CodingKey {
    case image, rows, cols, taps, holding, labels, status, over, won, up, winner, scores, note
    case opens, title, result
    case staged = "stage"
    case felt = "feel"
  }

  static let most = 10

  var sound: Bool { (1...Self.most).contains(rows) && (1...Self.most).contains(cols) }
  func takes(_ cell: Int) -> Bool { holding || taps.contains(cell) }
  func label(_ cell: Int) -> String { cell < labels.count ? labels[cell] : "" }
}

struct WidgetState: Codable, Equatable {
  var v: Int
  var game: WidgetGame
  var token: String
  var picture: WidgetPicture
  /// One piece for each side, the player's first.
  var pieces: [Data]?
  /// The player's own move, shown for `wait` milliseconds before the answer.
  var before: WidgetPicture?
  var wait: Int?
  /// Seconds until asking again, when this can change without a tap.
  var refresh: Double?
  var slot = WidgetSlot.again
  var card: WidgetCard?
  /// Seconds between refreshes while a watch shows this. Zero turns them off.
  var live: Double?

  private enum Keys: String, CodingKey {
    case v, game, token, pieces, before, wait, refresh, action, card, live
  }

  /// `refresh` within the bounds the contract sets.
  var patience: TimeInterval? { refresh.map { min(86400, max(900, $0)) } }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    v = try c.decode(Int.self, forKey: .v)
    game = try c.decode(WidgetGame.self, forKey: .game)
    game.subtitle = nil
    game.section = nil
    game.strong = nil
    game.turn = nil
    token = try c.decode(String.self, forKey: .token)
    pieces = try c.decodeIfPresent([Data].self, forKey: .pieces)
    before = try c.decodeIfPresent(WidgetPicture.self, forKey: .before)
    wait = try c.decodeIfPresent(Int.self, forKey: .wait)
    refresh = try? c.decodeIfPresent(Double.self, forKey: .refresh)
    card = try? c.decodeIfPresent(WidgetCard.self, forKey: .card)
    live = try? c.decodeIfPresent(Double.self, forKey: .live)
    if c.contains(.action) {
      // Null, or an action this client can't send, leaves the place empty.
      let a = try? c.decode(WidgetAction.self, forKey: .action)
      slot = a.flatMap { WidgetAction.valid($0.id) ? .action($0) : nil } ?? .empty
    }
    picture = try WidgetPicture(from: decoder)
    guard picture.sound, before?.sound ?? true, Site.validID(game.slug) else {
      throw DecodingError.dataCorruptedError(forKey: .v, in: c, debugDescription: "invalid")
    }
  }

  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    try c.encode(v, forKey: .v)
    try c.encode(game, forKey: .game)
    try c.encode(token, forKey: .token)
    try c.encodeIfPresent(pieces, forKey: .pieces)
    try c.encodeIfPresent(before, forKey: .before)
    try c.encodeIfPresent(wait, forKey: .wait)
    try c.encodeIfPresent(refresh, forKey: .refresh)
    try c.encodeIfPresent(card, forKey: .card)
    try c.encodeIfPresent(live, forKey: .live)
    switch slot {
    case .again: break
    case .empty: try c.encodeNil(forKey: .action)
    case .action(let a): try c.encode(a, forKey: .action)
    }
    try picture.encode(to: encoder)
  }

  /// Whether a player would see the same thing.
  func shows(same o: WidgetState) -> Bool {
    game == o.game && picture == o.picture && pieces == o.pieces && slot == o.slot && card == o.card
  }

  /// A game in progress for the widget gallery, which needs no connection.
  static let sample: WidgetState? = Bundle.main.url(forResource: "sample", withExtension: "json")
    .flatMap { try? Data(contentsOf: $0) }
    .flatMap { try? JSONDecoder().decode(WidgetState.self, from: $0) }
}

/// Answers a refresh when nothing shown has changed.
struct WidgetSame: Decodable {
  var same: Bool
  var refresh: Double?
  var live: Double?

  private enum Keys: String, CodingKey { case same, refresh, live }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    same = try c.decode(Bool.self, forKey: .same)
    refresh = try c.decodeIfPresent(Double.self, forKey: .refresh)
    live = try? c.decodeIfPresent(Double.self, forKey: .live)
  }
}

/// Why a widget couldn't get its board.
enum WidgetTrouble: String, Codable, Error {
  case offline, unreachable, busy, stopped, empty

  init(_ error: Error) {
    if let t = error as? WidgetTrouble {
      self = t
      return
    }
    guard let e = error as? APIError else {
      self = .unreachable
      return
    }
    switch (e.status, e.cause) {
    case (0, .notConnectedToInternet?), (0, .dataNotAllowed?), (0, .internationalRoamingOff?):
      self = .offline
    case (429, _), (503, _): self = .busy
    case (404, _): self = .empty
    case (400..<500, _): self = .stopped
    default: self = .unreachable
    }
  }

  var icon: String {
    switch self {
    case .offline: "wifi.slash"
    case .unreachable: "icloud.slash"
    case .busy: "hourglass"
    case .stopped: "exclamationmark.circle"
    case .empty: "square.grid.2x2"
    }
  }

  /// A few words under a board that is still showing.
  var brief: String {
    switch self {
    case .offline: "Offline"
    case .unreachable: "Can't connect"
    case .busy: "Try again soon"
    case .stopped, .empty: "Game stopped"
    }
  }

  var title: String {
    switch self {
    case .offline: "You're offline"
    case .unreachable: "Can't reach Zolvery"
    case .busy: "Zolvery is busy"
    case .stopped: "This game stopped"
    case .empty: "No games right now"
    }
  }

  var hint: String { retries ? "Tap to try again" : "Tap to open Zolvery" }
  var retries: Bool { self != .empty }
  /// Only a new game helps.
  var final: Bool { self == .stopped || self == .empty }
}

/// What the bar under the board shows.
struct Standing: Equatable {
  enum Look: Equatable { case active, waiting, plain, winner }
  enum Middle: Equatable {
    case name(String)
    case note(String)
    case thinking
    case trouble(WidgetTrouble)
  }
  struct Side: Equatable {
    var index: Int
    /// The score, in games that keep one.
    var score: String?
    var look: Look
  }

  struct Button: Equatable {
    var tap: WidgetTap
    var symbol: String
    var label: String
  }

  var mine: Side
  var theirs: Side?
  var middle: Middle
  /// Whether the button at the end is the thing to do next.
  var restart: Bool
  /// Nil leaves the button's place empty.
  var button: Button?
  /// Everything in words, for VoiceOver.
  var spoken: String

  private static let stock = ["Your turn", "Choose where to move", "Computer is thinking…", "No moves left"]

  private static func words(_ s: String?) -> String? {
    s?.trimmingCharacters(in: .whitespaces).isEmpty == false ? s : nil
  }

  /// `waiting` marks the player's own move before the answer.
  init(_ p: WidgetPicture, in s: WidgetState, waiting: Bool = false, trouble: WidgetTrouble? = nil) {
    let known = s.pieces != nil
    let count = max(1, min(4, s.pieces?.count ?? 2))
    var up = p.up
    var winner = p.winner
    var note = p.note
    if !known {
      (up, winner, note) = (nil, nil, nil)
      if p.over {
        if p.won, !p.status.hasPrefix("You won together") { winner = 0 }
        else if p.status.hasPrefix("Computer won") { winner = 1 }
        else if !p.status.hasPrefix("It's a draw") { note = p.status }
      } else if waiting || p.status == "Computer is thinking…" {
        up = 1
      } else {
        let lead = "Your turn · "
        let rest = p.status.hasPrefix(lead) ? String(p.status.dropFirst(lead.count)) : p.status
        if !Self.stock.contains(rest) { note = rest }
        if !p.taps.isEmpty || p.holding { up = 0 }
      }
    }
    note = Self.words(note)
    up = up.flatMap { !p.over && (0..<count).contains($0) ? $0 : nil }
    winner = winner.flatMap { p.over && (0..<count).contains($0) ? $0 : nil }
    // One opponent fits in the bar: the one in play, or the first.
    let other = count > 1 ? max(1, up ?? winner ?? 1) : nil

    func side(_ i: Int) -> Side {
      let look: Look
      if p.over { look = winner == nil ? .plain : winner == i ? .winner : .waiting }
      else { look = up == i ? .active : .waiting }
      var score: String?
      if known, let scores = p.scores, i < scores.count, scores[i].isFinite {
        score = scores[i].formatted(.number.precision(.fractionLength(0...2)).grouping(.never))
      }
      return Side(index: i, score: score, look: look)
    }
    mine = side(0)
    theirs = other.map(side)

    if let trouble {
      middle = .trouble(trouble)
    } else if p.over {
      if let result = Self.words(p.result) { middle = .note(result) }
      else if let winner { middle = .note(winner == 0 ? "You won" : "Computer won") }
      // Games played alone or together end in their own words.
      else { middle = .note(note ?? "Draw") }
    } else if s.refresh != nil {
      // A wait here may last hours, so it gets words.
      if waiting, let up, up != 0 { middle = .thinking }
      else if let note { middle = .note(note) }
      else { middle = .name(Self.words(p.title) ?? s.game.name) }
    } else if let up, up != 0 {
      middle = .thinking
    } else if let note {
      middle = .note(note)
    } else if !waiting, let title = Self.words(p.title) {
      middle = .name(title)
    } else {
      middle = up == nil ? .note("No moves left") : .name(s.game.name)
    }
    switch s.slot {
    case .again:
      restart = p.over || trouble?.final == true
      button = Button(tap: .again, symbol: "arrow.counterclockwise", label: restart ? "Play again" : "New game")
    case .empty:
      restart = false
      button = nil
    case .action(let a):
      restart = a.strong == true
      button = Button(tap: waiting ? .nothing : .action(a.id), symbol: a.symbol, label: a.label)
    }
    spoken = "\(s.game.name). \(trouble.map { "\($0.title)." } ?? p.status)"
  }
}
