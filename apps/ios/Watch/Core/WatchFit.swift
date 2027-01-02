#if ZOLVERY_WATCH_TESTS
  @testable import Zolvery
#endif

import CoreGraphics
import Foundation

/// Which games play well on a watch. A server that knows watches chooses them itself.
enum WatchFit {
  static let surface = "watch"

  /// How a game without a stage is played.
  enum Style {
    case cells
    /// Every cell of a column makes the same move.
    case columns
  }

  /// Games offered until the server chooses. Chess and Reversi are left out: on an 8 by 8
  /// board each square is under 4 mm wide, and most moves sit beside another.
  static let known: [String: Style] = ["tic-tac-toe": .cells, "four-in-a-row": .columns]

  /// The room the server tries games in before it lists them for watches.
  static let tried = CGSize(width: 176, height: 160)

  /// The room to ask for. A smaller watch asks for at least the tried room in its own
  /// shape and scales the picture down, since a tighter layout may send a turn to the iPhone.
  static func room(_ size: CGSize) -> [Int] {
    let k = max(tried.width / size.width, tried.height / size.height)
    guard k > 1 else { return [Int(size.width), Int(size.height)] }
    // The server rounds down to a multiple of 4.
    return [size.width, size.height].map { Int(($0 * k / 4 - 0.001).rounded(.up)) * 4 }
  }

  /// The entry that follows whichever match needs the player next.
  static let latest = "_latest"

  static func offer(_ games: [WidgetGame], chosen: Bool) -> [WidgetGame] {
    if chosen { return games }
    return games.compactMap { g in
      guard WidgetGame.isEntry(g.slug) else { return known[g.slug] != nil ? g : nil }
      // Each match has a row of its own here.
      guard g.slug != latest else { return nil }
      var g = g
      if g.strong == nil, g.subtitle?.hasPrefix("Your turn") == true { g.strong = true }
      return g
    }
  }

  /// What a card says under its title. Cards written for a widget tell the player to tap.
  static func words(_ card: WidgetCard, chosen: Bool) -> String? {
    chosen || card.text?.hasPrefix("Tap ") != true ? card.text : nil
  }

  /// A server that doesn't choose keeps word of a rematch asked for to VoiceOver, so the
  /// button would vanish without a sign. The bar says it.
  static func plain(_ s: Standing, _ p: WidgetPicture, in state: WidgetState, chosen: Bool) -> Standing {
    guard !chosen, state.refresh != nil, p.stage == nil, p.over, case .note = s.middle,
      p.status.components(separatedBy: ". ").contains("Waiting for a rematch")
    else { return s }
    var s = s
    s.middle = .note("Rematch asked")
    return s
  }

  /// Whether a game kept from before the server drew stages should be asked for again.
  static func stale(_ s: WidgetState, chosen: Bool) -> Bool {
    chosen && s.refresh == nil && s.card == nil && s.picture.stage == nil
  }

  /// Whether a board from a server that doesn't choose is too dense to play here.
  static func dense(_ s: WidgetState, chosen: Bool) -> Bool {
    let p = s.picture
    guard !chosen, s.card == nil, p.stage == nil, known[s.game.slug] == nil else { return false }
    // A single cell is the game's art, which tells the player to open the app.
    if p.rows == 1, p.cols == 1, p.taps.isEmpty { return true }
    return max(p.rows, p.cols) > 6 && !columns(p, entry: true)
  }

  static func style(_ s: WidgetState) -> Style {
    if let style = known[s.game.slug] { return style }
    return columns(s.picture, entry: false) ? .columns : .cells
  }

  /// A 6 by 7 board on which each column takes taps whole or not at all. An entry doesn't
  /// name its game, so while it waits a board of that shape counts as one.
  private static func columns(_ p: WidgetPicture, entry: Bool) -> Bool {
    guard p.rows == 6, p.cols == 7, !p.holding else { return false }
    if p.taps.isEmpty { return entry }
    let taps = Set(p.taps)
    return (0..<p.cols).allSatisfy { c in
      let n = (0..<p.rows).filter { taps.contains($0 * p.cols + c) }.count
      return n == 0 || n == p.rows
    }
  }

  /// Neighboring games under one heading.
  struct Group: Identifiable, Equatable {
    var id: Int
    var title: String?
    var games: [WidgetGame]
  }

  static func groups(_ games: [WidgetGame]) -> [Group] {
    var games = games
    // A server that names no sections still gets matches apart from games.
    if games.allSatisfy({ $0.section == nil }),
      games.contains(where: { WidgetGame.isEntry($0.slug) })
    {
      for i in games.indices {
        games[i].section = WidgetGame.isEntry(games[i].slug) ? "Your games" : "Against the computer"
      }
    }
    // One heading over the whole list says nothing.
    if Set(games.map(\.section)).count == 1 {
      return games.isEmpty ? [] : [Group(id: 0, title: nil, games: games)]
    }
    return WidgetPage.sections(games).enumerated().map {
      Group(id: $0.offset, title: $0.element.title, games: $0.element.games)
    }
  }

  /// The line under a game's name. A match says whose turn it is. A game says whether
  /// one is under way, or else what it is when that fits in a few words.
  static func line(_ g: WidgetGame, going: Bool) -> String? {
    if WidgetGame.isEntry(g.slug) { return g.subtitle }
    if going { return "In progress" }
    return g.subtitle.flatMap { $0.count <= brief ? $0 : nil }
  }
  static let brief = 24

  /// The entry a turn notification is about. `games` is the server's whole list. A match
  /// past its end opens through the entry the notification names, or else the latest one.
  /// `keyed` says the watch holds a key, without which no entry opens.
  static func entry(for info: [AnyHashable: Any], in games: [WidgetGame], keyed: Bool = false) -> String? {
    guard let z = info["zolvery"] as? [String: Any] else { return nil }
    let entries = games.filter { WidgetGame.isEntry($0.slug) }
    let named = (z["widget"] as? String).flatMap { WidgetGame.isEntry($0) ? $0 : nil }
    if let named, entries.contains(where: { $0.slug == named }) { return named }
    let table = (z["table"] as? String) ?? (z["path"] as? String).flatMap(Site.table(inPath:))
    let listed = table.flatMap { t in entries.first { Site.table(inPath: $0.path) == t } }
    if let listed { return listed.slug }
    if let named, keyed { return named }
    guard table != nil else { return nil }
    return entries.first { $0.slug == latest }?.slug
  }
}
