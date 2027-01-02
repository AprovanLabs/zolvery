import SwiftUI
import WebKit
import XCTest

@testable import Zolvery

/// Level 2 of the widget contract, over the examples in docs/widget-fixtures.json.
final class WidgetHooksTests: XCTestCase {
  private typealias JSON = [String: Any]
  private let site = Site(origin: URL(string: "https://hooks.test")!)
  private var vault: Vault { Vault(site: site) }
  private var shelf: WidgetShelf!
  private var table: WidgetTable!
  private var api: API!
  private var clock = Date()
  private var asked: [(path: String, body: JSON, key: String?)] = []
  private var serve: (String, JSON, String?) -> WidgetStub.Reply = { _, _, _ in .json(500, [:]) }
  /// Answers the list in place of the fixture.
  private var list: ((String?) -> WidgetStub.Reply)?

  private static let fixtures: JSON = {
    let url = Bundle(for: WidgetHooksTests.self).url(forResource: "widget-fixtures", withExtension: "json")!
    return try! JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! JSON
  }()
  private var states: [String: JSON] { Self.fixtures["states"] as! [String: JSON] }
  private var keyFixture: JSON { Self.fixtures["key"] as! JSON }
  private var answer: JSON { keyFixture["answer"] as! JSON }
  private var secret: String { answer["key"] as! String }
  private let other = String(repeating: "b", count: 43)

  private func fixture(_ name: String, _ more: JSON = [:]) -> JSON {
    states[name]!.merging(more) { $1 }
  }
  private func decode(_ o: JSON) throws -> WidgetState {
    try JSONDecoder().decode(WidgetState.self, from: JSONSerialization.data(withJSONObject: o))
  }
  private func state(_ name: String, _ more: JSON = [:]) throws -> WidgetState { try decode(fixture(name, more)) }
  private func bar(_ name: String, _ more: JSON = [:], waiting: Bool = false) throws -> Standing {
    let s = try state(name, more)
    return Standing(s.picture, in: s, waiting: waiting)
  }
  private func request(_ name: String) -> NSDictionary {
    (Self.fixtures["requests"] as! [String: JSON])[name]! as NSDictionary
  }
  private var last: NSDictionary { (asked.last?.body ?? [:]) as NSDictionary }

  private func hold(_ key: String, session: String = "s1", expires: Double = 4_102_444_800_000) {
    WidgetKey.keep(WidgetKey(key: key, expires: expires, session: WidgetKey.digest(session)), in: vault)
  }
  private func signIn(_ token: String?) {
    vault.save(token.map { Credential(token: $0, expires: .now.addingTimeInterval(3600)) }, Credential.key)
  }
  private func catalog(_ offer: Any?) throws -> Catalog {
    var o: JSON = ["v": 1, "terms": 1, "games": [Any]()]
    if let offer { o["widget"] = offer }
    return try JSONDecoder().decode(Catalog.self, from: JSONSerialization.data(withJSONObject: o))
  }
  private func offering() throws -> Catalog { try catalog((Self.fixtures["offer"] as! JSON)["widget"]) }
  private func wait(_ seconds: Double = 11) { clock += seconds }

