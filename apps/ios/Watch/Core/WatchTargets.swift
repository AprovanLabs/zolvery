#if ZOLVERY_WATCH_TESTS
  @testable import Zolvery
#endif

import CoreGraphics
import Foundation

/// What can be done on a picture.
enum WatchMove: Equatable {
  case tap(WidgetTap)
  /// This step needs the iPhone.
  case open(String)
}

/// The places on a picture that take a tap, whether it is a grid or a stage.
struct WatchTargets: Equatable {
  struct Target: Equatable, Identifiable {
    var id: Int
    /// In the units of `size`.
    var frame: CGRect
    var round = false
    var label: String
    var move: WatchMove?
    var crown = true
    var main = false

    func holds(_ p: CGPoint) -> Bool {
      guard round else { return frame.contains(p) }
      let x = (p.x - frame.midX) / (frame.width / 2)
      let y = (p.y - frame.midY) / (frame.height / 2)
      return x * x + y * y <= 1
    }

    func distance(_ p: CGPoint) -> CGFloat { hypot(p.x - frame.midX, p.y - frame.midY) }

    /// How far `p` lies outside the frame.
    func gap(_ p: CGPoint) -> CGFloat {
      hypot(max(frame.minX - p.x, 0, p.x - frame.maxX), max(frame.minY - p.y, 0, p.y - frame.maxY))
    }

    /// Names this target for tests: the cell it plays, or else its place.
    var name: String {
      if case .tap(.cell(let c)) = move { return "watch-cell-\(c)" }
      return "watch-spot-\(id)"
    }
  }

  /// Points below which a near miss on a grid goes to the closest move.
  static let small: CGFloat = 30
  /// Points outside a small spot on a stage that still reach it.
  static let slack: CGFloat = 8

  var size: CGSize
  var targets: [Target] = []
  /// What a tap outside every target does.
  var idle = WatchMove.tap(.nothing)
  var grid = false

  var aspect: CGFloat { size.width / size.height }

  init(_ p: WidgetPicture, style: WatchFit.Style = .cells) {
    if let s = p.stage {
      size = CGSize(width: s.w, height: s.h)
      if let cell = s.idle { idle = .tap(.cell(cell)) }
      for (i, spot) in s.spots.enumerated() {
        guard let f = s.frame(spot, width: s.w) else { continue }
        var move: WatchMove?
        switch spot.does {
        case .tap(.pick): if spot.label.isEmpty { continue }
        case .tap(let t): move = .tap(t)
        case .open(let link): move = .open(Site.path(fromAppLink: link) ?? "/")
        case .nothing: if spot.label.isEmpty { continue }
        }
        targets.append(
          Target(
            id: i, frame: f, round: spot.round == true, label: spot.label, move: move,
            crown: spot.crown != false, main: spot.main == true))
      }
      return
    }
    grid = true
    size = CGSize(width: p.cols, height: p.rows)
    var seen = Set<Int>()
    let taps = p.taps.filter { (0..<p.rows * p.cols).contains($0) && seen.insert($0).inserted }.sorted()
    if style == .columns, !p.holding {
      let cols = Set(taps.map { $0 % p.cols }).sorted()
      targets = cols.map { c in
        Target(
          id: c, frame: CGRect(x: c, y: 0, width: 1, height: p.rows), label: "Column \(c + 1)",
          move: .tap(.cell(taps.first { $0 % p.cols == c }!)))
      }
      return
    }
    targets = taps.map { i in
      Target(
        id: i, frame: CGRect(x: i % p.cols, y: i / p.cols, width: 1, height: 1),
        label: p.label(i), move: .tap(.cell(i)))
    }
  }

  /// The stops the Digital Crown steps through.
  var stops: [Target] {
    targets.filter {
      if case .tap = $0.move { return $0.crown }
      return false
    }
  }

  /// What a double tap plays when the crown has chosen nothing.
  func main(over: Bool) -> Target? {
    targets.first { $0.main && $0.crown && $0.move != nil }
      ?? (over ? stops.first { $0.move == .tap(.again) } : nil)
  }

  /// The move for a touch at `point` on a picture shown `width` points wide.
  func move(at point: CGPoint, width: CGFloat) -> WatchMove {
    guard width > 0 else { return idle }
    let k = size.width / width
    let p = CGPoint(x: point.x * k, y: point.y * k)
    let live = targets.filter { $0.move != nil }
    if let hit = live.last(where: { $0.holds(p) }) { return hit.move! }
    // Fingers cover several small cells, so a near miss still counts.
    if grid, 1 / k < Self.small,
      let near = live.min(by: { $0.distance(p) < $1.distance(p) }), near.distance(p) <= 0.95
    {
      return near.move!
    }
    if !grid, idle == .tap(.nothing),
      let near = stops.filter({ min($0.frame.width, $0.frame.height) / k < Self.small })
        .min(by: { ($0.gap(p), $0.distance(p)) < ($1.gap(p), $1.distance(p)) }),
      near.gap(p) / k <= Self.slack
    {
      return near.move!
    }
    return idle
  }

  func frame(_ t: Target, width: CGFloat) -> CGRect {
    let k = width / size.width
    return CGRect(x: t.frame.minX * k, y: t.frame.minY * k, width: t.frame.width * k, height: t.frame.height * k)
  }
}

/// The move the Digital Crown points at.
struct WatchAim: Equatable {
  private(set) var index: Int?
  /// Where the last aim was, so the next turn starts nearby.
  private var last: CGPoint?

  func target(in t: WatchTargets) -> WatchTargets.Target? {
    let stops = t.stops
    guard let index, stops.indices.contains(index) else { return nil }
    return stops[index]
  }

  /// Moves `steps` stops along. The first turn picks up near the last aim, or in the middle.
  mutating func turn(_ steps: Int, in t: WatchTargets) {
    let stops = t.stops
    guard !stops.isEmpty, steps != 0 else { return }
    let next: Int
    if let index, stops.indices.contains(index) {
      next = min(stops.count - 1, max(0, index + steps))
    } else if let last {
      next = stops.indices.min { stops[$0].distance(last) < stops[$1].distance(last) }!
    } else {
      next = stops.count / 2
    }
    index = next
    last = CGPoint(x: stops[next].frame.midX, y: stops[next].frame.midY)
  }

  mutating func rest() { index = nil }
}
