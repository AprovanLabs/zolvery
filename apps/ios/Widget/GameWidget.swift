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
  private static let offered = -3
  private static let picking = -4
  /// Followed by the turn dismissed.
  private static let dismiss = "dismiss:"

  @Parameter(title: "Game") var slug: String
  @Parameter(title: "Turn") var turn: Int
  @Parameter(title: "Cell") var cell: Int
  @Parameter(title: "Action") var action: String?
  /// The value the widget was configured with, for the picker.
  @Parameter(title: "Configured") var configured: String?

  init() {}
  init(_ tap: WidgetTap, slug: String = "", turn: Int = 0, configured: String? = nil, rows: Int = 3) {
    self.slug = slug
    self.turn = turn
    action = nil
    self.configured = nil
    switch tap {
    case .cell(let i): cell = i
    case .again: cell = Self.again
    case .nothing: cell = Self.nothing
    case .action(let id):
      cell = Self.offered
      action = id
    case .pick(let what):
      cell = Self.picking
      self.configured = configured
      switch what {
      case .open:
        action = "open"
        self.turn = rows
      case .close: action = "close"
      case .page(let i):
        action = "page"
        self.turn = i
      case .choose(let id):
        action = "choose"
        self.slug = id
      case .jump(let id):
        action = "jump"
        self.slug = id
      case .dismiss(let id, let turn):
        action = Self.dismiss + turn
        self.slug = id
      }
    }
  }

  private var picked: WidgetPicking? {
    if let action, action.hasPrefix(Self.dismiss) {
      return .dismiss(slug, turn: String(action.dropFirst(Self.dismiss.count)))
    }
    return switch action {
    case "open": .open
    case "close": .close
    case "page": .page(turn)
    case "choose": .choose(slug)
    case "jump": .jump(slug)
    default: nil
    }
  }

  func perform() async throws -> some IntentResult {
    if cell == Self.picking {
      guard let what = picked, await allowed() else { return .result() }
      await WidgetTable.shared.pick(
        what, configured: configured, shown: slug.isEmpty ? nil : slug, rows: turn == 2 ? 2 : 3)
      return .result()
    }
    guard !slug.isEmpty, await allowed() else { return .result() }
    let tap: WidgetTap
    switch cell {
    case Self.nothing: tap = .nothing
    case Self.again: tap = .again
    case Self.offered: tap = action.map { .action($0) } ?? .nothing
    default: tap = .cell(cell)
    }
    await WidgetTable.shared.act(slug, turn: turn, tap)
    return .result()
  }
}

/// A game offered in Edit Widget, which shows its name and keeps its slug as `id`.
/// iOS 26 simulators drop App Entities in builds signed without a team, so there
/// Edit Widget has no effect. Signed builds and iOS 18 simulators keep them.
struct GameChoice: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Game"
  static var defaultQuery = GameOptions()

  let id: String
  var name: String
  var subtitle: String?
  var icon: Data?

  init(_ g: WidgetGame, icon: Data? = nil) {
    id = g.slug
    name = g.name
    subtitle = g.subtitle
    self.icon = icon
  }

  init(kept id: String, in shelf: WidgetShelf) {
    self.id = id
    name = id == WidgetPick.automatic ? "Automatic" : shelf.name(of: id)
  }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(name)", subtitle: subtitle.map { "\($0)" },
      image: icon.map { .init(data: $0, isTemplate: false) })
  }
}

struct GameOptions: EntityQuery {
  /// Answers from what is kept, for every id, so a widget keeps its choice offline and
  /// after its game leaves the list. iOS keeps the name it saw when the game was chosen.
  func entities(for identifiers: [String]) async throws -> [GameChoice] {
    let shelf = WidgetShelf()
    return identifiers.map { GameChoice(kept: $0, in: shelf) }
  }

  /// A new widget follows the default, which can change when a key arrives. A game's own
  /// id here couldn't be told from one the player chose.
  func defaultResult() async -> GameChoice? {
    GameChoice(kept: WidgetPick.automatic, in: WidgetShelf())
  }

