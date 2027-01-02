import ImageIO
import SwiftUI
import UIKit
import WidgetKit

/// Decodes pictures no larger than they are shown, since widgets get little memory.
enum WidgetArt {
  static func image(_ data: Data, most: Int) -> UIImage? {
    let plain = [kCGImageSourceShouldCache: false] as CFDictionary
    guard let source = CGImageSourceCreateWithData(data as CFData, plain) else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: most,
    ]
    guard let made = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      return nil
    }
    return UIImage(cgImage: made)
  }

  /// The winner's badge. A picture keeps its colors on tinted Home Screens.
  static let crown: UIImage = {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    let box = CGRect(x: 0, y: 0, width: 16, height: 16)
    return UIGraphicsImageRenderer(size: box.size, format: format).image { _ in
      let disc = UIBezierPath(ovalIn: box.insetBy(dx: 0.75, dy: 0.75))
      UIColor(Color.gold).setFill()
      disc.fill()
      UIColor(Color.ink).setStroke()
      disc.lineWidth = 1.5
      disc.stroke()
      let look = UIImage.SymbolConfiguration(pointSize: 7.5, weight: .bold)
      if let mark = UIImage(systemName: "crown.fill", withConfiguration: look)?
        .withTintColor(UIColor(Color.ink), renderingMode: .alwaysOriginal)
      {
        mark.draw(at: CGPoint(x: (16 - mark.size.width) / 2, y: (16 - mark.size.height) / 2))
      }
    }
  }()

  /// Marks the current game in the picker.
  static let check: UIImage = {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    let box = CGRect(x: 0, y: 0, width: 22, height: 22)
    return UIGraphicsImageRenderer(size: box.size, format: format).image { _ in
      UIColor.white.setFill()
      UIBezierPath(ovalIn: box).fill()
      UIColor(Color.ink).setFill()
      UIBezierPath(ovalIn: box.insetBy(dx: 2, dy: 2)).fill()
      let look = UIImage.SymbolConfiguration(pointSize: 9, weight: .bold)
      if let mark = UIImage(systemName: "checkmark", withConfiguration: look)?
        .withTintColor(.white, renderingMode: .alwaysOriginal)
      {
        mark.draw(at: CGPoint(x: (22 - mark.size.width) / 2, y: (22 - mark.size.height) / 2))
      }
    }
  }()
}

extension Image {
  /// Keeps a game's colors on tinted and clear Home Screens.
  func full() -> some View { resizable().widgetAccentedRenderingMode(.fullColor) }
}

/// The board, a grid of tap targets over it, and the bar under it. `tap` wraps each target
/// in whatever button its host supports. A touch on the bar opens the game.
struct WidgetBoard<Tap: View>: View {
  let state: WidgetState
  var waiting = false
  var trouble: WidgetTrouble?
  /// An entry that needs the player, pointed out in the bar.
  var news: WidgetCue?
  let tap: (WidgetTap, AnyView) -> Tap
  private let image: UIImage?
  private let icon: UIImage?

  init(
    state: WidgetState, waiting: Bool = false, trouble: WidgetTrouble? = nil, news: WidgetCue? = nil,
    tap: @escaping (WidgetTap, AnyView) -> Tap
  ) {
    self.state = state
    self.waiting = waiting
    self.trouble = trouble
    self.news = news
    self.tap = tap
    icon = news?.icon.flatMap { WidgetArt.image($0, most: 96) }
    // Decoded once, outside the layout below.
    let p = (waiting ? state.before : nil) ?? state.picture
    image = state.card == nil
      ? WidgetArt.image(p.image, most: p.stage == nil ? 720 : WidgetStage.pixels) : nil
  }

  static var margin: CGFloat { WidgetRoom.margin }
  static var bar: CGFloat { 36 }
  static var gap: CGFloat { 4 }

  private var picture: WidgetPicture { (waiting ? state.before : nil) ?? state.picture }

  var body: some View {
    if let card = state.card { WidgetNotice(card).picking(tap) } else { table }
  }

  private var table: some View {
    GeometryReader { room in
      let stage = picture.stage
      let barred = stage?.hideBar != true
      let ratio = stage?.aspect ?? CGFloat(picture.cols) / CGFloat(picture.rows)
      let high = max(0, room.size.height - (barred ? Self.bar + Self.gap : 0))
      let wide = min(room.size.width, high * ratio)
      let under = max(wide, min(room.size.width, 300))
      VStack(spacing: Self.gap) {
        Group {
          if let stage { self.stage(stage, wide) } else { board }
        }
        .frame(width: wide, height: wide / ratio)
        if barred {
          WidgetBar(
            standing: Standing(picture, in: state, waiting: waiting, trouble: trouble),
            game: state.game, pieces: state.pieces, news: cue, width: under, tap: tap
          )
          .frame(width: under, height: Self.bar)
        }
      }
      .frame(width: room.size.width, height: room.size.height)
    }
    .padding([.horizontal, .top], Self.margin)
    .padding(.bottom, WidgetRoom.bottom)
    .foregroundStyle(Color.ink)
    .environment(\.layoutDirection, .leftToRight)
  }

