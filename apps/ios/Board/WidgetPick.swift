import Foundation
import ImageIO

/// What a tap does in the picker inside the widget.
enum WidgetPicking: Equatable {
  case open
  case close
  case page(Int)
  case choose(String)
  /// Goes straight to an entry pointed out under a game.
  case jump(String)
  /// Stops pointing out an entry for the turn given.
  case dismiss(String, turn: String)
}

/// An entry that needs the player, pointed out in the bar under a game.
struct WidgetCue: Equatable {
  var entry: WidgetGame
  var icon: Data?
  /// Whether the game's own words in the bar have stood long enough to give way.
  var settled = false

  /// The least width that holds the icon, the words, and the button that dismisses.
  static let least: CGFloat = 132
  /// The least height for the same.
  static let low: CGFloat = 28

  /// The server's few words, without what follows a dot.
  var words: String {
    guard let s = entry.subtitle?.components(separatedBy: " · ").first, !s.isEmpty, s.count <= 16
    else { return entry.name }
    return s
  }

  var spoken: String { words == entry.name ? words : "\(words), \(entry.name)" }
  var jump: WidgetTap { .pick(.jump(entry.slug)) }
  var dismiss: WidgetTap { .pick(.dismiss(entry.slug, turn: entry.turn ?? "")) }

  /// Whether the game's own words hold the middle of the bar for now.
  static func yields(_ p: WidgetPicture, in s: WidgetState) -> Bool {
    if let stage = p.stage, stage.hideBar == true { return stage.spare?.later == true }
    if case .note = Standing(p, in: s).middle { return true }
    return false
  }

  enum Place: Equatable {
    /// Between the two sides, where the game's name stands.
    case between
    /// Across the whole middle of the bar, over both sides.
    case across
  }

  /// Where this goes in a bar `width` wide, of which `middle` lies between the buttons
  /// and `between` between the sides. Nil keeps the bar as it is.
  func place(in bar: Standing, middle: CGFloat, between: CGFloat) -> Place? {
    switch bar.middle {
    case .trouble: return nil
    case .note where !settled: return nil
    default: break
    }
    if between >= Self.least { return .between }
    return middle >= Self.least ? .across : nil
  }

  /// Where this goes over a stage shown `width` wide.
  func place(on stage: WidgetStage, width: CGFloat, trouble: WidgetTrouble? = nil) -> CGRect? {
    guard trouble == nil, stage.hideBar == true, let spare = stage.spare,
      settled || spare.later != true, let f = stage.frame(spare.r, width: width),
      f.width >= Self.least, f.height >= Self.low
    else { return nil }
    return f
  }
}

/// What was chosen inside a widget. WidgetKit gives a placed widget no identity, so this
/// belongs to every widget configured with the same value.
struct WidgetPick: Codable, Equatable {
  /// The game chosen here, over the configured one.
  var chosen: String?
  /// The game shown when the picker opened.
  var current: String?
  /// The page shown while the picker is open.
  var page: Int?
  var rows: Int?
  /// When the picker was last touched.
  var touched: Date?

  static func key(_ configured: String?) -> String { configured ?? "" }

  /// What Edit Widget holds until the player chooses there. No game or entry has this id.
  static let automatic = "automatic.choice"

  /// The game a stored value stands for. Nil leaves it to the default.
  static func configured(_ id: String?) -> String? { id == automatic ? nil : id }
}

/// One page of the picker.
struct WidgetPage: Equatable {
  static let columns = 3
  /// Seconds an untouched picker stays open.
  static let patience: TimeInterval = 120
  static let title = "Choose a game"

  var title: String
  var games: [WidgetGame]
  var index: Int
  var count: Int
  var rows: Int
  var current: String?
  /// Icons by path.
  var icons: [String: Data] = [:]
  var closes = Date.distantFuture

  /// Three rows fit on most phones. Short widgets, as on an iPhone SE, get two.
  static func rows(height: CGFloat) -> Int { height >= 350 ? 3 : 2 }

  /// Runs of neighbors that share a section, in the server's order.
  static func sections(_ games: [WidgetGame]) -> [(title: String?, games: [WidgetGame])] {
    var out: [(title: String?, games: [WidgetGame])] = []
    for g in games {
      if let last = out.last, last.title == g.section { out[out.count - 1].games.append(g) }
      else { out.append((g.section, [g])) }
    }
    return out
  }

  /// The page the picker opens on: the first with entries, unless the current one is an
  /// entry further on. Without entries, the page of the current game.
  static func opening(_ pages: [WidgetPage], current: String?) -> Int {
    let here = pages.first { $0.games.contains { $0.slug == current } }?.index
    if let current, WidgetGame.isEntry(current), let here { return here }
    let entries = pages.first { $0.games.contains { WidgetGame.isEntry($0.slug) } }?.index
    return entries ?? here ?? 0
  }

  /// Each section starts on a page of its own.
  static func all(_ games: [WidgetGame], rows: Int, current: String? = nil) -> [WidgetPage] {
    let size = columns * rows
    var out: [WidgetPage] = []
    for s in sections(games) {
      for i in stride(from: 0, to: s.games.count, by: size) {
        out.append(WidgetPage(
          title: s.title ?? title, games: Array(s.games[i..<min(i + size, s.games.count)]),
          index: out.count, count: 0, rows: rows, current: current))
      }
    }
    for i in out.indices { out[i].count = out.count }
    return out
  }
}

/// Icons kept on disk. A path's contents never change.
struct WidgetIcons {
  var api: API
  var dir: URL

  static let bytes = 256 * 1024
  static let side = 512