  func suggestedEntities() async throws -> ItemCollection<GameChoice> {
    let games = await allowed() ? try await WidgetTable.shared.games() : []
    let icons = await WidgetTable.shared.icons.load(games.compactMap(\.icon))
    return ItemCollection(sections: WidgetPage.sections(games).map { s in
      let items = s.games.map { IntentItem(GameChoice($0, icon: $0.icon.flatMap { icons[$0] })) }
      return s.title.map { ItemSection("\($0)", items: items) } ?? ItemSection(items: items)
    })
  }
}

struct ChooseGame: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Choose a game"
  static var description = IntentDescription("Pick the game this widget plays.")
  // Named apart from the plain string earlier builds kept here.
  @Parameter(title: "Game") var choice: GameChoice?
  var game: String? { WidgetPick.configured(choice?.id) }
}

struct Entry: TimelineEntry {
  enum Shows {
    case board(WidgetState, turn: Int, waiting: Bool, trouble: WidgetTrouble?)
    case trouble(WidgetTrouble)
    case picker(WidgetPage)
    case locked
  }
  var date = Date.now
  var shows: Shows
  /// Seconds until the server wants to be asked again.
  var refresh: TimeInterval?
  /// The value the widget was configured with, and the rows its picker has.
  var configured: String?
  var rows = 3
  /// An entry to point out under a game.
  var news: WidgetCue?

  static var sample: Entry {
    Entry(shows: WidgetState.sample.map { .board($0, turn: 0, waiting: false, trouble: nil) } ?? .locked)
  }
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry { .sample }

  func snapshot(for configuration: ChooseGame, in context: Context) async -> Entry {
    // A preview never shows what an entry holds.
    if context.isPreview { return .sample }
    return await entries(configuration, context.displaySize).last ?? .sample
  }

  func timeline(for configuration: ChooseGame, in context: Context) async -> Timeline<Entry> {
    await listen()
    let all = await entries(configuration, context.displaySize)
    await tidy(keeping: all.last, configured: configuration.game)
    if let wait = all.last?.refresh {
      return Timeline(entries: all, policy: .after(.now.addingTimeInterval(wait)))
    }
    // Otherwise every move follows a tap. Only a board that never came is asked for again.
    if case .trouble = all.last?.shows {
      return Timeline(entries: all, policy: .after(.now.addingTimeInterval(15 * 60)))
    }
    return Timeline(entries: all, policy: .never)
  }

  /// Picks up the push token before the first request that should carry it.
  private func listen() async {
    guard #available(iOS 26.0, *), WidgetShelf().push == nil,
      WidgetKey.current(in: Vault(site: .current)) != nil
    else { return }
    let asked = Task<Data?, Never> { await WidgetCenter.shared.currentPushInfo?.token }
    if let token = await soon(2, asked) { _ = await WidgetTable.shared.hear(token) }
  }

  private func tidy(keeping shown: Entry?, configured: String?) async {
    let shelf = WidgetShelf()
    guard !shelf.entries.isEmpty || !shelf.picks.isEmpty else { return }
    let asked = Task<[WidgetInfo]?, Never> { try? await WidgetCenter.shared.currentConfigurations() }
    guard let placed = await soon(2, asked), !placed.isEmpty, var keep = choices(placed) else { return }
    // The list may lag behind a change just made.
    keep.append(configured)
    if case .board(let s, _, _, _) = shown?.shows { keep.append(s.game.slug) }
    await WidgetTable.shared.prune(placed: keep)
  }

  private func entries(_ configuration: ChooseGame, _ size: CGSize) async -> [Entry] {
    guard await allowed() else { return [Entry(shows: .locked)] }
    let table = WidgetTable.shared
    var all: [Entry]
    if var page = await table.page(configuration.game) {
      page.icons = await table.icons.load(page.games.compactMap(\.icon))
      // An abandoned picker gives way to the board.
      var after = await board(configuration, size).suffix(1)
      after[after.startIndex].date = page.closes
      all = [Entry(shows: .picker(page))] + after
    } else {
      all = await board(configuration, size)
    }
    for i in all.indices {
      all[i].configured = configuration.game
      all[i].rows = WidgetPage.rows(height: size.height)
    }
    return all
  }

