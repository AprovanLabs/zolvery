#if ZOLVERY_WATCH_TESTS
  @testable import Zolvery
#endif

import Combine
import Foundation

/// One game open on the watch.
@MainActor
final class WatchPlay: ObservableObject {
  enum Phase: Equatable {
    case loading
    case playing
    case failed(WidgetTrouble)
  }

  let slug: String
  @Published private(set) var phase = Phase.loading
  @Published private(set) var kept: WidgetShelf.Kept?
  /// True while the player's own move shows ahead of the answer.
  @Published private(set) var waiting = false
  /// The move on its way to the server.
  @Published private(set) var sending: WidgetTap?
  @Published private(set) var aim = WatchAim()
  /// A page the player was sent to the iPhone for.
  @Published var elsewhere: String?

  var feel: (WatchFeel) -> Void = { _ in }
  /// Runs after every answer, so the owner can notice a refused key.
  var answered: () -> Void = {}

  private let table: WidgetTable
  private let shelf: WidgetShelf
  private let pace: Double
  private var room: [Int]?
  private var looking = false

  /// Seconds between looks at a match while it is on screen, and how many in a row.
  static let every: TimeInterval = 20
  static let patience: TimeInterval = 180

  /// `shelf` is where `table` keeps its games. `pace` scales every pause.
  init(slug: String, table: WidgetTable, shelf: WidgetShelf, pace: Double = 1) {
    self.slug = slug
    self.table = table
    self.shelf = shelf
    self.pace = pace
  }

  var state: WidgetState? { kept?.state }
  var trouble: WidgetTrouble? { kept?.trouble }
  var picture: WidgetPicture? { (waiting ? state?.before : nil) ?? state?.picture }
  var busy: Bool { sending != nil || waiting }

  var standing: Standing? {
    guard let state, let picture else { return nil }
    let s = Standing(picture, in: state, waiting: waiting, trouble: waiting ? nil : trouble)
    return WatchFit.plain(s, picture, in: state, chosen: shelf.chosen)
  }

  var targets: WatchTargets? {
    guard let state, let picture else { return nil }
    return WatchTargets(picture, style: WatchFit.style(state))
  }

  /// Whether this board can only be played on the iPhone.
  var handoff: Bool {
    guard let state, state.card == nil else { return false }
    return state.picture.opens == true || WatchFit.dense(state, chosen: shelf.chosen)
  }

  /// What the card on screen says under its title.
  var cardWords: String? { state?.card.flatMap { WatchFit.words($0, chosen: shelf.chosen) } }

  var page: String { state.map { Site.validPage($0.game.path) ? $0.game.path : "/" } ?? "/" }

  /// The server's button, or starting over. A stage that hides the bar draws its own
  /// actions, and starting over stays in reach.
  var button: Standing.Button? {
    guard let state, state.card == nil, let b = standing?.button else { return nil }
    // A board for the iPhone keeps the server's action, such as a rematch.
    if b.tap == .again, handoff { return nil }
    if let s = state.picture.stage, s.hideBar == true {
      if b.tap != .again { return nil }
      // A finished game draws its own way to play again.
      if trouble == nil, s.spots.contains(where: { $0.does == .tap(.again) }) { return nil }
    }
    return b
  }

  /// Whether the native bar shows under the picture.
  var barred: Bool { state?.picture.stage?.hideBar != true }

  /// Whether pressing `button` throws away a game in progress.
  var asksFirst: Bool { button?.tap == .again && standing?.restart == false }

  // MARK: Loading

  func load(room: [Int]? = nil) async {
    if let room, room.count == 2, room[0] > 0, room[1] > 0 {
      self.room = WatchFit.room(CGSize(width: room[0], height: room[1]))
    }
    guard !busy, !looking else { return }
    looking = true
    defer { looking = false }
    if kept == nil {
      // A kept board shows at once while the server is asked.
      if var early = await table.kept(slug) {
        early.state.before = nil
        show(early)
      } else {
        phase = .loading
      }
    }
    let was = kept
    do {
      let next = try await redrawn(table.show(slug, room: self.room))
      answered()
      guard !busy, kept?.turn == was?.turn else { return }
      if let was, was.turn != next.turn { feel(WatchFeel.after(was.state, next.state, mine: false)) }
      var still = next
      still.state.before = nil
      show(still)
    } catch {
      answered()
      guard !busy else { return }
      kept = nil
      phase = .failed(WidgetTrouble(error))
    }
  }