  private var cue: WidgetNews<Tap>? {
    news.map { WidgetNews(cue: $0, icon: icon, waiting: waiting, tap: tap) }
  }

  private var art: some View {
    Group {
      if let image {
        Image(uiImage: image).full()
      } else {
        Color.soft
      }
    }
    .accessibilityHidden(true)
  }

  private func framed(_ art: some View) -> some View {
    let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
    return art.clipShape(shape)
      .overlay { shape.strokeBorder(Color.ink, lineWidth: 2).allowsHitTesting(false) }
  }

  private var board: some View {
    // Without targets a touch opens the game, through the widget's own link.
    framed(art).overlay { if picture.opens != true { cells } }
  }

  private func stage(_ s: WidgetStage, _ wide: CGFloat) -> some View {
    let failed = s.hideBar == true ? trouble : nil
    return Group {
      if s.bare == true { art } else { framed(art) }
    }
    .privacySensitive(s.private == true)
    .overlay {
      if failed?.final == true {
        tap(.again, area).accessibilityLabel("Play again")
      } else if picture.opens != true {
        spots(s, wide)
      }
    }
    .overlay(alignment: .topLeading) {
      if let cue, let f = cue.cue.place(on: s, width: wide, trouble: failed) {
        cue.grounded(f.size).padding(.leading, f.minX).padding(.top, f.minY)
      }
    }
    .overlay(alignment: .bottom) {
      if let failed {
        HStack(spacing: 5) {
          Image(systemName: failed.icon).font(.system(size: 12, weight: .semibold))
          Text(failed.brief).font(.system(size: 13, weight: .semibold)).lineLimit(1)
        }
        .padding(.horizontal, 12)
        .frame(height: 28)
        .background(Capsule().fill(.white))
        .overlay { Capsule().strokeBorder(Color.ink.opacity(0.15), lineWidth: 1) }
        .padding(8)
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(failed.title)
      }
    }
  }

  private func spots(_ s: WidgetStage, _ wide: CGFloat) -> some View {
    ZStack(alignment: .topLeading) {
      tap(waiting ? .nothing : s.idle.map { .cell($0) } ?? .nothing, area).accessibilityHidden(true)
      if !waiting {
        ForEach(Array(s.spots.enumerated()), id: \.offset) { _, spot in
          if let f = s.frame(spot, width: wide) {
            target(spot, f.size)
              .frame(width: f.width, height: f.height)
              .padding(.leading, f.minX)
              .padding(.top, f.minY)
          }
        }
      }
    }
  }

  @ViewBuilder private func target(_ spot: WidgetSpot, _ size: CGSize) -> some View {
    let shape = spot.round == true ? AnyShape(Ellipse()) : AnyShape(Rectangle())
    let face = Color.clear.frame(width: size.width, height: size.height).contentShape(shape)
    switch spot.does {
    case .tap(let t):
      tap(t, AnyView(face)).accessibilityLabel(spot.label).accessibilityIdentifier("widget-cell")
    case .open(let link):
      Link(destination: link) { face }.accessibilityLabel(spot.label)
    case .nothing:
      if !spot.label.isEmpty {
        // WidgetKit keeps only drawn views for VoiceOver.
        Color.white.opacity(0.01).frame(width: size.width, height: size.height)
          .accessibilityElement()
          .accessibilityLabel(spot.label)
          .allowsHitTesting(false)
      }
    }
  }

  private var area: AnyView {
    AnyView(Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle()))
  }

  /// One target under the grid catches touches on cells that take none.
  private var cells: some View {
    ZStack {
      tap(.nothing, area).accessibilityHidden(true)
      if !waiting {
        VStack(spacing: 0) {
          ForEach(0..<picture.rows, id: \.self) { r in
            HStack(spacing: 0) {
              ForEach(0..<picture.cols, id: \.self) { c in
                let i = r * picture.cols + c
                if picture.takes(i) {
                  tap(.cell(i), area).accessibilityLabel(picture.label(i))
                    .accessibilityIdentifier("widget-cell")
                } else {
                  Color.clear.allowsHitTesting(false).accessibilityHidden(true)
                }
              }
            }
          }
        }
      }
    }
  }
}

/// Both sides face each other under the board. The one to move stands out.
struct WidgetBar<Tap: View>: View {
  let standing: Standing
  let game: WidgetGame
  let pieces: [UIImage?]
  let news: WidgetNews<Tap>?
  let place: WidgetCue.Place?
  let tap: (WidgetTap, AnyView) -> Tap

