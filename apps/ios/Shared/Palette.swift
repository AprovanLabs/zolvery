import SwiftUI
import WidgetKit

extension Color {
  static let ink = Color(red: 0x18 / 255, green: 0x18 / 255, blue: 0x1b / 255)
  static let brand = Color(red: 0x30 / 255, green: 0x59 / 255, blue: 0xd4 / 255)
  static let soft = Color(red: 0xf3 / 255, green: 0xf3 / 255, blue: 0xf5 / 255)
  static let muted = Color(red: 0x5f / 255, green: 0x5f / 255, blue: 0x68 / 255)
  static let gold = Color(red: 1, green: 0xd8 / 255, blue: 0x4d / 255)
  static let line = Color(red: 0xe7 / 255, green: 0xe7 / 255, blue: 0xea / 255)
}

/// Zolvery's logo, drawn by `pnpm icons`.
struct Logo: View {
  var size: CGFloat = 32
  var body: some View {
    Image("Logo").resizable().widgetAccentedRenderingMode(.fullColor).frame(width: size, height: size)
      .clipShape(RoundedRectangle(cornerRadius: size * 0.22, style: .continuous))
      .accessibilityHidden(true)
  }
}
