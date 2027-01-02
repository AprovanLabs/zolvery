import SwiftUI
import UIKit

/// How native screens lay out in the width they have. iPhones and narrow iPad
/// windows keep the phone layout. Wider iPad windows add columns and margins.
struct Room: Equatable {
  /// The site leaves its phone layout above this width.
  static let phone: CGFloat = 600
  /// The widest the catalog grows.
  static let most: CGFloat = 1240
  /// The widest a list or a notice grows.
  static let column: CGFloat = 640

  @MainActor static let pad = UIDevice.current.userInterfaceIdiom == .pad

  /// Width of the view. Zero on iPhone.
  var width: CGFloat = 0

  var wide: Bool { width > Self.phone }
  /// Space at each side that centers content no wider than `limit`.
  func sides(_ limit: CGFloat = Self.most) -> CGFloat {
    wide ? max(0, ((width - limit) / 2).rounded(.down)) : 0
  }
  /// The margin at each edge of the catalog.
  var edge: CGFloat { wide ? 28 + sides() : 16 }
  /// Width left for content inside the margins.
  var inner: CGFloat { width - 2 * edge }

  /// Columns of game icons.
  var tiles: Int { wide ? max(5, Int(inner / 132)) : 4 }
  var icon: CGFloat { wide ? 96 : 72 }
  /// Columns of game rows with descriptions.
  var rows: Int { wide ? max(2, Int(inner / 380)) : 1 }
  /// Featured cards in view at once.
  var features: Int { wide ? max(2, Int(inner / 360)) : 1 }

  /// Width of one featured card in a carousel `w` points wide inside its margins.
  func feature(_ w: CGFloat, gap: CGFloat) -> CGFloat {
    guard wide else { return w - 40 }
    let n = CGFloat(features)
    return (w - 40 - gap * (n - 1)) / n
  }

  func grid(_ count: Int, spacing: CGFloat) -> [GridItem] {
    Array(repeating: GridItem(.flexible(), spacing: spacing, alignment: .top), count: count)
  }
}

extension EnvironmentValues {
  @Entry var room = Room()
}

@MainActor
extension View {
  /// Measures this view on iPad and tells what is inside how much room it has.
  @ViewBuilder func measured() -> some View {
    if Room.pad { modifier(Measured()) } else { self }
  }

  /// Keeps a list to a centered column in a wide window.
  @ViewBuilder func centered(_ room: Room, on ground: Color = .white) -> some View {
    if Room.pad {
      frame(maxWidth: room.wide ? Room.column : .infinity)
        .frame(maxWidth: .infinity)
        .background(ground)
    } else {
      self
    }
  }

  /// Names a screen whose list starts with a `Heading` in a wide window.
  @ViewBuilder func titled(_ title: String, _ room: Room) -> some View {
    if Room.pad {
      navigationTitle(title).toolbar(room.wide ? .hidden : .automatic, for: .navigationBar)
    } else {
      navigationTitle(title)
    }
  }

  /// Moves clear of the controls iPadOS puts in the corner of a window.
  @ViewBuilder func clearOfCorner() -> some View {
    if #available(iOS 26.0, *), Room.pad {
      containerCornerOffset(.leading)
    } else {
      self
    }
  }

  /// Answers a pointer on iPad.
  @ViewBuilder func pointable() -> some View {
    if Room.pad { hoverEffect(.highlight) } else { self }
  }
}

private struct Measured: ViewModifier {
  @State private var width: CGFloat = 0
  func body(content: Content) -> some View {
    content
      .environment(\.room, Room(width: width))
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
  }
}

/// Stands in for the navigation bar's title at the top of a centered list.
struct Heading: View {
  let title: String
  let room: Room
  var body: some View {
    if room.wide {
      Text(title).font(.largeTitle.weight(.bold)).foregroundStyle(Color.ink)
        .accessibilityAddTraits(.isHeader)
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
    }
  }
}
