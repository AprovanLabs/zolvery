import CryptoKit
import SwiftUI
import UIKit

extension Color {
  static let ink = Color(red: 0x18 / 255, green: 0x18 / 255, blue: 0x1b / 255)
  static let brand = Color(red: 0x30 / 255, green: 0x59 / 255, blue: 0xd4 / 255)
  static let soft = Color(red: 0xf3 / 255, green: 0xf3 / 255, blue: 0xf5 / 255)
  static let muted = Color(red: 0x5f / 255, green: 0x5f / 255, blue: 0x68 / 255)
  static let line = Color(red: 0xe7 / 255, green: 0xe7 / 255, blue: 0xea / 255)
}

struct Filled: ButtonStyle {
  var wide = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(.white)
      .padding(.horizontal, 18).frame(maxWidth: wide ? .infinity : nil, minHeight: 44)
      .background(Color.ink)
      .clipShape(RoundedRectangle(cornerRadius: 10))
      .scaleEffect(configuration.isPressed ? 0.97 : 1)
      .animation(.easeOut(duration: 0.08), value: configuration.isPressed)
  }
}

struct Quiet: ButtonStyle {
  var wide = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(Color.ink)
      .padding(.horizontal, 16).frame(maxWidth: wide ? .infinity : nil, minHeight: 44)
      .background(Color.soft)
      .clipShape(RoundedRectangle(cornerRadius: 10))
      .scaleEffect(configuration.isPressed ? 0.97 : 1)
      .animation(.easeOut(duration: 0.08), value: configuration.isPressed)
  }
}

struct Pressed: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .contentShape(Rectangle())
      .scaleEffect(configuration.isPressed ? 0.97 : 1)
      .opacity(configuration.isPressed ? 0.8 : 1)
      .animation(.easeOut(duration: 0.08), value: configuration.isPressed)
  }
}

struct Notice: View {
  let icon: String
  let title: String
  let text: String
  let action: String?
  var other: (label: String, run: () -> Void)?
  let run: () -> Void

  init(
    icon: String, title: String, text: String, action: String? = nil,
    other: (label: String, run: () -> Void)? = nil, run: @escaping () -> Void = {}
  ) {
    self.icon = icon
    self.title = title
    self.text = text
    self.action = action
    self.other = other
    self.run = run
  }

  static func offline(_ retry: @escaping () -> Void) -> Notice {
    Notice(
      icon: "wifi.slash", title: "Can't reach Zolvery",
      text: "Check your connection and try again.", action: "Try again", run: retry)
  }

