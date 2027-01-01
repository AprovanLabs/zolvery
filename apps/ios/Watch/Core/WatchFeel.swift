#if ZOLVERY_WATCH_TESTS
  @testable import Zolvery
#endif

import Foundation

/// What the wrist feels.
enum WatchFeel: String, Equatable {
  /// A touch was taken.
  case select
  /// A piece landed.
  case move
  case good
  case nope
  /// It is the player's turn again.
  case turn
  case won
  case lost
  case drawn
  case none

  /// What an answer feels like. `mine` says a tap of the player's asked for it.
  static func after(_ was: WidgetState?, _ now: WidgetState, mine: Bool) -> WatchFeel {
    let p = now.picture
    if let given = p.feel.flatMap(WatchFeel.init(rawValue:)) { return given }
    if now.card != nil { return .none }
    let ended = p.over && was?.picture.over != true
    if ended {
      if p.won { return .won }
      // A stage names the winner even where it sends no pieces.
      if p.stage != nil, let w = p.winner, w > 0 { return .lost }
      let s = Standing(p, in: now)
      return s.theirs?.look == .winner ? .lost : .drawn
    }
    if mine { return p.holding || p.stage?.idle != nil ? .select : .move }
    guard let was, !was.shows(same: now) else { return .none }
    return p.up == 0 && was.picture.up != 0 ? .turn : .none
  }
}