  override func setUp() {
    shelf = WidgetShelf(dir: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    let c = URLSessionConfiguration.ephemeral
    c.protocolClasses = [WidgetStub.self]
    api = API(site: site, config: c)
    table = WidgetTable(api: WidgetAPI(api: api), shelf: shelf, now: { [unowned self] in clock })
    WidgetStub.seen = []
    WidgetStub.answer = { [unowned self] path, body in
      let key = WidgetStub.seen.last?.value(forHTTPHeaderField: "Authorization")
        .map { String($0.dropFirst("Bearer ".count)) }
      var body = body
      if path.hasPrefix("/api/widgets/") { XCTAssertEqual(body.removeValue(forKey: "picker") as? Bool, true) }
      asked.append((path, body, key))
      if path == "/api/widgets" { return list?(key) ?? .json(200, Self.fixtures["catalog"]!) }
      return serve(String(path.split(separator: "/").last!), body, key)
    }
    always("turn")
  }

  override func tearDown() {
    try? FileManager.default.removeItem(at: shelf.dir)
    for k in [Credential.key, WidgetKey.name, WidgetKeys.tried] { vault.write(k, nil) }
    WidgetStub.answer = { _, _ in .json(500, [:]) }
  }

  private func always(_ name: String) {
    let o = fixture(name)
    serve = { _, _, _ in .json(200, o) }
  }

  // MARK: Answers

  func testReadsAndKeepsEveryExample() throws {
    XCTAssertGreaterThanOrEqual(states.count, 10)
    for (name, o) in states {
      let s = try decode(o)
      shelf.write(s.game.slug, .init(state: s, turn: 1, got: clock, mark: "m"))
      XCTAssertEqual(shelf.read(s.game.slug)?.state, s, name)
      let saved = try JSONSerialization.jsonObject(with: JSONEncoder().encode(s)) as! JSON
      for field in o.keys where !["later", "game"].contains(field) {
        XCTAssertNotNil(saved[field], "\(name) lost \(field)")
      }
      XCTAssertEqual(Site.path(fromAppLink: s.game.link), s.game.path, name)
    }
    XCTAssertEqual(try state("plain").slot, .again)
    XCTAssertEqual(try state("opens").slot, .empty)
    XCTAssertEqual(try state("opens").picture.opens, true)
    XCTAssertEqual(try state("turn").slot, .action(.init(id: "next", icon: "next", label: "Next game")))
    XCTAssertEqual(try state("empty").card?.text, "Tap to invite a friend")
  }

  func testToleratesWhatItDoesNotKnow() throws {
    XCTAssertEqual(try bar("unknown").button?.symbol, "chevron.right")
    XCTAssertEqual(try state("unknownCard").card?.symbol, "info.circle")
    XCTAssertEqual(try bar("lost").button?.symbol, "arrow.counterclockwise")
    XCTAssertEqual(WidgetAction(id: "a", icon: "refresh", label: "").symbol, "arrow.clockwise")
    let icons = ["play", "signin", "wait", "info"].map { WidgetCard(icon: $0, title: "").symbol }
    XCTAssertEqual(Set(icons).count, 4)
    for i in icons { XCTAssertNotNil(UIImage(systemName: i), i) }
    XCTAssertEqual(try state("turn", ["action": ["id": "Not OK", "icon": "next", "label": "x"]]).slot, .empty)
    XCTAssertEqual(try state("turn", ["action": 7]).slot, .empty)
    XCTAssertNil(try state("turn", ["refresh": "soon", "card": 3]).refresh)
    XCTAssertTrue(WidgetGame.isEntry("_table_k3v9x2m7qa"))
    XCTAssertFalse(WidgetGame.isEntry("chess"))
    XCTAssertFalse(WidgetGame.isEntry("_a/b"))
  }

  func testHoldsRefreshWithinBounds() throws {
    XCTAssertEqual(try state("unknown").patience, 900)
    XCTAssertEqual(try state("turn").patience, 3600)
    XCTAssertEqual(try state("turn", ["refresh": 1e9]).patience, 86400)
    XCTAssertNil(try state("plain").patience)
  }

  func testWordsTheBar() throws {
    XCTAssertEqual(try bar("plain").middle, .name("Tic Tac Toe"))
    XCTAssertEqual(try bar("turn").middle, .name("vs Sam"))
    let waiting = try bar("waiting")
    XCTAssertEqual(waiting.middle, .name("vs Sam"))
    XCTAssertEqual(waiting.theirs?.look, .active)
    XCTAssertEqual(waiting.button?.tap, .action("next"))
    XCTAssertEqual(waiting.button?.label, "Next game")
    let moving = try bar("waiting", waiting: true)
    XCTAssertEqual(moving.middle, .thinking)
    XCTAssertEqual(moving.button?.tap, WidgetTap.nothing)
    XCTAssertEqual(try bar("waiting", ["up": NSNull(), "title": NSNull()]).middle, .name("Tic Tac Toe"))
    XCTAssertEqual(try bar("waiting", ["note": "Check!"]).middle, .note("Check!"))
    XCTAssertEqual(try bar("opens").middle, .note("Ranked game"))
    XCTAssertNil(try bar("opens").button)
    XCTAssertEqual(try bar("stale").mine.score, "2")

    let lost = try bar("lost")
    XCTAssertEqual(lost.middle, .note("Sam won"))
    XCTAssertEqual(lost.theirs?.look, .winner)
    XCTAssertTrue(lost.restart)
    XCTAssertEqual(try bar("lost", ["winner": NSNull(), "note": "Other"]).middle, .note("Sam won"))
    let quiet = try bar("lost", ["action": ["id": "next", "icon": "next", "label": "Next"]])
    XCTAssertFalse(quiet.restart, "Only `strong` fills the button")
    let s = try state("turn")
    XCTAssertEqual(Standing(s.picture, in: s, trouble: .busy).middle, .trouble(.busy))
  }

  // MARK: Using a key

  func testSendsTheKeyOnlyWhereItBelongs() async throws {
    signIn("s1")
    hold(secret)
    _ = try await table.games()
    _ = try await table.show("_latest")
    always("plain")
    _ = try await table.show("tic-tac-toe")
    XCTAssertEqual(asked.map(\.key), [secret, secret, nil])
    for r in WidgetStub.seen {
      XCTAssertEqual(r.value(forHTTPHeaderField: "X-Zolvery-Widget"), "3")
      XCTAssertNil(r.value(forHTTPHeaderField: "Cookie"))
    }
    XCTAssertEqual(shelf.read("_latest")?.mark, WidgetKey.digest(secret))
    XCTAssertNil(shelf.read("tic-tac-toe")?.mark)
  }

  func testSendsThePushTokenWithAKey() async throws {
    let token = Data(repeating: 0xab, count: 32)
    let early = await table.hear(token)
    XCTAssertFalse(early)
    _ = try await table.show("_latest")
    XCTAssertEqual(last, request("start"))

    hold(secret)
    let news = await table.hear(Data(repeating: 0xcd, count: 32))
    XCTAssertTrue(news)
    _ = await table.hear(token)
    _ = try await table.show("_latest")
    wait()
    _ = try await table.show("_latest")
    var want = request("refresh") as! JSON
    var push = want["push"] as! JSON
    push["environment"] = WidgetAPI.environment
    want["push"] = push
    XCTAssertEqual(last, want as NSDictionary)
    always("plain")
    _ = try await table.show("tic-tac-toe")
    XCTAssertEqual(last, request("start"))
  }

  func testKeepsAnswersToTheirKey() async throws {
    hold(secret)
    _ = try await table.show("_latest")
    hold(other, session: "s2")
    _ = try await table.show("_latest")
    XCTAssertEqual(asked.count, 2)
    XCTAssertEqual(last, request("start"))
    XCTAssertEqual(asked.last?.key, other)
    vault.write(WidgetKey.name, nil)
    _ = try await table.show("_latest")
    XCTAssertNil(asked.last?.key)
    XCTAssertNil(shelf.read("_latest")?.mark)
  }

  func testDropsARefusedKey() async throws {
    hold(secret)
    let refused = Self.fixtures["refused"] as! JSON
    let out = fixture("signedOut")
    serve = { _, _, key in
      key == nil ? .json(200, out) : .json(refused["status"] as! Int, refused["body"]!)
    }
    let first = try await table.show("_latest")
    XCTAssertEqual(first.state.token, "fixture-out")
    XCTAssertNil(WidgetKey.held(in: vault))
    XCTAssertEqual(asked.map(\.key), [secret, nil])

    hold(secret)
    always("turn")
    let kept = try await table.show("_latest")
    _ = try await table.show("_table_k3v9x2m7qa")
    serve = { _, _, key in key == nil ? .json(200, out) : .json(401, [:]) }
    await table.act("_latest", turn: kept.turn, .cell(3))
    XCTAssertNil(WidgetKey.held(in: vault))
    XCTAssertNil(shelf.read("_table_k3v9x2m7qa"))
    XCTAssertEqual(shelf.read("_latest")?.state.token, "fixture-out")
    XCTAssertNil(shelf.read("_latest")?.trouble)
    XCTAssertEqual(last, request("start"))

    // A key that replaced the refused one stays.
    hold(other)
    WidgetKey.drop(WidgetKey(key: secret, expires: 0, session: ""), in: vault)
    XCTAssertEqual(WidgetKey.held(in: vault)?.key, other)
  }

  // MARK: Refreshing

  func testRefreshesAndReuses() async throws {
    let start = try await table.show("_latest")
    _ = try await table.show("_latest")
    XCTAssertEqual(asked.count, 1)

    wait()
    serve = { _, _, _ in .json(200, Self.fixtures["same"]!) }
    let same = try await table.show("_latest")
    XCTAssertEqual(last, ["token": "fixture-turn"])
    XCTAssertEqual(same.state.token, "fixture-turn")
    XCTAssertEqual(same.state.refresh, 1800)
    XCTAssertEqual(same.turn, start.turn)
    XCTAssertEqual(same.got, clock)

    wait()
    always("waiting")
    let next = try await table.show("_latest")
    XCTAssertEqual(next.turn, start.turn + 1)
    await table.act("_latest", turn: start.turn, .cell(3))
    XCTAssertEqual(asked.count, 3, "A tap aimed at the earlier board is dropped")

    await table.act("_latest", turn: next.turn, .action("next"))
    XCTAssertEqual(last, request("action"))
  }

  func testAnIdleTapRefreshes() async throws {
    let start = try await table.show("_latest")
    await table.act("_latest", turn: start.turn, .nothing)
    XCTAssertEqual(asked.count, 1)
    wait()
    serve = { _, _, _ in .json(503, [:]) }
    await table.act("_latest", turn: start.turn, .nothing)
    XCTAssertEqual(last, ["token": "fixture-turn"])
    XCTAssertEqual(shelf.read("_latest")?.trouble, .busy)

    always("plain")
    let plain = try await table.show("tic-tac-toe")
    wait()
    let count = asked.count
    await table.act("tic-tac-toe", turn: plain.turn, .nothing)
    _ = try await table.show("tic-tac-toe")
    XCTAssertEqual(asked.count, count)
  }

  func testATapOutrunsARefresh() async throws {
    let start = try await table.show("_latest")
    wait()
    let (slow, fast) = (fixture("stale"), fixture("waiting"))
    serve = { _, body, _ in body["cell"] == nil ? .later(0.4, .json(200, slow)) : .json(200, fast) }
    let table = table!
    async let refreshed = table.show("_latest")
    try await Task.sleep(nanoseconds: 150_000_000)
    await table.act("_latest", turn: start.turn, .cell(3))
    XCTAssertEqual(last, request("tap"))
    let shown = try await refreshed
    XCTAssertEqual(shown.state.token, "fixture-wait")
    XCTAssertEqual(shelf.read("_latest")?.state.token, "fixture-wait")
  }

  func testFailures() async throws {
    let start = try await table.show("_latest")
    wait()
    for reply in [WidgetStub.Reply.fail(.timedOut), .json(429, [:]), .json(503, [:])] {
      serve = { _, _, _ in reply }
      let kept = try await table.show("_latest")
      XCTAssertEqual(kept.state.token, "fixture-turn")
      XCTAssertNil(kept.trouble)
    }
    await table.act("_latest", turn: start.turn, .cell(3))
    XCTAssertEqual(shelf.read("_latest")?.trouble, .busy)

    let fresh = fixture("waiting")
    for status in [404, 422, 400] {
      wait()
      asked = []
      serve = { _, body, _ in body["token"] == nil ? .json(200, fresh) : .json(status, [:]) }
      let again = try await table.show("_latest")
      XCTAssertEqual(again.state.token, "fixture-wait")
      XCTAssertEqual(asked.count, 2)
      XCTAssertEqual(last, request("start"))
      XCTAssertGreaterThan(again.turn, start.turn)
    }

    // An entry that is gone gives way to the first other item.
    serve = { id, _, _ in id == "_gone" ? .json(404, [:]) : .json(200, fresh) }
    let gone = try await table.show("_gone")
    XCTAssertEqual(gone.state.game.slug, "_latest")
    wait()
    serve = { id, _, _ in id == "_latest" ? .json(404, [:]) : .json(200, fresh) }
    let moved = try await table.show(nil)
    XCTAssertEqual(moved.state.game.slug, "_table_k3v9x2m7qa")
    XCTAssertEqual(shelf.first, "_table_k3v9x2m7qa")
  }

  func testForgetsEntriesNoWidgetShows() async throws {
    _ = try await table.show(nil)
    _ = try await table.show("_table_k3v9x2m7qa")
    always("plain")
    _ = try await table.show("tic-tac-toe")
    await table.prune(placed: [nil])
    XCTAssertEqual(shelf.entries, ["_latest"])
    await table.prune(placed: [])
    XCTAssertEqual(shelf.entries, [])
    XCTAssertNotNil(shelf.read("tic-tac-toe"))
  }

  // MARK: Between games and entries

  private func offer(strong: Bool = false, turn: String? = nil, also: Bool = false) {
    list = { key in
      var games: [JSON] = [["slug": "tic-tac-toe", "name": "Tic Tac Toe", "path": "/play/tic-tac-toe"]]
      if key != nil {
        var match: JSON = [
          "slug": "_table_k3v9x2m7qa", "name": "Chess with Sam", "path": "/table/k3v9x2m7qa",
          "subtitle": strong ? "Your turn · Ranked" : "Waiting for Sam",
        ]
        if strong { match["strong"] = true }
        if let turn { match["turn"] = turn }
        var more: [JSON] = []
        if also {
          more = [["slug": "_table_b", "name": "Go with Ann", "path": "/table/b", "strong": true]]
        }
        games = [["slug": "_latest", "name": "Latest game", "path": "/tables"], match] + more + games
      }
      return .json(200, ["v": 1, "games": games])
    }
    let (plain, turn) = (fixture("plain"), fixture("turn"))
    serve = { id, _, key in
      guard WidgetGame.isEntry(id) else { return .json(200, plain) }
      return key == nil ? .json(404, [:]) : .json(200, turn)
    }
  }

  private func shown(_ configured: String? = nil) async throws -> String {
    let id = await table.choice(configured)
    let kept = try await table.show(id)
    return kept.state.game.slug
  }

  func testTheDefaultMovesToAnEntryWhenAKeyArrives() async throws {
    XCTAssertNil(WidgetPick.configured(WidgetPick.automatic))
    XCTAssertFalse(Site.validID(WidgetPick.automatic))
    XCTAssertEqual(WidgetPick.configured("chess"), "chess")
    offer()
    var now = try await shown()
    XCTAssertEqual(now, "tic-tac-toe")

    hold(secret)
    list = { _ in .fail(.notConnectedToInternet) }
    now = try await shown()
    XCTAssertEqual(now, "tic-tac-toe", "The game stays until the list comes")

    offer()
    now = try await shown("tic-tac-toe")
    XCTAssertEqual(now, "tic-tac-toe", "A configured widget stays")
    now = try await shown()
    XCTAssertEqual(now, "_latest")
    XCTAssertEqual(shelf.first, "_latest")

    vault.write(WidgetKey.name, nil)
    now = try await shown()
    XCTAssertEqual(now, "tic-tac-toe")
    hold(secret)
    now = try await shown()
    XCTAssertEqual(now, "_latest")
  }

  func testAGameChosenOverTheDefaultStays() async throws {
    offer()
    _ = try await shown()
    await table.pick(.open, configured: nil, shown: "tic-tac-toe")
    await table.pick(.choose("tic-tac-toe"), configured: nil, shown: nil)
    hold(secret)
    var now = try await shown()
    XCTAssertEqual(now, "tic-tac-toe")

    shelf.picks = [:]
    now = try await shown()
    XCTAssertEqual(now, "_latest")
    await table.pick(.open, configured: nil, shown: "_latest")
    await table.pick(.choose("tic-tac-toe"), configured: nil, shown: nil)
    await table.pick(.open, configured: nil, shown: "tic-tac-toe")
    await table.pick(.choose("_latest"), configured: nil, shown: nil)
    XCTAssertTrue(shelf.picks.isEmpty, "Choosing the default entry follows it again")
  }

  func testPointsOutAnEntryOverAGame() async throws {
    offer(strong: true)
    let game = try await table.show("tic-tac-toe")
    asked = []
    var news = await table.news(over: game)
    XCTAssertNil(news.entry)
    XCTAssertFalse(news.watch)
    XCTAssertTrue(asked.isEmpty, "Without a key nothing is asked")

    hold(secret)
    news = await table.news(over: game)
    XCTAssertEqual(news.entry?.slug, "_table_k3v9x2m7qa")
    XCTAssertTrue(news.watch)
    XCTAssertEqual(asked.map(\.key), [secret])
    let found = try XCTUnwrap(news.entry)
    XCTAssertEqual(WidgetCue(entry: found).words, "Your turn")

    // The reload after a tap trusts the list.
    offer()
    wait(30)
    var tapped = game
    tapped.state.before = game.state.picture
    news = await table.news(over: tapped)
    XCTAssertNotNil(news.entry)
    XCTAssertEqual(asked.count, 1)

    wait(60)
    list = { _ in .json(503, [:]) }
    news = await table.news(over: game)
    XCTAssertNotNil(news.entry, "A failure keeps what was known")

    wait()
    offer()
    news = await table.news(over: game)
    XCTAssertNil(news.entry)
    XCTAssertTrue(news.watch)

    offer(strong: true)
    _ = try await table.games()
    let entry = try await table.show("_latest")
    news = await table.news(over: entry)
    XCTAssertNil(news.entry)
    XCTAssertFalse(news.watch)

    await table.pick(.jump("_table_gone"), configured: "tic-tac-toe", shown: nil)
    XCTAssertTrue(shelf.picks.isEmpty)
    await table.pick(.jump("_table_k3v9x2m7qa"), configured: "tic-tac-toe", shown: nil)
    let now = try await shown("tic-tac-toe")
    XCTAssertEqual(now, "_table_k3v9x2m7qa")

    vault.write(WidgetKey.name, nil)
    news = await table.news(over: game)
    XCTAssertNil(news.entry)
  }

  func testDismissesAnEntryUntilItsNextTurn() async throws {
    let id = "_table_k3v9x2m7qa"
    offer(strong: true, turn: "m.1", also: true)
    hold(secret)
    let game = try await table.show("tic-tac-toe")
    var news = await table.news(over: game)
    let cue = WidgetCue(entry: try XCTUnwrap(news.entry))
    XCTAssertEqual(cue.jump, .pick(.jump(id)))
    XCTAssertEqual(cue.dismiss, .pick(.dismiss(id, turn: "m.1")))

    await table.pick(.dismiss(id, turn: "m.1"), configured: "tic-tac-toe", shown: nil)
    XCTAssertTrue(shelf.picks.isEmpty)
    news = await table.news(over: game)
    XCTAssertEqual(news.entry?.slug, "_table_b", "The next entry waiting takes its place")

    // Without a turn, dismissal lasts until the entry is seen waiting no longer.
    await table.pick(.dismiss("_table_b", turn: ""), configured: nil, shown: nil)
    wait(301)
    news = await table.news(over: game)
    XCTAssertNil(news.entry)
    XCTAssertTrue(news.watch)

    offer(strong: true, turn: "m.3")
    wait(301)
    news = await table.news(over: game)
    XCTAssertEqual(news.entry?.turn, "m.3")
    XCTAssertTrue(shelf.dismissed.isEmpty)

    await table.pick(.dismiss(id, turn: "m.1"), configured: nil, shown: nil)
    XCTAssertTrue(shelf.dismissed.isEmpty, "A tap aimed at an earlier turn is dropped")

    await table.pick(.dismiss(id, turn: "m.3"), configured: nil, shown: nil)
    hold(other, session: "s2")
    news = await table.news(over: game)
    XCTAssertEqual(news.entry?.slug, id, "Another player's dismissals don't carry over")
  }

  func testPlacesTheCueInTheBar() async throws {
    var cue = WidgetCue(entry: WidgetGame(slug: "_table_a", name: "Go with Ann", path: "/table/a"))
    XCTAssertEqual(cue.words, "Go with Ann")
    XCTAssertEqual(cue.spoken, "Go with Ann")
    cue.entry.subtitle = "Your turn"
    XCTAssertEqual(cue.spoken, "Your turn, Go with Ann")

    let plain = try bar("plain")
    XCTAssertEqual(cue.place(in: plain, middle: 228, between: 152), .between)
    XCTAssertEqual(cue.place(in: plain, middle: 228, between: 96), .across)
    XCTAssertNil(cue.place(in: plain, middle: 120, between: 44))

    var s = try state("plain")
    XCTAssertFalse(WidgetCue.yields(s.picture, in: s))
    XCTAssertEqual(cue.place(in: Standing(s.picture, in: s, waiting: true), middle: 228, between: 152), .between)
    s.picture.over = true
    XCTAssertTrue(WidgetCue.yields(s.picture, in: s))
    let ended = Standing(s.picture, in: s)
    XCTAssertNil(cue.place(in: ended, middle: 228, between: 152))

    var kept = WidgetShelf.Kept(state: s, turn: 1, got: clock)
    var at = await table.settles(kept)
    XCTAssertEqual(at, clock.addingTimeInterval(WidgetTable.linger))
    kept.state = try state("plain")
    at = await table.settles(kept)
    XCTAssertNil(at)

    let r = [40, 260, 160, 40]
    func spare(_ more: JSON) throws -> WidgetStage {
      try XCTUnwrap(stage(["w": 300, "h": 300, "hideBar": true, "spare": more]))
    }
    let quiet = try spare(["r": r])
    XCTAssertEqual(cue.place(on: quiet, width: 300), CGRect(x: 40, y: 260, width: 160, height: 40))
    XCTAssertNil(cue.place(on: quiet, width: 200))
    XCTAssertNil(cue.place(on: quiet, width: 300, trouble: .offline))
    let told = try spare(["r": r, "later": true])
    XCTAssertNil(cue.place(on: told, width: 300))
    for bad: Any in ["x", ["r": [1, 2]], ["r": [0, 0, 0, 9]]] {
      let odd = try XCTUnwrap(stage(["spare": bad]))
      XCTAssertNil(odd.spare)
    }
    let o: JSON = ["w": 300, "h": 300, "spots": [Any](), "hideBar": true, "spare": ["r": r, "later": true] as JSON]
    let saved = try staged("tall", ["stage": o])
    XCTAssertTrue(WidgetCue.yields(saved.picture, in: saved))
    XCTAssertEqual(try JSONDecoder().decode(WidgetState.self, from: JSONEncoder().encode(saved)), saved)

    cue.settled = true
    XCTAssertEqual(cue.place(in: ended, middle: 228, between: 152), .between)
    XCTAssertNotNil(cue.place(on: told, width: 300))
    XCTAssertNil(cue.place(in: Standing(s.picture, in: s, trouble: .offline), middle: 228, between: 152))
  }

  func testTellsOfPushesOnceOverAGame() async throws {
    offer()
    hold(secret)
    _ = await table.hear(Data(repeating: 0xab, count: 32))
    let game = try await table.show("tic-tac-toe")
    asked = []
    _ = await table.news(over: game)
    XCTAssertEqual(asked.map(\.path), ["/api/widgets", "/api/widgets/_latest"])
    XCTAssertNotNil(asked.last?.body["push"])
    XCTAssertEqual(shelf.entries, [])
    _ = await table.news(over: game)
    XCTAssertEqual(asked.count, 2)
  }

  // MARK: Getting a key

  func testReadsTheOfferLeniently() throws {
    XCTAssertEqual(try offering().widget?.keys, true)
    for odd in [nil, "yes", 3, ["keys": "maybe"], NSNull()] as [Any?] {
      XCTAssertNil(try catalog(odd).widget)
    }
  }

  @MainActor
  func testGetsAndKeepsAKey() async throws {
    var reloads = 0
    let keys = WidgetKeys(reload: { reloads += 1 }, now: { self.clock })
    let given = answer
    serve = { _, _, _ in .json(200, given) }
    await keys.sync(api, try offering())
    XCTAssertTrue(asked.isEmpty, "Nobody is signed in")

    signIn("s1")
    await keys.sync(api, try offering())
    XCTAssertEqual(asked.last?.path, keyFixture["path"] as? String)
    XCTAssertEqual(last, keyFixture["ask"] as? NSDictionary)
    XCTAssertNotNil(WidgetStub.seen.last?.value(forHTTPHeaderField: "Cookie"))
    XCTAssertEqual(WidgetKey.held(in: vault)?.key, secret)
    XCTAssertEqual(reloads, 1)
    let stored = String(decoding: try XCTUnwrap(vault.read(WidgetKey.name)), as: UTF8.self)
    XCTAssertFalse(stored.contains("\"s1\""))

    await keys.sync(api, try offering())
    XCTAssertEqual(asked.count, 1)
    let relaunched = WidgetKeys(reload: { reloads += 1 }, now: { self.clock })
    await relaunched.sync(api, try offering())
    XCTAssertEqual(last, keyFixture["renew"] as? NSDictionary)
    XCTAssertEqual(reloads, 1)

    // A widget dropped the key.
    vault.write(WidgetKey.name, nil)
    await keys.sync(api, try offering())
    XCTAssertEqual(asked.count, 2)
    wait(200)
    await keys.sync(api, try offering())
    XCTAssertEqual(asked.count, 3)
    XCTAssertEqual(reloads, 2)

    keys.nudge(vault)
    XCTAssertEqual(reloads, 3)
    await keys.sync(api, try catalog(nil))
    XCTAssertNil(WidgetKey.held(in: vault))
    XCTAssertEqual(reloads, 4)
    keys.nudge(vault)
    XCTAssertEqual(reloads, 4)
  }

  @MainActor
  func testHandlesRefusalsAndOutages() async throws {
    let keys = WidgetKeys(reload: {}, now: { self.clock })
    signIn("s1")
    hold(secret, expires: 1000)
    serve = { _, _, _ in .json(503, [:]) }
    await keys.sync(api, try offering())
    XCTAssertEqual(WidgetKey.held(in: vault)?.key, secret)
    wait(200)
    serve = { _, _, _ in .json(403, [:]) }
    await keys.sync(api, try offering())
    XCTAssertNil(WidgetKey.held(in: vault))
    XCTAssertEqual(asked.count, 2)
    wait(1800)
    await WidgetKeys(reload: {}, now: { self.clock }).sync(api, try offering())
    XCTAssertEqual(asked.count, 2)
    wait(1900)
    let given = answer
    serve = { _, _, _ in .json(200, given) }
    await keys.sync(api, try offering())
    XCTAssertEqual(WidgetKey.held(in: vault)?.key, secret)
  }

  @MainActor
  func testAKeyEndsWithItsSession() async throws {
    var reloads = 0
    let keys = WidgetKeys(reload: { reloads += 1 }, now: { self.clock })
    signIn("s1")
    hold(secret)
    signIn("s2")
    let given: JSON = ["key": other, "expires": 4_102_444_800_000.0]
    serve = { [vault] _, _, _ in
      XCTAssertNil(WidgetKey.held(in: vault), "The old key goes first")
      return .json(200, given)
    }
    await keys.sync(api, try offering())
    XCTAssertEqual(last, keyFixture["ask"] as? NSDictionary)
    XCTAssertEqual(WidgetKey.held(in: vault)?.key, other)
    XCTAssertEqual(reloads, 2)

    // Signing out while asking discards the answer.
    signIn("s3")
    serve = { [vault] _, _, _ in
      vault.write(Credential.key, nil)
      return .json(200, given)
    }
    await keys.sync(api, try offering())
    XCTAssertNil(WidgetKey.held(in: vault))

    // Signing out in a page deletes it at once.
    signIn("s4")
    hold(secret, session: "s4")
    let store = WKWebsiteDataStore.nonPersistent()
    let sync = SessionSync(site: site, store: store.httpCookieStore)
    await sync.sync()
    let cookies = await store.httpCookieStore.allCookies()
    await store.httpCookieStore.deleteCookie(try XCTUnwrap(cookies.first))
    await sync.sync()
    sync.stop()
    XCTAssertNil(WidgetKey.held(in: vault))
  }

  func testTheWidgetHasItsOwnKeychainGroup() throws {
    let own = try XCTUnwrap(vault.forWidget.group)
    XCTAssertTrue(own.hasSuffix(".widget"))
    XCTAssertNotEqual(own, vault.group)
  }

  // MARK: Stages

  private var stages: [String: JSON] { Self.fixtures["stages"] as! [String: JSON] }
  private func staged(_ name: String, _ more: JSON = [:]) throws -> WidgetState {
    try decode(stages[name]!.merging(more) { $1 })
  }
  private func stage(_ more: JSON) throws -> WidgetStage? {
    let s: JSON = ["w": 100, "h": 100, "spots": [Any]()]
    return try staged("tall", ["stage": s.merging(more) { $1 }]).picture.stage
  }

  func testReadsAndKeepsEveryStage() throws {
    XCTAssertEqual(stages.count, 6)
    for (name, o) in stages {
      let s = try decode(o)
      XCTAssertEqual(s.picture.stage == nil, name == "malformed", name)
      shelf.write("dice-table", .init(state: s, turn: 1, got: clock, room: [300, 320]))
      let kept = try XCTUnwrap(shelf.read("dice-table"))
      XCTAssertEqual(kept.state.picture.stage, s.picture.stage, name)
      XCTAssertEqual(kept.room, [300, 320])
      if name != "malformed" { XCTAssertEqual(kept.state, s, name) }
    }
    let wide = try XCTUnwrap(staged("wide").picture.stage)
    XCTAssertEqual(wide.aspect, 320.0 / 180.0, accuracy: 0.001)
    XCTAssertEqual(wide.idle, 999)
    XCTAssertEqual(wide.spots[0].does, .nothing)
    XCTAssertEqual(wide.spots[2].round, true)
    XCTAssertEqual(wide.spots[4].does, .tap(.cell(40)))
    let hand = try XCTUnwrap(staged("hand").picture.stage)
    XCTAssertEqual([hand.bare, hand.hideBar, hand.private], [true, true, true])
    XCTAssertEqual(hand.spots[6].does, .tap(.action("pass")))
    XCTAssertEqual(hand.spots[8].does, .tap(.pick(.open)))
    XCTAssertEqual(hand.spots[9].does, .open(Site.appLink("/play/dice-table?from=widget&hand=1")))
    XCTAssertEqual(Site.path(fromAppLink: Site.appLink("/play/a?from=widget&hand=1")), "/play/a?from=widget&hand=1")
    XCTAssertEqual(hand.spots[10].does, .tap(.again))
    XCTAssertEqual(try staged("many").picture.stage?.spots.count, 100)
    XCTAssertEqual(try staged("tall", ["before": stages["wide"]!]).before?.stage, wide)
  }

  func testToleratesOddStages() throws {
    let odd = try XCTUnwrap(staged("oddSpots").picture.stage)
    XCTAssertEqual(odd.spots.map(\.label), ["Roll", "Elsewhere", "Swipe"])
    XCTAssertEqual(odd.spots.map(\.does), [.tap(.cell(0)), .nothing, .nothing])
    XCTAssertEqual(try staged("malformed").picture.taps, [0, 1, 2])
    for bad: Any in ["x", 3, [1], NSNull(), ["w": 10, "h": 10]] {
      XCTAssertNil(try staged("tall", ["stage": bad]).picture.stage)
    }
    for (w, h) in [(0.0, 10.0), (10001, 5000), (401, 100), (100, 401)] {
      XCTAssertNil(try stage(["w": w, "h": h]))
    }
    XCTAssertNotNil(try stage(["w": 10000, "h": 2500]))
    XCTAssertNil(try stage(["idle": 10000])?.idle)

    let r = [0, 0, 10, 10]
    let spots: [JSON] = [
      ["r": r, "action": "No Way"], ["r": r, "pick": false], ["r": r, "open": "/api/x"],
      ["r": r, "cell": 10000], ["r": r, "cell": 1.5], ["r": [0, 0, 0, 5]], ["r": r, "cell": 9999],
    ]
    XCTAssertEqual(try stage(["spots": spots])?.spots.map(\.does), [.nothing, .nothing, .nothing, .tap(.cell(9999))])
    XCTAssertEqual(try stage(["spots": Array(repeating: ["r": r], count: 120)])?.spots.count, 100)
  }

  func testPlacesSpots() throws {
    let s = try XCTUnwrap(stage(["spots": [["r": [10, 20, 30, 40]], ["r": [-10, 80, 30, 40]], ["r": [200, 0, 10, 10]]]]))
    XCTAssertEqual(s.frame(s.spots[0], width: 200), CGRect(x: 20, y: 40, width: 60, height: 80))
    XCTAssertEqual(s.frame(s.spots[1], width: 200), CGRect(x: 0, y: 160, width: 40, height: 40))
    XCTAssertNil(s.frame(s.spots[2], width: 200))
  }

  func testWordsTheBarOfAnyGame() throws {
    func bar(_ more: JSON = [:], waiting: Bool = false) throws -> Standing {
      let s = try staged("wide", more)
      return Standing(s.picture, in: s, waiting: waiting)
    }
    XCTAssertEqual(try bar().middle, .name("Round 3"))
    XCTAssertEqual(try bar().button?.tap, .action("pass"))
    XCTAssertEqual(try bar(["up": NSNull()]).middle, .name("Round 3"))
    XCTAssertEqual(try bar(["note": "Bust"]).middle, .note("Bust"))
    XCTAssertEqual(try bar(waiting: true).middle, .name("Dice Table"))
    XCTAssertEqual(try bar(["over": true, "winner": 0, "result": "Banked 40"]).middle, .note("Banked 40"))
  }

  func testReportsRoomAndSendsSpots() async throws {
    XCTAssertEqual(WidgetRoom.inside(CGSize(width: 354, height: 382)), [334, 368])
    XCTAssertNil(WidgetRoom.inside(.zero))
    let o = stages["wide"]!
    serve = { _, _, _ in .json(200, o) }
    let kept = try await table.show("dice-table", room: [334, 368])
    XCTAssertEqual(last, ["room": [334, 368]])
    await table.act("dice-table", turn: kept.turn, .cell(40))
    let sent = request("room").mutableCopy() as! NSMutableDictionary
    XCTAssertEqual(sent["picker"] as? Bool, true)
    sent["picker"] = nil
    XCTAssertEqual(last, sent)
    _ = try await table.show("dice-table", room: [300, 310])
    await table.act("dice-table", turn: kept.turn + 1, .action("pass"))
    XCTAssertEqual(last, ["token": "fixture-wide", "action": "pass", "room": [300, 310]])
    serve = { _, _, _ in .json(422, [:]) }
    await table.act("dice-table", turn: kept.turn + 2, .cell(0))
    XCTAssertEqual(shelf.read("dice-table")?.trouble, .stopped)
    serve = { _, _, _ in .json(200, o) }
    await table.act("dice-table", turn: kept.turn + 2, .again)
    XCTAssertEqual(last, ["room": [300, 310]])

    let live = fixture("turn")
    serve = { _, _, _ in .json(200, live) }
    _ = try await table.show("_latest", room: [300, 310])
    wait()
    _ = try await table.show("_latest")
    XCTAssertEqual(last, ["token": "fixture-turn", "room": [300, 310]])
  }

  /// Draws each example. With `ZOLVERY_SHOTS` the pictures are kept.
  @MainActor
  func testDrawsEveryExample() throws {
    for name in states.keys {
      let s = try state(name)
      for (size, w, h) in [("small", 321.0, 324.0), ("large", 364.0, 382.0)] {
        let view = WidgetBoard(state: s) { _, v in v }
        let r = ImageRenderer(content: view.frame(width: w, height: h).background(.white))
        r.scale = 2
        let image = try XCTUnwrap(r.uiImage, name)
        if let dir = ProcessInfo.processInfo.environment["ZOLVERY_SHOTS"] {
          try image.pngData()?.write(to: URL(fileURLWithPath: "\(dir)/hooks-\(size)-\(name).png"))
        }
      }
    }
    var hand = stages["hand"]!["stage"] as! JSON
    hand["spare"] = ["r": [76, 276, 168, 36]]
    let lent = try staged("hand", ["stage": hand])
    let cue = WidgetCue(entry: WidgetGame(slug: "_table_a", name: "Go", path: "/table/a", subtitle: "Your turn"))
    let lentView = ImageRenderer(
      content: WidgetBoard(state: lent, news: cue) { _, v in v }.frame(width: 321, height: 324).background(.white))
    let lentImage = try XCTUnwrap(lentView.uiImage)
    if let dir = ProcessInfo.processInfo.environment["ZOLVERY_SHOTS"] {
      try lentImage.pngData()?.write(to: URL(fileURLWithPath: "\(dir)/stage-small-hand-news.png"))
    }

    var drawn = try stages.keys.map { ($0, try staged($0), WidgetTrouble?.none) }
    drawn.append(("hand-offline", try staged("hand"), .offline))
    drawn.append(("hand-stopped", try staged("hand"), .stopped))
    for (name, s, t) in drawn {
      for (size, w, h) in [("small", 321.0, 324.0), ("large", 364.0, 382.0)] {
        let view = WidgetBoard(state: s, trouble: t) { _, v in v }
        let r = ImageRenderer(content: view.frame(width: w, height: h).background(.white))
        r.scale = 2
        let image = try XCTUnwrap(r.uiImage, name)
        if let dir = ProcessInfo.processInfo.environment["ZOLVERY_SHOTS"] {
          try image.pngData()?.write(to: URL(fileURLWithPath: "\(dir)/stage-\(size)-\(name).png"))
        }
      }
    }
  }
}