  var body: some View {
    VStack(spacing: 10) {
      Image(systemName: icon).font(.system(size: 30)).foregroundStyle(Color.muted)
        .accessibilityHidden(true)
      Text(title).font(.headline).foregroundStyle(Color.ink).multilineTextAlignment(.center)
      Text(text).font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
      if let action {
        Button(action, action: run).buttonStyle(Filled()).padding(.top, 8)
          .accessibilityIdentifier("notice-action")
      }
      if let other { Button(other.label, action: other.run).buttonStyle(Quiet()) }
    }
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

/// What shows until the age check lets the player through.
struct AgeView: View {
  @ObservedObject var gate: AgeGate
  var toApp: () -> Void = {}

  var body: some View {
    ZStack {
      Color.white.ignoresSafeArea()
      switch gate.state {
      case .checking, .passed:
        ProgressView()
      case .tooYoung:
        Notice(
          icon: "person.crop.circle.badge.xmark", title: "Zolvery is for ages \(Age.least) and up",
          text:
            "Your Apple Account's age range is under \(Age.least). You can review it in Settings, under your name, in Personal Information > Age Range for Apps."
        )
      case .failed:
        Notice(
          icon: "exclamationmark.circle", title: "Couldn't check your age range",
          text: "Check your connection and try again.", action: "Try again", run: retry)
      case .needsApp:
        Notice(
          icon: "arrow.up.forward.app", title: "Open Zolvery to continue",
          text: "Zolvery needs to check your age range in the app first.", action: "Open Zolvery",
          other: ("Try again", retry), run: toApp)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func retry() { Task { await gate.run() } }
}

/// Game icons. Their addresses change with their content, so they keep.
@MainActor
final class Pictures {
  static let shared = Pictures()
  private let api = API()
  private let memory = NSCache<NSString, UIImage>()
  private var loading: [String: Task<UIImage?, Never>] = [:]
  private let dir: URL

  private init() {
    memory.totalCostLimit = 40 << 20
    dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("pictures")
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  }

  func held(_ path: String?) -> UIImage? { path.flatMap { memory.object(forKey: $0 as NSString) } }

  func image(_ path: String?) async -> UIImage? {
    guard let path, Site.validPicture(path) else { return nil }
    if let i = held(path) { return i }
    if let t = loading[path] { return await t.value }
    let name = SHA256.hash(data: Data((api.site.name + path).utf8)).prefix(12)
      .map { String(format: "%02x", $0) }.joined()
    let file = dir.appendingPathComponent(name)
    let api = api
    let t = Task<UIImage?, Never> {
      var data = try? Data(contentsOf: file)
      if data == nil, let d = await api.picture(path) {
        try? d.write(to: file, options: .atomic)
        data = d
      }
      guard let data, let i = UIImage(data: data) else { return nil }
      return await i.byPreparingForDisplay() ?? i
    }
    loading[path] = t
    let i = await t.value
    loading[path] = nil
    if let i {
      memory.setObject(i, forKey: path as NSString, cost: Int(i.size.width * i.size.height * 4))
    }
    return i
  }
}

struct Picture<Empty: View>: View {
  let path: String?
  @ViewBuilder var empty: () -> Empty
  @State private var image: UIImage?

  var body: some View {
    ZStack {
      if let i = image ?? Pictures.shared.held(path) {
        Image(uiImage: i).resizable().scaledToFill()
      } else {
        empty()
      }
    }
    .task(id: path) { image = await Pictures.shared.image(path) }
    .accessibilityHidden(true)
  }
}

struct GameIcon: View {
  let game: Game?
  var size: CGFloat = 56

  var body: some View {
    Picture(path: game?.icon) {
      Color.soft.overlay(
        Text(String(game?.name.prefix(1) ?? "")).font(.system(size: size * 0.4, weight: .bold))
          .foregroundStyle(Color.muted))
    }
    .frame(width: size, height: size)
    .clipShape(RoundedRectangle(cornerRadius: size * 0.22, style: .continuous))
    .overlay(
      RoundedRectangle(cornerRadius: size * 0.22, style: .continuous).stroke(Color.black.opacity(0.08)))
  }
}

/// One row for a game or a table.
struct Row: View {
  let game: Game?
  let title: String
  let line: String
  var strong = false
  var size: CGFloat = 48

  var body: some View {
    HStack(spacing: 12) {
      GameIcon(game: game, size: size)
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.body.weight(.semibold)).foregroundStyle(Color.ink).lineLimit(1)
        if !line.isEmpty {
          Text(line).font(.subheadline.weight(strong ? .semibold : .regular))
            .foregroundStyle(strong ? Color.brand : Color.muted).lineLimit(1)
        }
      }
      Spacer(minLength: 0)
      Image(systemName: "chevron.right").font(.footnote.weight(.semibold))
        .foregroundStyle(Color.muted.opacity(0.6)).accessibilityHidden(true)
    }
    .padding(.vertical, 8)
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }
}

struct TableRow: View {
  let table: TableSummary
  let catalog: Catalog?
  var body: some View {
    Row(
      game: catalog?.game(table.game),
      title: catalog?.name(table.game) ?? table.game.replacingOccurrences(of: "-", with: " ").capitalized,
      line: table.line, strong: table.myTurn)
  }
}
