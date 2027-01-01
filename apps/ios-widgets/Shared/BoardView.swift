import SwiftUI
import WidgetKit
import UIKit

enum Look {
  static let ink = Color(red: 0x16 / 255, green: 0x16 / 255, blue: 0x16 / 255)
  static let muted = Color(red: 0x5f / 255, green: 0x5f / 255, blue: 0x68 / 255)
  static let won = Color(red: 0x5f / 255, green: 0xcf / 255, blue: 0x95 / 255)
}

/// What a tap on the board means.
enum Target {
  case cell(Int)
  case again
}

/// The playing area alone: the server's picture, a grid of tap targets over it, and one line
/// of status. `tap` wraps each target in whatever button its host supports.
struct BoardView<Tap: View>: View {
  let picture: Picture
  let tap: (Target, AnyView) -> Tap
  /// Tinted and clear Home Screens paint every shape in one color, so filled
  /// capsules would hide their text.
  @Environment(\.widgetRenderingMode) private var mode
  private var plain: Bool { mode == .accented }

  var body: some View {
    VStack(spacing: 6) {
      board.frame(maxWidth: .infinity, maxHeight: .infinity)
      foot.frame(height: 32)
    }
    .foregroundStyle(Look.ink)
  }

  private var board: some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
    return Group {
      if let image = UIImage(data: picture.image) {
        Image(uiImage: image).resizable().widgetAccentedRenderingMode(.fullColor)
      } else {
        Color.gray.opacity(0.15)
      }
    }
    .aspectRatio(CGFloat(picture.cols) / CGFloat(max(picture.rows, 1)), contentMode: .fit)
    .overlay { cells }
    .clipShape(shape)
    .overlay { shape.strokeBorder(Look.ink, lineWidth: 2).allowsHitTesting(false) }
  }

  private var cells: some View {
    VStack(spacing: 0) {
      ForEach(0..<picture.rows, id: \.self) { r in
        HStack(spacing: 0) {
          ForEach(0..<picture.cols, id: \.self) { c in
            cell(r * picture.cols + c)
          }
        }
      }
    }
  }

  @ViewBuilder private func cell(_ i: Int) -> some View {
    let area = Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
    if picture.takes(i) {
      tap(.cell(i), AnyView(area)).accessibilityLabel(picture.label(i))
    } else {
      // Still takes the touch, which would otherwise open the app.
      tap(.cell(-1), AnyView(area)).accessibilityHidden(true)
    }
  }

  private var foot: some View {
    HStack(spacing: 8) {
      Text(picture.status)
        .font(.system(size: 14, weight: .semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .padding(.horizontal, picture.won ? 10 : 4)
        .padding(.vertical, 3)
        .background(picture.won && !plain ? Look.won : .clear, in: Capsule())
        .overlay { if picture.won && plain { Capsule().strokeBorder(Look.ink, lineWidth: 1.5) } }
      Spacer(minLength: 0)
      if picture.over {
        tap(
          .again,
          AnyView(
            Text("Play again")
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(plain ? Look.ink : .white)
              .padding(.horizontal, 14)
              .frame(height: 30)
              .background(plain ? .clear : Look.ink, in: Capsule())
              .overlay { if plain { Capsule().strokeBorder(Look.ink, lineWidth: 1.5) } }
              .contentShape(Capsule())))
      } else {
        tap(
          .again,
          AnyView(
            Image(systemName: "arrow.counterclockwise")
              .font(.system(size: 15, weight: .semibold))
              .foregroundStyle(Look.muted)
              .frame(width: 32, height: 32))
        )
        .accessibilityLabel("New game")
      }
    }
  }
}
