import SwiftUI
import UIKit

extension Color {
  static let ink = Color(red: 0x18 / 255, green: 0x18 / 255, blue: 0x1b / 255)
  static let brand = Color(red: 0x30 / 255, green: 0x59 / 255, blue: 0xd4 / 255)
  static let soft = Color(red: 0xf3 / 255, green: 0xf3 / 255, blue: 0xf5 / 255)
  static let muted = Color(red: 0x6b / 255, green: 0x6b / 255, blue: 0x76 / 255)
}

struct Filled: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(.white)
      .padding(.horizontal, 16).frame(minHeight: 40)
      .background(Color.brand.opacity(configuration.isPressed ? 0.8 : 1))
      .clipShape(RoundedRectangle(cornerRadius: 10))
  }
}

struct Quiet: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(Color.ink)
      .padding(.horizontal, 14).frame(minHeight: 40)
      .background(Color.soft.opacity(configuration.isPressed ? 0.6 : 1))
      .clipShape(RoundedRectangle(cornerRadius: 10))
  }
}

struct Notice: View {
  let icon: String
  let title: String
  let text: String
  let action: String
  let run: () -> Void

  init(icon: String, title: String, text: String, action: String, run: @escaping () -> Void) {
    self.icon = icon
    self.title = title
    self.text = text
    self.action = action
    self.run = run
  }

  var body: some View {
    VStack(spacing: 10) {
      Image(systemName: icon).font(.system(size: 28)).foregroundStyle(Color.muted)
      Text(title).font(.headline).foregroundStyle(Color.ink).multilineTextAlignment(.center)
      Text(text).font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
      Button(action, action: run).buttonStyle(Filled()).padding(.top, 6)
    }
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

struct GameIcon: View {
  let game: String
  var size: CGFloat = 56

  static func image(_ game: String) -> UIImage? {
    Bundle.main.path(forResource: game, ofType: "png").flatMap { UIImage(contentsOfFile: $0) }
  }

  var body: some View {
    Group {
      if let i = GameIcon.image(game) {
        Image(uiImage: i).resizable()
      } else {
        Color.soft.overlay(Image(systemName: "gamecontroller").foregroundStyle(Color.muted))
      }
    }
    .frame(width: size, height: size)
    .clipShape(RoundedRectangle(cornerRadius: size * 0.22))
    .overlay(RoundedRectangle(cornerRadius: size * 0.22).stroke(Color.black.opacity(0.08)))
    .accessibilityHidden(true)
  }
}

struct TableRow: View {
  let table: TableSummary
  var body: some View {
    HStack(spacing: 12) {
      GameIcon(game: table.game, size: 40)
      VStack(alignment: .leading, spacing: 2) {
        Text(ChatGame.find(table.game)?.name ?? table.game.replacingOccurrences(of: "-", with: " ").capitalized)
          .font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink)
        Text(table.line).font(.footnote.weight(table.myTurn ? .semibold : .regular))
          .foregroundStyle(table.myTurn ? Color.brand : Color.muted).lineLimit(1)
      }
      Spacer(minLength: 0)
      Image(systemName: "chevron.right").font(.footnote.weight(.semibold))
        .foregroundStyle(Color.muted)
    }
    .padding(10)
    .background(Color.soft)
    .clipShape(RoundedRectangle(cornerRadius: 12))
    .contentShape(Rectangle())
  }
}
