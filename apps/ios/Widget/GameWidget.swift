import AppIntents
import SwiftUI
import WidgetKit

// Intents live only in the extension, so they run here and share its storage.

extension WidgetTable {
  static let shared = WidgetTable()
}

/// Whether the age check lets the widget show a game.
@MainActor
private func allowed() async -> Bool {
  let vault = Vault(site: .current)
  var source = AgeGate.standard()
  #if DEBUG
    if let given = vault.read(Age.given) { source = GivenAge(String(decoding: given, as: UTF8.self)) }
  #endif
  let gate = AgeGate(.widget, vault: vault, source: source)
  await gate.run()
  return gate.open
}

struct TapIntent: AppIntent {
  static var title: LocalizedStringResource = "Play"
  static var isDiscoverable = false

  private static let nothing = -1
  private static let again = -2

  @Parameter(title: "Game") var slug: String
  @Parameter(title: "Turn") var turn: Int
  @Parameter(title: "Cell") var cell: Int

  init() {}
  init(_ tap: WidgetTap, slug: String = "", turn: Int = 0) {
    self.slug = slug
    self.turn = turn
    switch tap {
    case .cell(let i): cell = i
    case .again: cell = Self.again
    case .nothing: cell = Self.nothing
    }
  }

  func perform() async throws -> some IntentResult {
    if cell != Self.nothing, await allowed() {
      await WidgetTable.shared.act(slug, turn: turn, cell: cell == Self.again ? nil : cell)
    }
    return .result()
  }
}

/// Offers the games by slug. The choice is a plain string because the simulator drops
/// App Entities in builds signed without a team.
struct GameOptions: DynamicOptionsProvider {
  /// The game a new widget shows.
  func defaultResult() async -> String? { WidgetShelf().games.first?.slug }

  func results() async throws -> ItemCollection<String> {
    let games = await allowed() ? try await WidgetTable.shared.games() : []
    return ItemCollection {
      ItemSection(items: games.map { IntentItem($0.slug, title: "\($0.name)") })
    }
  }
}

struct ChooseGame: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Choose a game"
  static var description = IntentDescription("Pick the game this widget plays.")
  @Parameter(title: "Game", optionsProvider: GameOptions()) var game: String?
}

struct Entry: TimelineEntry {
  enum Shows {
    case board(WidgetState, turn: Int, waiting: Bool, trouble: WidgetTrouble?)
    case trouble(WidgetTrouble)
    case locked
  }
  var date = Date.now
  var shows: Shows

  static var sample: Entry {
    Entry(shows: WidgetState.sample.map { .board($0, turn: 0, waiting: false, trouble: nil) } ?? .locked)
  }
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry { .sample }

  func snapshot(for configuration: ChooseGame, in context: Context) async -> Entry {
    if context.isPreview { return .sample }
    return await entries(configuration).last ?? .sample
  }

  func timeline(for configuration: ChooseGame, in context: Context) async -> Timeline<Entry> {
    let all = await entries(configuration)
    // Every move follows a tap. Only a board that never came is asked for again.
    if case .trouble = all.last?.shows {
      return Timeline(entries: all, policy: .after(.now.addingTimeInterval(15 * 60)))
    }
    return Timeline(entries: all, policy: .never)
  }

  private func entries(_ configuration: ChooseGame) async -> [Entry] {
    guard await allowed() else { return [Entry(shows: .locked)] }
    do {
      let kept = try await WidgetTable.shared.show(configuration.game)
      let now = Date.now
      let s = kept.state
      // WidgetKit moves on at about the next whole second, so this holds for one to two.
      let wait = s.before == nil ? 0 : min(Double(s.wait ?? 0), 1500) / 1000
      let last = Entry(
        date: now.addingTimeInterval(wait),
        shows: .board(s, turn: kept.turn, waiting: false, trouble: kept.trouble))
      guard s.before != nil else { return [last] }
      return [Entry(date: now, shows: .board(s, turn: kept.turn, waiting: true, trouble: nil)), last]
    } catch {
      return [Entry(shows: .trouble(WidgetTrouble(error)))]
    }
  }
}

struct EntryView: View {
  let entry: Entry

  var body: some View {
    content
      .containerBackground(.white, for: .widget)
      .environment(\.colorScheme, .light)
  }

  @ViewBuilder private var content: some View {
    switch entry.shows {
    case .board(let s, let turn, let waiting, let trouble):
      WidgetBoard(state: s, waiting: waiting, trouble: trouble) { tap, label in
        Button(intent: TapIntent(tap, slug: s.game.slug, turn: turn)) { label }.buttonStyle(.plain)
      }
      .widgetURL(s.game.link)
    case .trouble(let t) where t.retries:
      Button(intent: TapIntent(.nothing)) { WidgetNotice(t) }.buttonStyle(.plain)
    case .trouble(let t):
      WidgetNotice(t).widgetURL(Site.appLink("/"))
    case .locked:
      WidgetNotice.locked.widgetURL(Site.appLink("/"))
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
