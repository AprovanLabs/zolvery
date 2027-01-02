import ImageIO
import SwiftUI

extension Color {
  /// The brand blue, lifted to read on black.
  static let bright = Color(red: 0x7a / 255, green: 0xa3 / 255, blue: 1)
}

/// Decodes the server's pictures no larger than a watch shows them.
enum WatchArt {
  static func image(_ data: Data, most: Int = 520) -> CGImage? {
    let plain = [kCGImageSourceShouldCache: false] as CFDictionary
    guard let source = CGImageSourceCreateWithData(data as CFData, plain) else { return nil }
    return thumbnail(source, most)
  }

  private static func thumbnail(_ source: CGImageSource, _ most: Int) -> CGImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: most,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /// The last few pictures decoded, so redrawing a screen costs nothing.
  @MainActor private static var recent: [(Data, CGImage)] = []

  @MainActor static func shown(_ data: Data, most: Int = 520) -> CGImage? {
    if let hit = recent.first(where: { $0.0 == data }) { return hit.1 }
    guard let made = image(data, most: most) else { return nil }
    recent = Array(([(data, made)] + recent).prefix(8))
    return made
  }

  @MainActor private static var tones: [(CGImage, WatchTone)] = []

  @MainActor static func tone(_ image: CGImage) -> WatchTone? {
    if let hit = tones.first(where: { $0.0 === image }) { return hit.1 }
    guard let made = WatchTone(image) else { return nil }
    tones = Array(([(image, made)] + tones).prefix(4))
    return made
  }
}

extension Image {
  init(art: CGImage) { self.init(decorative: art, scale: 2) }
}

/// Game icons from the widget's cache, decoded once.
@MainActor
final class WatchIcons {
  private let icons: WidgetIcons
  private var seen: [String: CGImage] = [:]
  private var going: [String: Task<CGImage?, Never>] = [:]

  init(api: API) {
    icons = WidgetIcons(
      api: api,
      dir: FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("icons", isDirectory: true))
  }

  func seen(_ path: String?) -> CGImage? { path.flatMap { seen[$0] } }

  func load(_ path: String) async -> CGImage? {
    if let hit = seen[path] { return hit }
    if let t = going[path] { return await t.value }
    let icons = icons
    let t = Task<CGImage?, Never> {
      await icons.load([path], patience: 10)[path].flatMap { WatchArt.image($0, most: 128) }
    }
    going[path] = t
    let made = await t.value
    going[path] = nil
    if let made {
      // Long lists load their icons again from disk.
      if seen.count >= 60 { seen = [:] }
      seen[path] = made
    }
    return made
  }

  func keep(only games: [WidgetGame]) { icons.keep(only: games.compactMap(\.icon)) }
}

/// A game's icon, or its first letter until that arrives.
struct WatchIcon: View {
  let game: WidgetGame
  let icons: WatchIcons
  var size: CGFloat = 40
  @State private var loaded: CGImage?

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size * 0.22, style: .continuous)
    Group {
      if let art = loaded ?? icons.seen(game.icon) {
        Image(art: art).resizable().interpolation(.high).clipShape(shape)
      } else {
        shape.fill(Color.white.opacity(0.14)).overlay {
          Text(game.name.prefix(1).uppercased())
            .font(.system(size: size * 0.45, weight: .semibold, design: .rounded))
            .foregroundStyle(.secondary)
        }
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
    .task(id: game.icon) {
      guard let path = game.icon else { return loaded = nil }
      loaded = await icons.load(path)
    }
  }
}

/// A short message with at most one thing to do.
struct WatchNotice: View {
  var icon: String?
  let title: String
  var text: String?
  var action: String?
  var act: () -> Void = {}

  var body: some View {
    GeometryReader { room in
      ScrollView {
        VStack(spacing: 6) {
          Group {
            if let icon {
              Image(systemName: icon).font(.system(size: 26, weight: .medium)).foregroundStyle(.secondary)
            } else {
              Logo(size: 40)
            }
          }
          .padding(.bottom, 4)
          .accessibilityHidden(true)
          Text(title).font(.headline)
          if let text, !text.isEmpty {
            Text(text).font(.footnote).foregroundStyle(.secondary)
          }
          if let action {
            Button(action: act) { Text(action).frame(maxWidth: .infinity) }
              .buttonStyle(.borderedProminent)
              .tint(.brand)
              .padding(.top, 6)
              .accessibilityIdentifier("watch-notice-action")
          }
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, minHeight: room.size.height)
      }
    }
  }
}
