import SwiftUI
import XCTest

@testable import Zolvery

final class WidgetPickerTests: XCTestCase {
  private let site = Site(origin: URL(string: "https://picker.test")!)
  private var shelf: WidgetShelf!
  private var table: WidgetTable!
  private var clock = Date()
  private var listed: [[String: Any]] = []
  private var icons: [String: WidgetStub.Reply] = [:]
  private var down = false

  private static func item(_ slug: String, _ more: [String: Any] = [:]) -> [String: Any] {
    ["slug": slug, "name": slug.capitalized, "path": "/play/\(slug)", "icon": "/preview/tile/\(slug).png"]
      .merging(more) { $1 }
  }
  private func game(_ o: [String: Any]) throws -> WidgetGame {
    try JSONDecoder().decode(WidgetGame.self, from: JSONSerialization.data(withJSONObject: o))
  }
  private func games(_ n: Int, _ section: String? = nil, _ prefix: String = "g") -> [WidgetGame] {
    (0..<n).map { WidgetGame(slug: "\(prefix)\($0)", name: "Game \($0)", path: "/", section: section) }
  }
  private static func png(_ side: CGFloat = 96) -> Data {
    let f = UIGraphicsImageRendererFormat()
    f.scale = 1
    return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: f).pngData { c in
      UIColor.orange.setFill()
      c.fill(CGRect(x: 0, y: 0, width: side, height: side))
    }
  }

  override func setUp() {
    shelf = WidgetShelf(dir: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    let c = URLSessionConfiguration.ephemeral
    c.protocolClasses = [WidgetStub.self]
    table = WidgetTable(api: WidgetAPI(api: API(site: site, config: c)), shelf: shelf, now: { [unowned self] in clock })
    listed = (0..<12).map { Self.item("g\($0)") }
    WidgetStub.seen = []
    WidgetStub.answer = { [unowned self] path, _ in
      if down { return .fail(.notConnectedToInternet) }
      if path == "/api/widgets" { return .json(200, ["v": 1, "games": listed]) }
      return icons[path] ?? .json(404, [:])
    }
  }

  override func tearDown() {
    try? FileManager.default.removeItem(at: shelf.dir)
    Vault(site: site).write(Credential.key, nil)
    WidgetStub.answer = { _, _ in .json(500, [:]) }
  }

  func testReadsListingsLeniently() throws {
    let g = try game(Self.item("a", ["subtitle": "Three in a row wins.", "section": "Your games"]))
    XCTAssertEqual([g.icon, g.subtitle, g.section], ["/preview/tile/a.png", "Three in a row wins.", "Your games"])
    shelf.games = [g]
    XCTAssertEqual(shelf.games, [g])
    for bad: Any in [NSNull(), 7, ["x"], ""] {
      let o = try game(Self.item("a", ["icon": bad, "subtitle": bad, "section": bad]))
      XCTAssertEqual(o, WidgetGame(slug: "a", name: "A", path: "/play/a"))
    }
    for bad in ["https://x.test/preview/a.png", "/preview/../a.png", "/preview/a.svg", "/preview/.png", "/api/a.png",
      "/preview/\(String(repeating: "a", count: 201)).png"]
    {
      XCTAssertNil(try game(Self.item("a", ["icon": bad])).icon, bad)
    }
    XCTAssertEqual(try game(Self.item("a", ["subtitle": String(repeating: "x", count: 200)])).subtitle?.count, 80)
  }

  func testPagesBySection() {
    let list = games(2, "Your games", "e") + games(10, "Against the computer") + games(1, "Your games", "z")
    let pages = WidgetPage.all(list, rows: 3)
    XCTAssertEqual(pages.map(\.title), ["Your games", "Against the computer", "Against the computer", "Your games"])
    XCTAssertEqual(pages.map(\.games.count), [2, 9, 1, 1])
    XCTAssertEqual(pages.map(\.index), [0, 1, 2, 3])
    XCTAssertEqual(pages[0].count, 4)
    XCTAssertEqual(WidgetPage.all(games(4), rows: 3).first?.title, "Choose a game")
    XCTAssertEqual(WidgetPage.all(games(100), rows: 2).flatMap(\.games).count, 100, "No cap on the list")
    XCTAssertEqual(WidgetPage.rows(height: 324), 2)
    XCTAssertEqual(WidgetPage.rows(height: 365), 3)
  }

  func testOpensOnEntries() async {
    let list = games(8, "Your games", "_e") + games(10, "Against the computer")
    let pages = WidgetPage.all(list, rows: 2)
    XCTAssertEqual(WidgetPage.opening(pages, current: "g8"), 0)
    XCTAssertEqual(WidgetPage.opening(pages, current: nil), 0)
    XCTAssertEqual(WidgetPage.opening(pages, current: "_e7"), 1, "An entry further on keeps its page")
    XCTAssertEqual(WidgetPage.opening(WidgetPage.all(games(10), rows: 2), current: "g8"), 1)

    listed = [Self.item("_latest", ["section": "Your games"]), Self.item("g0", ["section": "Against the computer"])]
    await table.pick(.open, configured: "g0", shown: "g0")
    let page = await table.page("g0")
    XCTAssertEqual(page?.title, "Your games")
    XCTAssertEqual(page?.current, "g0")
  }

  func testChoosesInsideTheWidget() async {
    await table.pick(.open, configured: "g10", shown: "g10")
    var page = await table.page("g10")
    XCTAssertEqual(page?.index, 1, "Opens where the current game is")
    XCTAssertEqual(page?.current, "g10")
    let other = await table.page("g1")
    XCTAssertNil(other, "Other configurations stay as they are")

    await table.pick(.page(0), configured: "g10", shown: nil)
    page = await table.page("g10")
    XCTAssertEqual(page?.index, 0)
    await table.pick(.choose("g2"), configured: "g10", shown: nil)
    page = await table.page("g10")
    XCTAssertNil(page)
    var now = await table.choice("g10")
    XCTAssertEqual(now, "g2")
    now = await table.choice("g1")
    XCTAssertEqual(now, "g1")

    // A late tap does nothing.
    await table.pick(.choose("g3"), configured: "g10", shown: nil)
    await table.pick(.open, configured: "g10", shown: "g2")
    await table.pick(.choose("g2"), configured: "g10", shown: nil)
    now = await table.choice("g10")
    XCTAssertEqual(now, "g2")

    await table.pick(.open, configured: "g10", shown: "g2")
    await table.pick(.choose("g10"), configured: "g10", shown: nil)
    XCTAssertTrue(shelf.picks.isEmpty)
  }

  func testClosesAndExpires() async {
    await table.pick(.open, configured: nil, shown: "g0", rows: 2)
    var page = await table.page(nil)
    XCTAssertEqual(page?.games.count, 6)
    XCTAssertEqual(page?.closes, clock.addingTimeInterval(120))
    await table.pick(.close, configured: nil, shown: nil)
    page = await table.page(nil)
    XCTAssertNil(page)

    await table.pick(.open, configured: nil, shown: "g0")
    clock += 100
    await table.pick(.page(1), configured: nil, shown: nil)
    clock += 100
    page = await table.page(nil)
    XCTAssertNotNil(page)
    clock += 30
    page = await table.page(nil)
    XCTAssertNil(page)
    XCTAssertTrue(shelf.picks.isEmpty)
  }

  func testWorksOfflineFromTheLastList() async {
    down = true
    await table.pick(.open, configured: nil, shown: nil)
    var page = await table.page(nil)
    XCTAssertNil(page)
    down = false
    _ = try? await table.games()
    down = true
    await table.pick(.open, configured: nil, shown: nil)
    page = await table.page(nil)
    XCTAssertEqual(page?.count, 2)
  }

  func testForgetsChoicesOfReconfiguredWidgets() async throws {
    let s = try XCTUnwrap(WidgetState.sample)
    shelf.write("_latest", .init(state: s, turn: 0))
    await table.pick(.open, configured: "g0", shown: "g0")
    await table.pick(.choose("_latest"), configured: "g0", shown: nil)
    await table.prune(placed: ["g0"])
    XCTAssertEqual(shelf.entries, ["_latest"])
    await table.prune(placed: ["g5"])
    XCTAssertTrue(shelf.picks.isEmpty)
    XCTAssertEqual(shelf.entries, [])
  }

  func testNamesConfiguredGamesOffline() async throws {
    _ = try await table.games()
    XCTAssertEqual(shelf.name(of: "g1", owner: nil), "G1")

    let s = try XCTUnwrap(WidgetState.sample)
    shelf.write("_table_old", .init(state: s, turn: 0, mark: "mine"))
    XCTAssertEqual(shelf.name(of: "_table_old", owner: "mine"), s.game.name)
    XCTAssertEqual(shelf.name(of: "_table_old", owner: nil), "Your game")
    XCTAssertEqual(shelf.name(of: "four-in-a-row", owner: nil), "Four in a row")
  }

  func testLoadsAndKeepsIcons() async {
    Vault(site: site).save(Credential(token: "secret", expires: .now.addingTimeInterval(600)), Credential.key)
    let good = Self.png()
    icons = [
      "/preview/a.png": .data(good), "/preview/big.png": .data(Self.png(600)),
      "/preview/junk.png": .data(Data("nope".utf8)), "/preview/slow.png": .later(1.5, .data(good)),
      "/preview/heavy.png": .data(good + Data(count: 300_000)),
    ]
    let store = await table.icons
    let paths = Array(icons.keys) + ["/preview/none.png", "/api/x.png"]
    let got = await store.load(paths, patience: 0.8)
    XCTAssertEqual(got, ["/preview/a.png": good])
    XCTAssertFalse(WidgetStub.seen.contains { $0.url?.path == "/api/x.png" })
    XCTAssertTrue(WidgetStub.seen.allSatisfy {
      $0.value(forHTTPHeaderField: "Cookie") == nil && $0.value(forHTTPHeaderField: "Authorization") == nil
    })
    down = true
    let again = await store.load(["/preview/a.png"])
    XCTAssertEqual(again, got)
    store.keep(only: [])
    let gone = await store.load(["/preview/a.png"])
    XCTAssertTrue(gone.isEmpty)
  }

  @MainActor
  func testDrawsThePicker() throws {
    let names = ["Chess", "Reversi", "Four in a Row", "Tic Tac Toe", "Four in a Row with Sam", "Mancala", "Backgammon", "Hearts", "Sudoku", "Go"]
    var list = names.enumerated().map { i, n in
      WidgetGame(slug: "g\(i)", name: n, path: "/", icon: i == 4 ? nil : "/preview/a.png")
    }
    var art = ["/preview/a.png": Self.png()]
    // Real tiles may be supplied for screenshots.
    if let dir = ProcessInfo.processInfo.environment["ZOLVERY_TILES"],
      let d = try? Data(contentsOf: URL(fileURLWithPath: "\(dir)/list.json"))
    {
      list = try JSONDecoder().decode([WidgetGame].self, from: d)
      for g in list { art[g.icon!] = try Data(contentsOf: URL(fileURLWithPath: "\(dir)/\(g.slug).png")) }
    }
    for (size, w, h) in [("small", 321.0, 324.0), ("mid", 349.0, 365.0), ("large", 364.0, 382.0)] {
      let rows = WidgetPage.rows(height: h)
      let pages = [
        ("many", WidgetPage.all(list, rows: rows, current: list[1].slug)[0]),
        ("few", WidgetPage.all(Array(list.prefix(4)), rows: rows, current: list[0].slug)[0]),
        ("lots", WidgetPage.all(games(200), rows: rows)[3]),
      ]
      for (name, var p) in pages {
        p.icons = art
        let view = WidgetPicker(page: p) { _, v in v }
        let r = ImageRenderer(content: view.frame(width: w, height: h).background(.white))
        r.scale = 2
        let image = try XCTUnwrap(r.uiImage)
        if let dir = ProcessInfo.processInfo.environment["ZOLVERY_SHOTS"] {
          try image.pngData()?.write(to: URL(fileURLWithPath: "\(dir)/pick-\(size)-\(name).png"))
        }
      }
    }
  }
}