  private func board(_ configuration: ChooseGame, _ size: CGSize) async -> [Entry] {
    do {
      let kept = try await WidgetTable.shared.show(
        await WidgetTable.shared.choice(configuration.game), room: WidgetRoom.inside(size))
      let now = Date.now
      let s = kept.state
      // WidgetKit moves on at about the next whole second, so this holds for one to two.
      let wait = s.before == nil ? 0 : min(Double(s.wait ?? 0), 1500) / 1000
      let news = await WidgetTable.shared.news(over: kept)
      var cue: WidgetCue?
      var later: Date?
      if let entry = news.entry {
        var made = WidgetCue(entry: entry)
        if let path = entry.icon {
          made.icon = await WidgetTable.shared.icons.load([path])[path]
        }
        if let at = await WidgetTable.shared.settles(kept) {
          if at <= now { made.settled = true } else { later = at }
        }
        cue = made
      }
      let last = Entry(
        date: now.addingTimeInterval(wait),
        shows: .board(s, turn: kept.turn, waiting: false, trouble: kept.trouble),
        refresh: s.patience ?? (news.watch ? WidgetTable.look : nil), news: cue)
      var all = [last]
      if s.before != nil {
        // The moment before the answer keeps the cue only where the answer shows it.
        let held = later == nil ? cue : nil
        all.insert(
          Entry(date: now, shows: .board(s, turn: kept.turn, waiting: true, trouble: nil), news: held), at: 0)
      }
      if let later {
        var next = last
        next.date = later
        next.news?.settled = true
        all.append(next)
      }
      return all
    } catch {
      return [Entry(shows: .trouble(WidgetTrouble(error)))]
    }
  }
}

/// Each placed widget's choice, or nil when one can't be read.
private func choices(_ placed: [WidgetInfo]) -> [String?]? {
  var all: [String?] = []
  for w in placed {
    guard let c = w.widgetConfigurationIntent(of: ChooseGame.self) else { return nil }
    all.append(c.game)
  }
  return all
}

struct EntryView: View {
  let entry: Entry

  var body: some View {
    content
      .containerBackground(.white, for: .widget)
      .environment(\.colorScheme, .light)
  }

  private func button(_ tap: WidgetTap, _ label: AnyView, slug: String = "", turn: Int = 0) -> some View {
    Button(intent: TapIntent(tap, slug: slug, turn: turn, configured: entry.configured, rows: entry.rows)) {
      label
    }
    .buttonStyle(.plain)
  }

  @ViewBuilder private var content: some View {
    switch entry.shows {
    case .board(let s, let turn, let waiting, let trouble):
      WidgetBoard(state: s, waiting: waiting, trouble: trouble, news: entry.news) { tap, label in
        button(tap, label, slug: s.game.slug, turn: turn)
      }
      .widgetURL(s.game.link)
    case .picker(let page):
      WidgetPicker(page: page) { button($0, $1) }
    case .trouble(.stopped):
      Button(intent: TapIntent(.nothing)) { WidgetNotice(.stopped) }.buttonStyle(.plain)
        .picking { button($0, $1) }
    case .trouble(let t) where t.retries:
      Button(intent: TapIntent(.nothing)) { WidgetNotice(t) }.buttonStyle(.plain)
    case .trouble(let t):
      WidgetNotice(t).widgetURL(Site.appLink("/"))
    case .locked:
      WidgetNotice.locked.widgetURL(Site.appLink("/"))
    }
  }
}

@MainActor
private func configuration() -> some WidgetConfiguration {
  AppIntentConfiguration(kind: WidgetKey.kind, intent: ChooseGame.self, provider: Provider()) {
    EntryView(entry: $0)
  }
  .configurationDisplayName("Zolvery game")
  .description("Play a board game from your Home Screen.")
  .supportedFamilies([.systemLarge])
  .contentMarginsDisabled()
}

struct GameWidget: Widget {
  var body: some WidgetConfiguration { configuration() }
}

/// The same widget, where WidgetKit takes pushes.
@available(iOS 26.0, *)
struct PushedGameWidget: Widget {
  var body: some WidgetConfiguration { configuration().pushHandler(Pushes.self) }
}

@available(iOS 26.0, *)
struct Pushes: WidgetPushHandler {
  func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
    let token = pushInfo.token
    let placed = choices(widgets)
    Task {
      if let placed { await WidgetTable.shared.prune(placed: placed) }
      if await WidgetTable.shared.hear(token) { WidgetKey.reload() }
    }
  }
}

@main
enum Main {
  static func main() {
    if #available(iOS 26.0, *) { PushedGameWidget.main() } else { GameWidget.main() }
  }
}
