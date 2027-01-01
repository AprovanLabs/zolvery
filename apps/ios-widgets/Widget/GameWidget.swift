import AppIntents
import SwiftUI
import WidgetKit

// Intents live only in the extension, so they run here and share its storage.

struct TapIntent: AppIntent {
  static var title: LocalizedStringResource = "Play"
  static var isDiscoverable = false

  @Parameter(title: "Game") var slug: String
  @Parameter(title: "Turn") var turn: Int
  /// -1 does nothing and -2 starts over.
  @Parameter(title: "Cell") var cell: Int

  init() {}
  init(slug: String, turn: Int, cell: Int) {
    self.slug = slug
    self.turn = turn
    self.cell = cell
  }

  func perform() async throws -> some IntentResult {
    if cell != -1 { await Table.shared.act(slug, turn: turn, cell: cell < 0 ? nil : cell) }
    return .result()
  }
}

/// Offers the games by slug. The choice is a plain string because the simulator drops
/// App Entities in builds signed without a team.
struct GameOptions: DynamicOptionsProvider {
  func results() async throws -> ItemCollection<String> {
    let games = try await BoardAPI().games()
    return ItemCollection {
      ItemSection(items: games.map { IntentItem($0.slug, title: "\($0.name)") })
    }
  }
}

struct ChooseGame: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Choose a game"
  @Parameter(title: "Game", optionsProvider: GameOptions()) var game: String?
}

struct Entry: TimelineEntry {
  let date: Date
  var slug = ""
  var turn = 0
  var picture: Picture?
  var trouble: String?
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry(date: .now) }

  func snapshot(for configuration: ChooseGame, in context: Context) async -> Entry {
    await entries(configuration).last ?? Entry(date: .now)
  }

  func timeline(for configuration: ChooseGame, in context: Context) async -> Timeline<Entry> {
    // Every change follows a tap, so nothing is scheduled.
    Timeline(entries: await entries(configuration), policy: .never)
  }

  private func entries(_ configuration: ChooseGame) async -> [Entry] {
    do {
      let kept = try await Table.shared.show(configuration.game)
      let now = Date.now
      let slug = kept.state.game.slug
      // WidgetKit moves on at about the next whole second, so this holds for one to two.
      let wait = kept.state.before == nil ? 0 : min(Double(kept.state.wait ?? 0), 1500) / 1000
      let last = Entry(
        date: now.addingTimeInterval(wait), slug: slug, turn: kept.turn,
        picture: kept.state.picture)
      guard let before = kept.state.before else { return [last] }
      return [Entry(date: now, slug: slug, turn: -1, picture: before), last]
    } catch {
      return [Entry(date: .now, trouble: explain(error))]
    }
  }
}

struct EntryView: View {
  let entry: Entry

  var body: some View {
    Group {
      if let picture = entry.picture {
        BoardView(picture: picture) { target, label in
          Button(intent: intent(target)) { label }.buttonStyle(.plain)
        }
      } else if let trouble = entry.trouble {
        Button(intent: TapIntent(slug: "", turn: 0, cell: -1)) {
          VStack(spacing: 6) {
            Text(trouble).font(.headline).foregroundStyle(Look.ink)
            Text("Tap to try again").font(.subheadline).foregroundStyle(Look.muted)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
      } else {
        Text("Zolvery").font(.headline).foregroundStyle(Look.muted)
      }
    }
    .padding(12)
    .containerBackground(.white, for: .widget)
    .widgetURL(URL(string: "zolvery-widgets://game/\(entry.slug)"))
  }

  private func intent(_ target: Target) -> TapIntent {
    switch target {
    case .cell(let i): TapIntent(slug: entry.slug, turn: entry.turn, cell: i)
    case .again: TapIntent(slug: entry.slug, turn: entry.turn, cell: -2)
    }
  }
}

@main
struct GameWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "game", intent: ChooseGame.self, provider: Provider()) {
      EntryView(entry: $0)
    }
    .configurationDisplayName("Zolvery game")
    .description("Play a board game against the computer.")
    .supportedFamilies([.systemLarge])
    .contentMarginsDisabled()
  }
}