  /// The same game as a stage, once the server draws them. Kept as it was on failure.
  private func redrawn(_ k: WidgetShelf.Kept) async throws -> WidgetShelf.Kept {
    guard k.trouble == nil, WatchFit.stale(k.state, chosen: shelf.chosen) else { return k }
    do {
      guard case .whole(var s) = try await table.api.play(slug, token: k.state.token, room: k.room),
        s.picture.stage != nil, shelf.read(slug)?.turn == k.turn
      else { return k }
      s.before = nil
      var next = k
      next.state = s
      shelf.write(slug, next)
      return next
    } catch {
      guard WidgetTrouble(error) == .empty else { return k }
      shelf.write(slug, nil)
      throw error
    }
  }

  /// Asks the server now, as when a notification tells of this match.
  func look() async {
    // A look under way may have asked too early.
    while looking, !Task.isCancelled { try? await Task.sleep(nanoseconds: 100_000_000) }
    if var k = shelf.read(slug) {
      k.got = nil
      shelf.write(slug, k)
    }
    await load()
  }

  /// Seconds until the next look while this is on screen. Nil when looking won't help.
  var interval: TimeInterval? {
    guard let state, state.refresh != nil, state.live != 0 else { return nil }
    let p = state.picture
    if state.card == nil, !p.over, p.up == 0, !handoff { return nil }
    return state.live.map { min(120, max(10, $0)) } ?? Self.every
  }

  /// Keeps a match fresh for a while. Returns when there is nothing to wait for.
  func follow() async {
    var spent: TimeInterval = 0
    while !Task.isCancelled, spent < Self.patience {
      let gap = interval ?? Self.every
      await pause(gap)
      spent += gap
      guard !Task.isCancelled else { return }
      if interval != nil { await load() }
    }
  }

  private func show(_ next: WidgetShelf.Kept) {
    if next.turn != kept?.turn { aim.rest() }
    kept = next
    phase = .playing
  }

  private func pause(_ seconds: TimeInterval) async {
    try? await Task.sleep(nanoseconds: UInt64(max(0, seconds * pace) * 1e9))
  }

  // MARK: Playing

  func turn(_ steps: Int) {
    guard !busy, !handoff, trouble?.final != true, let targets else { return }
    aim.turn(steps, in: targets)
  }

  func rest() { aim.rest() }

  /// A touch on the picture. While the crown aims, a touch anywhere plays that move.
  func touch(_ point: CGPoint, width: CGFloat) async {
    guard !busy, let targets else { return }
    if handoff { return elsewhere = page }
    if stopped { return await play(.tap(.again)) }
    if let aimed = aim.target(in: targets)?.move { return await play(aimed) }
    await play(targets.move(at: point, width: width))
  }

  /// Whether only a new game helps. Any move then starts over.
  var stopped: Bool { !handoff && trouble?.final == true }

  /// What a double tap plays.
  var quick: WatchMove? {
    guard !busy, let state, let targets else { return nil }
    if stopped { return .tap(.again) }
    if handoff {
      guard standing?.restart == true, let b = button else { return nil }
      return .tap(b.tap)
    }
    if let aimed = aim.target(in: targets) { return aimed.move }
    if let main = targets.main(over: state.picture.over) { return main.move }
    if let s = standing, s.restart, state.picture.stage?.hideBar != true, let b = s.button {
      return .tap(b.tap)
    }
    return nil
  }

  func play(_ move: WatchMove) async {
    guard !busy, let was = kept else { return }
    let tap: WidgetTap
    switch move {
    case .open(let path):
      elsewhere = path
      return
    case .tap(let t): tap = t
    }
    aim.rest()
    if tap == .nothing {
      guard was.state.refresh != nil else { return }
      await table.act(slug, turn: was.turn, tap)
      answered()
      if let next = await table.kept(slug), !busy { show(next) }
      return
    }
    sending = tap
    feel(.select)
    await table.act(slug, turn: was.turn, tap)
    sending = nil
    answered()
    guard let next = await table.kept(slug) else {
      kept = nil
      if WidgetGame.isEntry(slug) { return await load() }
      phase = .failed(.empty)
      return
    }
    if next.trouble != nil {
      feel(.nope)
      return show(next)
    }
    guard next.turn != was.turn else { return show(next) }
    let before = tap == .again ? nil : was.state
    if next.state.before != nil {
      waiting = true
      show(next)
      feel(.move)
      await pause(min(1.5, max(0.6, Double(next.state.wait ?? 900) / 1000)))
      waiting = false
      let after = WatchFeel.after(before, next.state, mine: true)
      feel(after == .move ? .select : after)
    } else {
      show(next)
      let after = WatchFeel.after(before, next.state, mine: tap != .again)
      // The touch itself was felt already.
      if after != .select, after != .move { feel(after) }
    }
  }
}
