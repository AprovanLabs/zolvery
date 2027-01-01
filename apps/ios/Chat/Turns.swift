import Foundation

/// The games this prototype offers. `open` games hide nothing from either player.
struct ChatGame: Identifiable, Equatable {
  let id: String
  let name: String
  let open: Bool

  static let all = [
    ChatGame(id: "four-in-a-row", name: "Four in a Row", open: true),
    ChatGame(id: "upslope", name: "Upslope", open: true),
    ChatGame(id: "mancala", name: "Mancala", open: true),
    ChatGame(id: "reversi", name: "Reversi", open: true),
    // A longer game and one with dragging and hidden pieces, to test the limits.
    ChatGame(id: "chess", name: "Chess", open: true),
    ChatGame(id: "naval-battle", name: "Naval Battle", open: false),
  ]

  static func find(_ id: String) -> ChatGame? { all.first { $0.id == id } }
}

/// What a bubble says. Both people in the chat read the same words.
struct Bubble: Equatable {
  var table: String
  var path: String
  var caption: String
  var subcaption: String
  var summary: String
  var image: Data?
}

/// Follows one table and decides when the chat should hear about it.
struct Turns {
  private(set) var table: TableState?
  var me: String?
  /// True from this player's move until the turn has passed.
  private var owed = false

  init(table: TableState? = nil, me: String? = nil) {
    self.table = table
    self.me = me
  }

  var seated: Bool { table?.players.contains { $0.id == me } ?? false }

  /// Takes news of the table. True means send a bubble now.
  mutating func take(_ next: TableState, action: String?) -> Bool {
    var next = next
    if let old = table, old.id == next.id {
      if next.rev < old.rev {
        // The socket can bring newer news before an action's answer. The action still counts.
        guard action != nil else { return false }
        next = old
      }
      // A move's answer can arrive before the table catches up.
      if let a = old.match, let b = next.match, a.id == b.id, a.seq > b.seq, !b.over {
        next.match = a
      }
    }
    table = next
    switch action {
    case "forfeit", "claim":
      owed = false
      return next.match?.hasOthers ?? false
    case "rematch":
      owed = false
      return next.players.count > 1 && (next.status == "playing" || askedRematch)
    case "start":
      return next.match?.hasOthers ?? false
    default:
      return settle()
    }
  }

  mutating func moved(_ m: MatchState) -> Bool {
    guard var t = table, let old = t.match, old.id == m.id else { return false }
    if m.seq >= old.seq && !old.over { t.match = m }
    if m.over { t.status = "over" }
    table = t
    owed = true
    return settle()
  }

  private mutating func settle() -> Bool {
    guard owed, let m = table?.match else { return false }
    if m.botting || m.myTurn { return false }
    owed = false
    return m.hasOthers
  }

  private var askedRematch: Bool {
    table?.status == "over" && (table?.players.contains { $0.id == me && $0.ready } ?? false)
  }

  private var myName: String {
    if let m = table?.match, let seat = m.me { return m.name(seat) }
    return table?.players.first { $0.id == me }?.name ?? "Someone"
  }

  /// The line under the board, for this player.
  var status: String {
    guard let t = table else { return "" }
    if t.status == "waiting" { return seated ? "Invite someone to play" : "Join to play" }
    guard let m = t.match else { return "Game over" }
    if t.isAhead {
      if m.me == nil { return "Accept to play" }
      if !m.myTurn { return "Waiting for them to join" }
      return m.seq == 0 ? "Make the first move" : "Your turn"
    }
    if askedRematch { return m.coop == nil ? "Rematch requested" : "Asked to play again" }
    if let coop = m.coop {
      switch coop {
      case "won": return m.me == nil ? "Won together" : "You won together"
      case "lost": return m.me == nil ? "Lost together" : "You lost together"
      case "early": return "Game ended early"
      default: return "Game over"
      }
    }
    if let w = m.winners {
      if w.count != 1 { return "It's a draw" }
      return w[0] == m.me ? "You won" : "\(m.name(w[0])) won"
    }
    if m.myTurn { return "Your turn" }
    return m.turn.first.map { "\(m.name($0))'s turn" } ?? "Waiting"
  }

  var sendLabel: String {
    guard let t = table else { return "Send" }
    if t.status == "waiting" || t.isAhead { return "Send invite" }
    if askedRematch { return t.match?.coop == nil ? "Send rematch" : "Send invite" }
    return t.status == "over" ? "Send result" : "Send move"
  }

  /// Whether there is anyone in the chat to send to.
  var canSend: Bool {
    guard let t = table else { return false }
    if t.status == "waiting" { return seated }
    guard let m = t.match else { return false }
    return m.me != nil && m.hasOthers
  }

  func bubble(game: String) -> Bubble? {
    guard let t = table else { return nil }
    var sub = "\(myName) invited you"
    var summary = "\(myName) invited you to play \(game)"
    var moment = t.status == "waiting" ? nil : t.match
    if t.isAhead, let m = t.match {
      // Nobody has taken the other seat yet, so there is no one to name.
      if m.seq == 0 { moment = nil } else { summary = "\(myName) invited you to play \(game) and made the first move" }
    } else if t.status != "waiting", let m = t.match {
      if askedRematch {
        sub = m.coop == nil ? "\(myName) wants a rematch" : "\(myName) wants to play again"
        summary = m.coop == nil ? "\(myName) asked for a rematch" : "\(myName) wants to play again"
      } else if let coop = m.coop {
        switch coop {
        case "won", "lost":
          sub = coop == "won" ? "Won together" : "Lost together"
          summary = "Everyone \(coop) \(game) together"
        case "early":
          sub = "Game ended early"
          summary = "\(game) ended early"
        default:
          sub = "Game over"
          summary = "\(game) is over"
        }
      } else if let w = m.winners {
        sub = w.count == 1 ? "\(m.name(w[0])) won" : "It's a draw"
        summary = w.count == 1 ? "\(m.name(w[0])) won at \(game)" : "\(game) ended in a draw"
      } else {
        let next = m.turn.map { m.name($0) }.joined(separator: " and ")
        sub = next.isEmpty ? "Game in progress" : "\(next)'s move"
        summary = m.seq == 0 ? "\(game) started" : "\(myName) played \(game)"
      }
    }
    return Bubble(
      table: t.id, path: Site.path(table: t.id, match: moment),
      caption: game, subcaption: sub, summary: summary)
  }
}
