import SwiftUI
import UIKit
import WidgetKit

/// The button that opens the picker, drawn like the quiet one that starts over.
struct WidgetPickButton<Tap: View>: View {
  let tap: (WidgetTap, AnyView) -> Tap

  var body: some View {
    tap(.pick(.open), AnyView(
      Image(systemName: "square.grid.2x2")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Color.muted)
        .frame(width: 32, height: 36)
        .contentShape(Rectangle())))
      .accessibilityLabel(WidgetPage.title)
      .accessibilityShowsLargeContentViewer { Label(WidgetPage.title, systemImage: "square.grid.2x2") }
  }
}

extension View {
  /// Puts the picker's button where the bar would have it.
  func picking<Tap: View>(_ tap: @escaping (WidgetTap, AnyView) -> Tap) -> some View {
    overlay(alignment: .bottomLeading) {
      WidgetPickButton(tap: tap).padding(.leading, WidgetRoom.margin).padding(.bottom, WidgetRoom.bottom)
    }
  }
}

/// A game's icon over its name, as in the app's grid of games.
struct GameTile<Icon: View>: View {
  let name: String
  var gap: CGFloat = 6
  var font: Font = .caption.weight(.medium)
  /// Keeps both lines of the name in a cell of fixed height.
  var wraps = false
  @ViewBuilder let icon: Icon

  var body: some View {
    VStack(spacing: gap) {
      icon
      Text(name).font(font).foregroundStyle(Color.ink)
        .lineLimit(2).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: wraps)
    }
    .frame(maxWidth: .infinity)
  }
}

/// One page of games to choose from, in place of the board.
struct WidgetPicker<Tap: View>: View {
  let page: WidgetPage
  let tap: (WidgetTap, AnyView) -> Tap
  private let icons: [String: UIImage]

  init(page: WidgetPage, tap: @escaping (WidgetTap, AnyView) -> Tap) {
    self.page = page
    self.tap = tap
    icons = page.icons.compactMapValues { WidgetArt.image($0, most: 192) }
  }

  @Environment(\.widgetRenderingMode) private var mode
  private var tinted: Bool { mode == .accented }

  private static var header: CGFloat { 36 }
  private static var footer: CGFloat { 32 }

  var body: some View {
    GeometryReader { room in
      let paged = page.count > 1
      let high = max(0, room.size.height - Self.header - (paged ? Self.footer : 0)) / CGFloat(page.rows)
      let wide = room.size.width / CGFloat(WidgetPage.columns)
      // Leaves room for the gaps and two lines of the name.
      let side = max(32, min(64, high - 44))
      ZStack {
        // Catches touches between tiles, which would otherwise open the app.
        tap(.pick(.page(page.index)), AnyView(Color.clear.contentShape(Rectangle())))
          .accessibilityHidden(true)
        VStack(spacing: 0) {
          header
          VStack(spacing: 0) {
            ForEach(0..<page.rows, id: \.self) { r in
              HStack(spacing: 0) {
                ForEach(0..<WidgetPage.columns, id: \.self) { c in
                  let i = r * WidgetPage.columns + c
                  Group {
                    if i < page.games.count { tile(page.games[i], side) } else { Color.clear }
                  }
                  .frame(width: wide, height: high, alignment: .top)
                }
              }
            }
          }
          if paged { footer }
        }
      }
    }
    .padding(.horizontal, 12)
    .padding(.top, 10)
    .padding(.bottom, 6)
    .foregroundStyle(Color.ink)
    .environment(\.layoutDirection, .leftToRight)
  }

  private var header: some View {
    HStack {
      Text(page.title).font(.system(size: 17, weight: .semibold)).lineLimit(1)
        .accessibilityAddTraits(.isHeader)
        .allowsHitTesting(false)
      Spacer(minLength: 8)
      control(.close, "xmark", "Close")
    }
    .padding(.leading, 6)
    .frame(height: Self.header)
  }

  private func tile(_ g: WidgetGame, _ side: CGFloat) -> some View {
    let current = g.slug == page.current
    let face = GameTile(name: g.name, gap: 5, font: .system(size: 12, weight: .medium), wraps: true) {
      icon(g, side)
        .overlay(alignment: .topTrailing) {
          if current {
            Image(uiImage: WidgetArt.check).full().frame(width: 22, height: 22).offset(x: 6, y: -5)
          }
        }
    }
    .padding(.horizontal, 4)
    .padding(.top, 6)
    .frame(maxHeight: .infinity, alignment: .top)
    .contentShape(Rectangle())
    return tap(.pick(.choose(g.slug)), AnyView(face))
      .accessibilityLabel(g.name)
      .accessibilityHint(g.subtitle ?? "")
      .accessibilityAddTraits(current ? .isSelected : [])
      .accessibilityIdentifier("widget-pick")
  }

  @ViewBuilder private func icon(_ g: WidgetGame, _ side: CGFloat) -> some View {
    if let image = g.icon.flatMap({ icons[$0] }) {
      Image(uiImage: image).full().aspectRatio(contentMode: .fit).frame(width: side, height: side)
    } else {
      let shape = RoundedRectangle(cornerRadius: side * 0.22, style: .continuous)
      ZStack {
        if tinted { shape.strokeBorder(Color.ink.opacity(0.3), lineWidth: 1.5) } else { shape.fill(Color.soft) }
        Text(String(g.name.prefix(1))).font(.system(size: side * 0.4, weight: .bold))
          .foregroundStyle(Color.muted)
      }
      .frame(width: side, height: side)
    }
  }

  private var footer: some View {
    HStack(spacing: 8) {
      turn(-1, "chevron.left", "Previous page")
      HStack(spacing: 6) {
        if page.count > 12 {
          Text("\(page.index + 1) of \(page.count)").font(.system(size: 13, weight: .medium).monospacedDigit())
            .foregroundStyle(Color.muted)
        } else {
          ForEach(0..<page.count, id: \.self) { i in
            Circle().fill(i == page.index ? Color.ink : Color.ink.opacity(0.2)).frame(width: 6, height: 6)
          }
        }
      }
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Page \(page.index + 1) of \(page.count)")
      turn(1, "chevron.right", "Next page")
    }
    .frame(height: Self.footer)
  }

  @ViewBuilder private func turn(_ by: Int, _ symbol: String, _ label: String) -> some View {
    let to = page.index + by
    if (0..<page.count).contains(to) {
      control(.page(to), symbol, label)
    } else {
      mark(symbol).opacity(0.3).accessibilityHidden(true).allowsHitTesting(false)
    }
  }

  private func control(_ what: WidgetPicking, _ symbol: String, _ label: String) -> some View {
    tap(.pick(what), AnyView(mark(symbol).contentShape(Rectangle()))).accessibilityLabel(label)
  }

  private func mark(_ symbol: String) -> some View {
    Image(systemName: symbol).font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.muted)
      .frame(width: 40, height: 32)
  }
}