  /// `width` is the bar's, and decides where `news` fits.
  init(
    standing: Standing, game: WidgetGame, pieces: [Data]?, news: WidgetNews<Tap>? = nil,
    width: CGFloat = 0, tap: @escaping (WidgetTap, AnyView) -> Tap
  ) {
    self.standing = standing
    self.game = game
    self.pieces = (pieces ?? []).map { WidgetArt.image($0, most: 96) }
    self.news = news
    self.tap = tap
    let middle = width - 2 * (32 + 4)
    let between = middle - 2 * (Self.room(standing) + 6)
    place = news?.cue.place(in: standing, middle: middle, between: between)
  }

  /// Tinted and clear Home Screens paint every shape in one color, so a filled
  /// circle would hide what is on it.
  @Environment(\.widgetRenderingMode) private var mode
  private var tinted: Bool { mode == .accented }

  var body: some View {
    HStack(spacing: 4) {
      WidgetPickButton(tap: tap)
      if let news, let place {
        // Buttons can't sit inside a link, so each side opens the game by itself.
        if place == .across {
          news.frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
          HStack(spacing: 6) {
            opens(
              side(standing.mine, leading: true).frame(minWidth: room, alignment: .leading)
                .frame(maxHeight: .infinity).contentShape(Rectangle()))
            news.frame(maxWidth: .infinity, maxHeight: .infinity)
            Link(destination: game.link) {
              other.frame(minWidth: room, maxWidth: room, maxHeight: .infinity, alignment: .trailing)
                .contentShape(Rectangle())
            }
            .accessibilityHidden(true)
          }
        }
      } else {
        opens(sides)
      }

      if let b = standing.button {
        tap(b.tap, AnyView(button(b.symbol)))
          .accessibilityLabel(b.label)
          .accessibilityShowsLargeContentViewer { Label(b.label, systemImage: b.symbol) }
      } else {
        Color.clear.frame(width: 32, height: 36).accessibilityHidden(true)
      }
    }
  }

  private func opens(_ face: some View) -> some View {
    Link(destination: game.link) {
      face
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(standing.spoken)
    }
    .accessibilityLabel(standing.spoken)
    .accessibilityHint("Opens \(game.name) in Zolvery")
    .accessibilityIdentifier("widget-standing")
  }

  @ViewBuilder private var other: some View {
    if let theirs = standing.theirs { side(theirs, leading: false) } else { Color.clear }
  }

  /// Both sides take the same room, so the middle stays put.
  private var sides: some View {
    HStack(spacing: 6) {
      side(standing.mine, leading: true).frame(minWidth: room, alignment: .leading)
      middle.frame(maxWidth: .infinity)
      Group { other }
        .frame(minWidth: room, alignment: .trailing)
    }
    .frame(maxHeight: .infinity)
    .contentShape(Rectangle())
  }

  private static func room(_ s: Standing) -> CGFloat { s.mine.score == nil ? 32 : 60 }
  private var room: CGFloat { Self.room(standing) }

  private func side(_ s: Standing.Side, leading: Bool) -> some View {
    let strong = s.look == .active || s.look == .winner
    return HStack(spacing: 4) {
      if leading { mark(s, strong) }
      if let score = s.score {
        Text(score)
          .font(.system(size: 16, weight: .bold, design: .rounded).monospacedDigit())
          .foregroundStyle(s.look == .waiting ? Color.muted : Color.ink)
          .lineLimit(1)
          .contentTransition(.numericText())
      }
      if !leading { mark(s, strong) }
    }
    .fixedSize()
  }

  private func mark(_ s: Standing.Side, _ strong: Bool) -> some View {
    ZStack {
      // The ring is always there, faint for the side that waits.
      Circle().strokeBorder(strong ? Color.ink : Color.ink.opacity(0.12), lineWidth: strong ? 2 : 1.5)
        .widgetAccentable(strong)
      piece(s.index).frame(width: 20, height: 20).opacity(s.look == .waiting ? 0.35 : 1)
    }
    .frame(width: 32, height: 32)
    .overlay(alignment: s.index == 0 ? .topLeading : .topTrailing) {
      if s.look == .winner {
        Image(uiImage: WidgetArt.crown).full().frame(width: 16, height: 16)
          .offset(x: s.index == 0 ? -5 : 5, y: -4)
      }
    }
  }

  @ViewBuilder private func piece(_ i: Int) -> some View {
    if i < pieces.count, let image = pieces[i] {
      Image(uiImage: image).full().aspectRatio(contentMode: .fit)
    } else {
      Circle().fill(i == 0 ? Color(red: 0.48, green: 0.64, blue: 1) : Color(red: 1, green: 0.6, blue: 0.38))
        .overlay { Circle().strokeBorder(Color.ink, lineWidth: 1.5) }
    }
  }

