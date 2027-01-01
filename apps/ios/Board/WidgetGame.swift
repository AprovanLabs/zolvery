import Foundation

// The server's widget routes, described in docs/widgets.md.

struct WidgetGame: Codable, Hashable {
  let slug: String
  let name: String
  let path: String

  /// Opens the full game in the app.
  var link: URL { Site.appLink(Site.validPage(path) ? path : "/") }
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

  private enum Keys: String, CodingKey { case v, game, token, pieces, before, wait }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    v = try c.decode(Int.self, forKey: .v)
    game = try c.decode(WidgetGame.self, forKey: .game)
    token = try c.decode(String.self, forKey: .token)
    pieces = try c.decodeIfPresent([Data].self, forKey: .pieces)
    before = try c.decodeIfPresent(WidgetPicture.self, forKey: .before)
    wait = try c.decodeIfPresent(Int.self, forKey: .wait)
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
    try picture.encode(to: encoder)
  }

  /// A game in progress for the widget gallery, which needs no connection.
  static let sample: WidgetState? = Bundle.main.url(forResource: "sample", withExtension: "json")
    .flatMap { try? Data(contentsOf: $0) }
    .flatMap { try? JSONDecoder().decode(WidgetState.self, from: $0) }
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

  var mine: Side
  var theirs: Side?
  var middle: Middle
  /// Whether starting over is the thing to do next.
  var restart: Bool
  /// Everything in words, for VoiceOver.
  var spoken: String

  private static let stock = ["Your turn", "Choose where to move", "Computer is thinking…", "No moves left"]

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
    if note?.trimmingCharacters(in: .whitespaces).isEmpty == true { note = nil }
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
      if let winner { middle = .note(winner == 0 ? "You won" : "Computer won") }
      // Games played alone or together end in their own words.
      else { middle = .note(note ?? "Draw") }
    } else if let up, up != 0 {
      middle = .thinking
    } else if let note {
      middle = .note(note)
    } else {
      middle = up == nil ? .note("No moves left") : .name(s.game.name)
    }
    restart = p.over || trouble?.final == true
    spoken = "\(s.game.name). \(trouble.map { "\($0.title)." } ?? p.status)"
  }
}
