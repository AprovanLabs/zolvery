import Foundation

/// Where a match stands. It never holds game state.
struct MatchState: Decodable, Equatable {
  struct Seat: Decodable, Equatable {
    var name: String
    var bot: Bool
  }

  var id: String
  var seq: Int
  var me: Int?
  var turn: [Int]
  var seats: [Seat]
  var winners: [Int]?
  var botting: Bool
  /// How a match ended that every seat played together: won, lost, done, or early after a forfeit.
  var coop: String? = nil

  var over: Bool { winners != nil }
  var myTurn: Bool { !over && me.map { turn.contains($0) } ?? false }
  /// True when someone else, and not only a computer, is at the table.
  var hasOthers: Bool { seats.enumerated().contains { $0.offset != me && !$0.element.bot } }

  func name(_ seat: Int) -> String { seats.indices.contains(seat) ? seats[seat].name : "Someone" }

  var isValid: Bool {
    Site.validID(id) && seq >= 0 && seq < 1_000_000 && seats.count <= 16 && turn.count <= 16
      && (winners?.count ?? 0) <= 16
  }
}

struct TableState: Decodable, Equatable {
  struct Player: Decodable, Equatable {
    var id: String
    var name: String
    var ready: Bool
  }

  var id: String
  var game: String
  var rev: Int
  var status: String
  var players: [Player]
  var match: MatchState?
  /// True while the host plays before anyone has accepted the invitation.
  var ahead: Bool? = nil

  var isAhead: Bool { ahead == true && status == "playing" && match != nil }

  var isValid: Bool {
    Site.validID(id) && Site.validID(game) && ["waiting", "playing", "over"].contains(status)
      && players.count <= 32 && (match?.isValid ?? true)
  }
}

/// The full `Table` the server sends, reduced to what the app reads.
struct ServerTable: Decodable {
  struct Match: Decodable {
    struct Observation: Decodable {
      struct Outcome: Decodable {
        var winners: [Int]?
        var coop: String?
        var forfeit: Int?
      }
      var seq: Int
      var me: Int?
      var turn: [Int]
      var seats: [MatchState.Seat]
      var result: Outcome?
    }
    var id: String
    var botting: Bool?
    var observation: Observation
  }
  struct Invitation: Decodable { var open: [Int]? }

  var id: String
  var game: String
  var rev: Int
  var status: String
  var players: [TableState.Player]
  var match: Match?
  var invitation: Invitation?

  var state: TableState {
    TableState(
      id: id, game: game, rev: rev, status: status, players: players,
      match: match.map { m in
        let o = m.observation
        return MatchState(
          id: m.id, seq: o.seq, me: o.me, turn: o.turn, seats: o.seats,
          winners: o.result.map { $0.winners ?? [] }, botting: m.botting ?? false,
          coop: o.result?.coop.map { o.result?.forfeit == nil ? $0 : "early" })
      },
      ahead: !(invitation?.open ?? []).isEmpty)
  }
}

struct Actor: Decodable, Equatable {
  var id: String?
  var name: String
  var guest: Bool

  private enum Keys: String, CodingKey { case id, name, guest }
  /// The server marks a guest with details such as `{ "until": … }`.
  private struct Guest: Decodable {}

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    id = try c.decodeIfPresent(String.self, forKey: .id)
    name = try c.decode(String.self, forKey: .name)
    guest = try c.decodeIfPresent(Guest.self, forKey: .guest) != nil
  }
}

struct TableSummary: Decodable, Identifiable, Equatable {
  var id: String
  var game: String
  var status: String
  var others: [String]
  var myTurn: Bool

  var line: String {
    let who = others.isEmpty ? "" : " with \(others.joined(separator: ", "))"
    if myTurn { return "Your turn\(who)" }
    if status == "waiting" { return "Waiting for players" }
    return others.isEmpty ? "Waiting for someone to join" : "In progress\(who)"
  }
}

/// What `bridge.js` reports.
enum BridgeEvent: Equatable {
  case table(TableState, action: String?)
  case moved(MatchState)
  case session(id: String?, name: String)
  case auth
  case left
  case unavailable(status: Int, reason: String)
  case route(String)
  case ready(String)
  case share(URL)
  /// Whether the page shows a game that also plays sideways.
  case orientation(turns: Bool)

  private struct Wire: Decodable {
    var v: Int
    var type: String
    var action: String?
    var table: TableState?
    var match: MatchState?
    var id: String?
    var name: String?
    var status: Int?
    var reason: String?
    var path: String?
    var url: String?
    var turns: Bool?
  }

  init?(_ text: String) {
    guard text.utf8.count <= 32_768,
      let w = try? JSONDecoder().decode(Wire.self, from: Data(text.utf8)), w.v == 1
    else { return nil }
    switch w.type {
    case "table":
      guard let t = w.table, t.isValid else { return nil }
      self = .table(t, action: w.action)
    case "moved":
      guard let m = w.match, m.isValid else { return nil }
      self = .moved(m)
    case "session": self = .session(id: w.id, name: String((w.name ?? "").prefix(80)))
    case "auth": self = .auth
    case "left": self = .left
    case "unavailable":
      self = .unavailable(status: w.status ?? 0, reason: String((w.reason ?? "").prefix(200)))
    case "route", "ready":
      guard let p = w.path, p.hasPrefix("/"), p.count <= 2000 else { return nil }
      self = w.type == "route" ? .route(p) : .ready(p)
    case "share":
      guard let u = w.url.flatMap({ URL(string: $0) }) else { return nil }
      self = .share(u)
    case "orientation":
      guard let turns = w.turns else { return nil }
      self = .orientation(turns: turns)
    default: return nil
    }
  }
}