  @ViewBuilder private var middle: some View {
    switch standing.middle {
    case .name(let name): words(name, quiet: true)
    case .note(let note): words(note, quiet: false)
    case .thinking:
      HStack(spacing: 3) {
        ForEach(0..<3, id: \.self) { _ in Circle().fill(Color.muted).frame(width: 4, height: 4) }
      }
    case .trouble(let t):
      HStack(spacing: 4) {
        Image(systemName: t.icon).font(.system(size: 12, weight: .semibold))
        words(t.brief, quiet: false)
      }
    }
  }

  private func words(_ text: String, quiet: Bool) -> some View {
    Text(text)
      .font(.system(size: 14, weight: quiet ? .medium : .semibold))
      .foregroundStyle(quiet ? Color.muted : Color.ink)
      .lineLimit(1)
      .minimumScaleFactor(0.8)
  }

  private func button(_ symbol: String) -> some View {
    let loud = standing.restart
    return ZStack {
      if loud {
        if tinted { Circle().strokeBorder(Color.ink, lineWidth: 1.5) } else { Circle().fill(Color.ink) }
      }
      Image(systemName: symbol)
        .font(.system(size: loud ? 13 : 15, weight: loud ? .bold : .semibold))
        .foregroundStyle(loud ? (tinted ? Color.ink : .white) : Color.muted)
    }
    .frame(width: 28, height: 28)
    .frame(width: 32, height: 36)
    .contentShape(Rectangle())
  }
}

/// A pill in the bar that leads to an entry needing the player, with a button that
/// dismisses it.
struct WidgetNews<Tap: View>: View {
  let cue: WidgetCue
  let icon: UIImage?
  var waiting = false
  let tap: (WidgetTap, AnyView) -> Tap

  static var height: CGFloat { 30 }
  /// The width that takes a touch on the cross. It is as tall as the bar.
  static var close: CGFloat { 36 }
  private static var side: CGFloat { 22 }

  @Environment(\.widgetRenderingMode) private var mode

  var body: some View { pill }

  private var pill: some View {
    HStack(spacing: 0) {
      tap(waiting ? .nothing : cue.jump, AnyView(face))
        .accessibilityLabel(cue.spoken)
        .accessibilityHint("Shows this game in the widget")
        .accessibilityIdentifier("widget-news")
      tap(waiting ? .nothing : cue.dismiss, AnyView(cross))
        .accessibilityLabel("Dismiss")
        .accessibilityHint("Hides this until the next turn")
        .accessibilityIdentifier("widget-news-dismiss")
    }
    .background {
      Group {
        if mode == .accented {
          Capsule().strokeBorder(Color.ink, lineWidth: 1)
        } else {
          Capsule().fill(Color.soft)
        }
      }
      .frame(height: Self.height)
      .allowsHitTesting(false)
    }
  }

  /// The same over a stage's picture, hiding what was drawn there.
  func grounded(_ size: CGSize) -> some View {
    ZStack {
      Color.white
      pill
    }
    .frame(width: size.width, height: size.height)
  }

  private var face: some View {
    HStack(spacing: 6) {
      tile
      Text(cue.words).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.ink)
        .lineLimit(1).minimumScaleFactor(0.8)
    }
    .padding(.leading, 4)
    .frame(maxHeight: .infinity)
    .contentShape(Rectangle())
  }

  @ViewBuilder private var tile: some View {
    if let icon {
      Image(uiImage: icon).full().aspectRatio(contentMode: .fit).frame(width: Self.side, height: Self.side)
    } else {
      Circle().fill(Color.brand).frame(width: 8, height: 8).widgetAccentable().padding(.leading, 6)
    }
  }

  private var cross: some View {
    Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.muted)
      .frame(width: Self.close).frame(maxHeight: .infinity)
      .contentShape(Rectangle())
  }
}

/// What a widget shows in place of a board.
struct WidgetNotice: View {
  var icon: String?
  let title: String
  let text: String

  init(_ t: WidgetTrouble) {
    icon = t.icon
    title = t.title
    text = t.hint
  }

  init(_ card: WidgetCard) {
    icon = card.symbol
    title = card.title
    text = card.text ?? ""
  }

  private init(title: String, text: String) {
    self.title = title
    self.text = text
  }

  /// Waits for the age check in the app.
  static let locked = WidgetNotice(title: "Tap to play", text: "Opens Zolvery")

  var body: some View {
    VStack(spacing: 6) {
      Group {
        if let icon {
          Image(systemName: icon).font(.system(size: 30)).foregroundStyle(Color.muted)
        } else {
          Logo(size: 56)
        }
      }
      .padding(.bottom, 6)
      Text(title).font(.headline).foregroundStyle(Color.ink)
      if !text.isEmpty { Text(text).font(.subheadline).foregroundStyle(Color.muted) }
    }
    .multilineTextAlignment(.center)
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }
}
