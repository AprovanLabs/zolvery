import SwiftUI

/// The outline of a target, grown or shrunk evenly.
struct WatchOutline: Shape {
  var radius: CGFloat
  /// Points outside the frame. Negative goes inside.
  var grow: CGFloat = 0

  init(_ target: CGRect, round: Bool) {
    let side = min(target.width, target.height)
    radius = round ? side / 2 : min(10, side * 0.2)
  }

  var animatableData: AnimatablePair<CGFloat, CGFloat> {
    get { AnimatablePair(radius, grow) }
    set { (radius, grow) = (newValue.first, newValue.second) }
  }

  func grown(_ by: CGFloat) -> WatchOutline {
    var o = self
    o.grow += by
    return o
  }

  func path(in rect: CGRect) -> Path {
    let r = rect.insetBy(dx: -grow, dy: -grow)
    guard r.width > 0, r.height > 0 else { return Path() }
    let c = max(0, min(radius + grow, r.width / 2, r.height / 2))
    return Path(roundedRect: r, cornerRadius: c, style: .circular)
  }
}

/// Everything outside an outline.
private struct Outside: Shape {
  var outline: WatchOutline
  var animatableData: WatchOutline.AnimatableData {
    get { outline.animatableData }
    set { outline.animatableData = newValue }
  }
  func path(in rect: CGRect) -> Path {
    var p = Path(rect.insetBy(dx: -40, dy: -40))
    p.addPath(outline.path(in: rect))
    return p
  }
}

/// Marks the move the Digital Crown points at. Ink and white only, since games use
/// color for their sides, and nothing covers the target itself.
struct WatchMark: View {
  let frame: CGRect
  let round: Bool
  /// The size of the picture, which the outline stays inside.
  let room: CGSize
  let dark: Bool

  private static let gap: CGFloat = 1.5
  private static let edge: CGFloat = 2.25

  var body: some View {
    let reach = Self.gap + Self.edge
    let bounds = CGRect(origin: .zero, size: room).insetBy(dx: reach, dy: reach)
    let kept = frame.intersection(bounds)
    let f = kept.isNull || kept.width < 4 || kept.height < 4 ? frame : kept
    let o = WatchOutline(f, round: round)
    let s = min(1.1, max(0.6, min(f.width, f.height) / 44))
    let ink = dark ? Color.white : Color.ink
    let gap = dark ? Color.ink : Color.white
    ZStack {
      ZStack {
        o.grown(7 * s).fill(ink.opacity(0.4)).blur(radius: 7 * s)
        o.grown(4 * s).fill(ink.opacity(0.75)).blur(radius: 3 * s)
      }
      .mask { Outside(outline: o).fill(style: FillStyle(eoFill: true)) }
      o.grown(reach / 2).stroke(ink.opacity(0.92), lineWidth: reach).blur(radius: 0.4)
      o.grown(Self.gap / 2).stroke(gap, lineWidth: Self.gap)
    }
    .frame(width: f.width, height: f.height)
    .offset(x: f.minX, y: f.minY)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
