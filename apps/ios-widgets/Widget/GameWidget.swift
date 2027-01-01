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

struct GameChoice: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Game"
  static var defaultQuery = GameQuery()
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct GameQuery: EntityQuery {
  func suggestedEntities() async throws -> [GameChoice] {
    try await BoardAPI().games().map { GameChoice(id: $0.slug, name: $0.name) }
  }

  func entities(for identifiers: [String]) async throws -> [GameChoice] {
    let all = (try? await suggestedEntities()) ?? []
    return identifiers.map { id in
      all.first { $0.id == id }
        ?? GameChoice(id: id, name: Shelf().read(id)?.state.game.name ?? id)
    }
  }
}

struct ChooseGame: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Choose a game"
  @Parameter(title: "Game") var game: GameChoice?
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
      let kept = try await Table.shared.show(configuration.game?.id)
      let now = Date.now
      let slug = kept.state.game.slug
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