  static func valid(_ path: String) -> Bool {
    guard path.hasPrefix("/preview/"), path.hasSuffix(".png") else { return false }
    let mid = path.unicodeScalars.dropFirst(9).dropLast(4)
    return (1...200).contains(mid.count) && mid.allSatisfy {
      switch $0 {
      case "a"..."z", "A"..."Z", "0"..."9", "_", "/", "-": true
      default: false
      }
    }
  }

  /// Whether this is a PNG small enough to show.
  static func fits(_ data: Data) -> Bool {
    guard data.count <= bytes, data.starts(with: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      let source = CGImageSourceCreateWithData(data as CFData, nil),
      let p = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int
    else { return false }
    return (1...side).contains(w) && (1...side).contains(h)
  }

  private func file(_ path: String) -> URL { dir.appendingPathComponent(WidgetKey.digest(path) + ".png") }
  private func kept(_ path: String) -> Data? { try? Data(contentsOf: file(path)) }

  /// The icons that arrive within `patience` seconds. The rest go on loading for next time.
  func load(_ paths: [String], patience: Double = 2) async -> [String: Data] {
    var out: [String: Data] = [:]
    var missing: [String] = []
    var seen = Set<String>()
    for p in paths where Self.valid(p) && seen.insert(p).inserted {
      if let d = kept(p) { out[p] = d } else { missing.append(p) }
    }
    guard !missing.isEmpty else { return out }
    let going = Task<[String: Data]?, Never> { [missing] in
      await withTaskGroup(of: Void.self) { group in
        for (i, p) in missing.enumerated() {
          if i >= 9 { await group.next() }
          group.addTask {
            guard let d = try? await api.data(p, signed: false), Self.fits(d) else { return }
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try? d.write(to: file(p), options: .atomic)
          }
        }
      }
      return [:]
    }
    _ = await soon(patience, going)
    for p in missing { out[p] = kept(p) }
    return out
  }

  /// Drops icons no listed game uses.
  func keep(only paths: [String]) {
    let used = Set(paths.map { file($0).lastPathComponent })
    for f in (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [] where !used.contains(f) {
      try? FileManager.default.removeItem(at: dir.appendingPathComponent(f))
    }
  }
}

extension WidgetShelf {
  /// The name Edit Widget shows for `id`, from what is kept.
  func name(of id: String, owner: String? = WidgetKey.current(in: Vault(site: .current))?.mark) -> String {
    if self.owner == owner, let g = games.first(where: { $0.slug == id }) { return g.name }
    let entry = WidgetGame.isEntry(id)
    if let k = read(id), !entry || k.mark == owner { return k.state.game.name }
    if entry { return "Your game" }
    let words = id.split(whereSeparator: { $0 == "-" || $0 == "_" }).joined(separator: " ")
    return words.isEmpty ? "Game" : words.prefix(1).uppercased() + words.dropFirst()
  }
}

extension WidgetTable {
  var icons: WidgetIcons { WidgetIcons(api: api.api, dir: shelf.dir.appendingPathComponent("icons")) }

  /// The list last seen, unless it was fetched for someone else.
  private var listed: [WidgetGame] { shelf.owner == key?.mark ? shelf.games : [] }

  /// The game a widget configured with this value shows.
  func choice(_ configured: String?) -> String? {
    shelf.picks[WidgetPick.key(configured)]?.chosen ?? configured
  }

  /// Acts on a tap in the picker. `shown` is the game the widget was showing.
  func pick(_ what: WidgetPicking, configured: String?, shown: String?, rows: Int = 3) async {
    let k = WidgetPick.key(configured)
    var p = shelf.picks[k] ?? WidgetPick()
    switch what {
    case .open:
      let going = Task<[WidgetGame]?, Never> { try? await self.games() }
      let games = await soon(listed.isEmpty ? 8 : 3, going) ?? listed
      guard !games.isEmpty else { return }
      icons.keep(only: games.compactMap(\.icon))
      p = shelf.picks[k] ?? WidgetPick()
      let current = shown ?? p.chosen ?? configured ?? shelf.first
      let pages = WidgetPage.all(games, rows: rows, current: current)
      p.current = current
      p.rows = rows
      p.page = WidgetPage.opening(pages, current: current)
      p.touched = now()
    case .page(let i):
      guard p.page != nil else { return }
      p.page = i
      p.touched = now()
    case .close:
      p.page = nil
    case .choose(let id):
      guard p.page != nil, Site.validID(id) else { return }
      if let configured {
        if id != p.current { p.chosen = id == configured ? nil : id }
      } else if id == shelf.first, WidgetGame.isEntry(id) {
        p.chosen = nil
      } else if id != p.current || !WidgetGame.isEntry(id) {
        // A game chosen here stays, even the one the default showed.
        p.chosen = id
      }
      p.page = nil
    case .jump(let id):
      guard WidgetGame.isEntry(id), listed.contains(where: { $0.slug == id }) else { return }
      p.chosen = id == (configured ?? shelf.first) ? nil : id
      p.page = nil
    case .dismiss(let id, let turn):
      dismiss(id, turn: turn)
      return
    }
    shelf.picks[k] = p.chosen == nil && p.page == nil ? nil : p
  }

  /// The open picker's page, without icons. Nil when it is closed or was left alone.
  func page(_ configured: String?) -> WidgetPage? {
    let k = WidgetPick.key(configured)
    guard var p = shelf.picks[k], let i = p.page else { return nil }
    let closes = (p.touched ?? .distantPast).addingTimeInterval(WidgetPage.patience)
    let pages = WidgetPage.all(listed, rows: p.rows ?? 3, current: p.current)
    guard now() < closes, !pages.isEmpty else {
      p.page = nil
      shelf.picks[k] = p.chosen == nil ? nil : p
      return nil
    }
    var page = pages[max(0, min(pages.count - 1, i))]
    page.closes = closes
    return page
  }
}
