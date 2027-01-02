import Combine
import UIKit
import XCTest

@testable import Zolvery

private typealias JSON = [String: Any]

@MainActor
private final class FakePhone: WatchPhone {
  var heard: (WatchPass) -> Void = { _ in }
  var pass: WatchPass?
  var asked: [WatchAsk] = []
  init(_ pass: WatchPass?) { self.pass = pass }
  func start() {}
  func ask(_ what: WatchAsk) async -> WatchPass? {
    asked.append(what)
    return pass
  }
}

/// Sends requests for a made-up site on to a real server, so the key kept for that site
/// stays apart from the one the app hosting these tests manages.
private final class Relay: URLProtocol {
  nonisolated(unsafe) static var origin = URL(string: "http://127.0.0.1")!
  private var work: URLSessionDataTask?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() { work?.cancel() }
  override func startLoading() {
    let url = request.url!
    var r = request
    r.url = URL(string: Relay.origin.absoluteString + url.path + (url.query.map { "?\($0)" } ?? ""))
    if let stream = request.httpBodyStream {
      stream.open()
      var data = Data()
      var buffer = [UInt8](repeating: 0, count: 4096)
      while case let n = stream.read(&buffer, maxLength: buffer.count), n > 0 { data.append(buffer, count: n) }
      stream.close()
      r.httpBody = data
    }
    work = URLSession.shared.dataTask(with: r) { [self] data, res, error in
      guard let res = res as? HTTPURLResponse else {
        client?.urlProtocol(self, didFailWithError: error ?? URLError(.unknown))
        return
      }
      let out = HTTPURLResponse(url: url, statusCode: res.statusCode, httpVersion: nil, headerFields: nil)!
      client?.urlProtocol(self, didReceive: out, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: data ?? Data())
      client?.urlProtocolDidFinishLoading(self)
    }
    work?.resume()
  }
}

private struct Applies: AgeSource {
  var on: Bool
  func applies() async -> Bool { on }
  func ask(in host: UIViewController?) async -> Age.Answer { .failed }
}

/// The Apple Watch app's logic, over the examples in docs/widget-fixtures.json.
@MainActor
final class WatchTests: XCTestCase {
  private let site = Site(origin: URL(string: "https://watch.test")!)
  private var vault: Vault { Vault(site: site) }
  private var shelf: WidgetShelf!
  private var table: WidgetTable!
  private var api: API!
  private var clock = Date()
  private var asked: [(path: String, body: JSON, key: String?)] = []
  private var list: JSON = [:]
  private var serve: (String, JSON, String?) -> WidgetStub.Reply = { _, _, _ in .json(500, [:]) }
  private let secret = String(repeating: "a", count: 43)
  private let other = String(repeating: "b", count: 43)

  private static let fixtures: JSON = {
    let url = Bundle(for: WatchTests.self).url(forResource: "widget-fixtures", withExtension: "json")!
    return try! JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! JSON
  }()

  private func fixture(_ name: String, _ more: JSON = [:]) -> JSON {
    let all = (Self.fixtures["states"] as! [String: JSON]).merging(Self.fixtures["stages"] as! [String: JSON]) { a, _ in a }
    return all[name]!.merging(more) { $1 }
  }
  private func decode(_ o: JSON) throws -> WidgetState {
    try JSONDecoder().decode(WidgetState.self, from: JSONSerialization.data(withJSONObject: o))
  }
  private func state(_ name: String, _ more: JSON = [:]) throws -> WidgetState { try decode(fixture(name, more)) }
  private func game(_ slug: String, _ more: JSON = [:]) -> JSON {
    (["slug": slug, "name": slug, "icon": NSNull(), "path": "/play/\(slug)"] as JSON).merging(more) { $1 }
  }
  private func key(_ k: String) -> WidgetKey { WidgetKey(key: k, expires: 4_102_444_800_000, session: "") }
  private func pass(_ k: String? = nil, _ gate: WatchPass.Gate = .open) -> WatchPass {
    WatchPass(gate: gate, key: k.map(key), site: site.name)
  }
  private func always(_ o: JSON) { serve = { _, _, _ in .json(200, o) } }
  private func play(_ slug: String) async -> WatchPlay {
    let p = WatchPlay(slug: slug, table: table, shelf: shelf, pace: 0)
    await p.load(room: [180, 170])
    return p
  }
  private func grid(_ slug: String, rows: Int, cols: Int, taps: [Int], _ more: JSON = [:]) -> JSON {
    fixture(
      "plain",
      (["game": game(slug), "rows": rows, "cols": cols, "taps": taps, "labels": [String]()] as JSON)
        .merging(more) { $1 })
  }
  private func stage(_ spots: [JSON], _ more: JSON = [:]) -> JSON {
    (["w": 180, "h": 160, "hideBar": true, "spots": spots] as JSON).merging(more) { $1 }
  }
  private func settle(_ done: (() -> Bool)? = nil) async {
    for _ in 0..<(done == nil ? 5 : 250) {
      try? await Task.sleep(nanoseconds: 20_000_000)
      if done?() == true { return }
    }
  }

  override func setUp() async throws {
    shelf = WidgetShelf(dir: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    let c = URLSessionConfiguration.ephemeral
    c.protocolClasses = [WidgetStub.self]
    api = API(site: site, config: c)
    table = WidgetTable(
      api: WidgetAPI(api: api, surface: WatchFit.surface), shelf: shelf, swaps: false,
      now: { [unowned self] in clock })
    list = ["v": 1, "games": ["chess", "reversi", "four-in-a-row", "tic-tac-toe"].map { game($0) }]
    WidgetStub.seen = []
    WidgetStub.answer = { [unowned self] path, body in
      let key = WidgetStub.seen.last?.value(forHTTPHeaderField: "Authorization")
        .map { String($0.dropFirst("Bearer ".count)) }
      asked.append((path, body, key))
      if path == "/api/widgets" { return .json(200, list) }
      return serve(String(path.split(separator: "/").last!), body, key)
    }
    always(fixture("plain"))
  }

  override func tearDown() async throws {
    try? FileManager.default.removeItem(at: shelf.dir)
    for k in [Credential.key, WidgetKey.name, WidgetKeys.tried, WatchModel.gateName, WatchModel.refusedName] {
      vault.write(k, nil)
    }
    WidgetStub.answer = { _, _ in .json(500, [:]) }
  }

  // MARK: Choosing games

  func testOffersOnlyGamesThatFit() async throws {
    let model = WatchModel(table: table, shelf: shelf, vault: vault, phone: FakePhone(pass()))
    await model.start()
    XCTAssertEqual(model.gate, .open)
    XCTAssertEqual(model.games.map(\.slug), ["four-in-a-row", "tic-tac-toe"])
    XCTAssertEqual(WidgetStub.seen.first?.url?.query, "surface=watch")

    list = [
      "v": 1, "surface": "watch",
      "games": [
        game("_latest", ["section": "Your games", "subtitle": "Your turn", "strong": true]),
        game("dice-table", ["section": "Dice", "icon": 7, "subtitle": 3]),
        game("pig", ["section": "Dice", "strong": "yes"]),
      ],
    ]
    await model.refresh()
    XCTAssertEqual(model.games.map(\.slug), ["_latest", "dice-table", "pig"])
    XCTAssertEqual(model.games[0].strong, true)
    XCTAssertNil(model.games[1].icon)
    XCTAssertNil(model.games[1].subtitle)
    XCTAssertNil(model.games[2].strong)
    XCTAssertEqual(shelf.games, model.games)
    XCTAssertEqual(WatchFit.groups(model.games).map(\.title), ["Your games", "Dice"])
  }

  func testListsEachMatchOnce() {
    let latest = WidgetGame(slug: "_latest", name: "Latest game", path: "/tables", section: "Your games")
    let mine = WidgetGame(slug: "_table_a", name: "A", path: "/table/a", subtitle: "Your turn · Ranked", section: "Your games")
    let theirs = WidgetGame(slug: "_table_b", name: "B", path: "/table/b", subtitle: "Waiting for Sam", section: "Your games")
    let solo = WidgetGame(slug: "tic-tac-toe", name: "T", path: "/", section: "Against the computer")
    let shown = WatchFit.offer([latest, mine, theirs, solo], chosen: false)
    XCTAssertEqual(shown.map(\.slug), ["_table_a", "_table_b", "tic-tac-toe"])
    XCTAssertEqual(shown.map(\.strong), [true, nil, nil])
    XCTAssertEqual(WatchFit.groups(shown).map(\.title), ["Your games", "Against the computer"])
    XCTAssertEqual(WatchFit.groups(WatchFit.offer([latest, solo], chosen: false)).map(\.title), [nil])
    XCTAssertEqual(WatchFit.offer([latest, mine], chosen: true), [latest, mine])

    let card = WidgetCard(icon: "info", title: "This game has ended", text: "Tap to see your games")
    XCTAssertNil(WatchFit.words(card, chosen: false))
    XCTAssertEqual(WatchFit.words(card, chosen: true), card.text)
  }

  func testSaysARematchWasAskedFor() throws {
    func bar(_ s: WidgetState, chosen: Bool = false) -> Standing.Middle {
      WatchFit.plain(Standing(s.picture, in: s), s.picture, in: s, chosen: chosen).middle
    }
    XCTAssertEqual(bar(try state("lost")), .note("Sam won"))
    let asked = try state("lost", ["status": "Sam won. Waiting for a rematch"])
    XCTAssertEqual(bar(asked), .note("Rematch asked"))
    XCTAssertEqual(bar(asked, chosen: true), .note("Sam won"))
  }

  func testSaysWhatIsUnderWay() {
    let g = WidgetGame(slug: "pig", name: "Pig", path: "/", subtitle: "Roll or bank.")
    XCTAssertEqual(WatchFit.line(g, going: true), "In progress")
    XCTAssertEqual(WatchFit.line(g, going: false), "Roll or bank.")
    XCTAssertNil(WatchFit.line(WidgetGame(slug: "a", name: "A", path: "/"), going: false))
    let long = "Drop tokens down a grid. Four in a line wins."
    XCTAssertNil(WatchFit.line(WidgetGame(slug: "a", name: "A", path: "/", subtitle: long), going: false))
    XCTAssertEqual(
      WatchFit.line(WidgetGame(slug: "_table_a", name: "A", path: "/", subtitle: long), going: false), long)
  }

  func testGroupsMatchesApart() {
    let g = { WidgetGame(slug: $0, name: $0, path: "/") }
    XCTAssertEqual(WatchFit.groups([g("a"), g("b")]).map(\.title), [nil])
    XCTAssertEqual(
      WatchFit.groups([g("_latest"), g("a")]).map(\.title), ["Your games", "Against the computer"])
  }

  func testSendsDenseBoardsToThePhone() throws {
    let chess = try decode(grid("_latest", rows: 8, cols: 8, taps: [50], ["labels": ["a8, black rook"]]))
    XCTAssertTrue(WatchFit.dense(chess, chosen: false))
    XCTAssertFalse(WatchFit.dense(chess, chosen: true))
    let reversi = try decode(grid("_latest", rows: 8, cols: 8, taps: [19], ["labels": ["Row 1, column 1"]]))
    XCTAssertTrue(WatchFit.dense(reversi, chosen: false))
    let four = try decode(grid("_latest", rows: 6, cols: 7, taps: Array(0..<42)))
    XCTAssertFalse(WatchFit.dense(four, chosen: false))
    XCTAssertFalse(WatchFit.dense(try decode(grid("_latest", rows: 6, cols: 7, taps: [])), chosen: false))
    XCTAssertFalse(WatchFit.dense(try state("turn"), chosen: false))
    XCTAssertTrue(WatchFit.dense(try decode(grid("_table_a", rows: 1, cols: 1, taps: [], ["over": true])), chosen: false))
  }

  func testFindsTheMatchOfANotification() {
    let games = [
      WidgetGame(slug: "_latest", name: "L", path: "/tables"),
      WidgetGame(slug: "_table_abc", name: "T", path: "/table/abc"),
      WidgetGame(slug: "reversi", name: "R", path: "/play/reversi"),
    ]
    XCTAssertEqual(WatchFit.entry(for: ["zolvery": ["table": "abc"]], in: games), "_table_abc")
    XCTAssertEqual(WatchFit.entry(for: ["zolvery": ["path": "/t/abc/3"]], in: games), "_table_abc")
    XCTAssertEqual(WatchFit.entry(for: ["zolvery": ["table": "zzz"]], in: games), "_latest")
    XCTAssertEqual(WatchFit.entry(for: ["zolvery": ["widget": "_table_abc"]], in: games), "_table_abc")
    XCTAssertNil(WatchFit.entry(for: ["zolvery": ["table": "zzz"]], in: [games[1]]), "Never another match")
    XCTAssertNil(WatchFit.entry(for: ["aps": 1], in: games))
    XCTAssertNil(WatchFit.entry(for: ["zolvery": ["table": "abc"]], in: [games[2]]))
    let far: [AnyHashable: Any] = ["zolvery": ["table": "zzz", "widget": "_table_zzz"]]
    XCTAssertEqual(WatchFit.entry(for: far, in: [games[1]], keyed: true), "_table_zzz")
    XCTAssertNil(WatchFit.entry(for: far, in: [games[2]]), "No entry opens without a key")
    XCTAssertNil(WatchFit.entry(for: ["zolvery": ["widget": "reversi"]], in: [games[2]], keyed: true))
  }

  // MARK: Targets and the crown

  func testMergesColumns() throws {
    let all = Array(0..<42).filter { $0 % 7 != 2 }
    let s = try decode(grid("_latest", rows: 6, cols: 7, taps: all))
    XCTAssertEqual(WatchFit.style(s), .columns)
    let t = WatchTargets(s.picture, style: .columns)
    XCTAssertEqual(t.stops.map(\.id), [0, 1, 3, 4, 5, 6])
    XCTAssertEqual(t.move(at: CGPoint(x: 75, y: 110), width: 140), .tap(.cell(3)))
    XCTAssertEqual(WatchFit.style(try decode(grid("_latest", rows: 6, cols: 7, taps: [3]))), .cells)
  }

  func testForgivesNearMissesOnSmallCells() throws {
    let t = WatchTargets(try decode(grid("reversi", rows: 8, cols: 8, taps: [19])).picture)
    // Cell 19 is row 2, column 3, centered at (70, 50) when 160 wide.
    XCTAssertEqual(t.move(at: CGPoint(x: 70, y: 50), width: 160), .tap(.cell(19)))
    XCTAssertEqual(t.move(at: CGPoint(x: 84, y: 50), width: 160), .tap(.cell(19)))
    XCTAssertEqual(t.move(at: CGPoint(x: 110, y: 50), width: 160), .tap(.nothing))
    let big = WatchTargets(try state("plain", ["taps": [4]]).picture)
    XCTAssertEqual(big.move(at: CGPoint(x: 105, y: 75), width: 150), .tap(.nothing))
  }

  func testReadsStageSpots() throws {
    let wide = WatchTargets(try state("wide").picture)
    XCTAssertEqual(wide.move(at: CGPoint(x: 20, y: 50), width: 320), .tap(.cell(0)))
    XCTAssertEqual(wide.move(at: CGPoint(x: 152, y: 54), width: 320), .tap(.cell(999)), "Outside the ellipse")
    XCTAssertEqual(wide.move(at: CGPoint(x: 250, y: 140), width: 320), .open("/play/dice-table?from=widget"))
    XCTAssertEqual(wide.stops.count, 4)
    let hand = WatchTargets(try state("hand").picture)
    XCTAssertEqual(hand.move(at: CGPoint(x: 80, y: 100), width: 320), .tap(.cell(101)), "Later spots lie on top")

    let s = try state(
      "wide",
      [
        "stage": stage([
          ["r": [0, 0, 40, 40], "cell": 1, "crown": false],
          ["r": [50, 0, 40, 40], "cell": 2],
          ["r": [100, 0, 40, 40], "action": "bank", "main": true],
          ["r": [0, 50, 40, 40], "again": true, "main": "odd"],
        ])
      ])
    let t = WatchTargets(s.picture)
    XCTAssertEqual(t.stops.map(\.id), [1, 2, 3])
    XCTAssertEqual(t.main(over: false)?.move, .tap(.action("bank")))
    XCTAssertEqual(try JSONDecoder().decode(WidgetState.self, from: JSONEncoder().encode(s)), s)
  }

  func testCrownStepsThroughMoves() throws {
    let t = WatchTargets(try state("plain", ["taps": [1, 3, 5, 7]]).picture)
    var aim = WatchAim()
    XCTAssertNil(aim.target(in: t))
    aim.turn(1, in: t)
    XCTAssertEqual(aim.target(in: t)?.id, 5)
    aim.turn(9, in: t)
    XCTAssertEqual(aim.target(in: t)?.id, 7)
    aim.turn(-1, in: t)
    aim.rest()
    XCTAssertNil(aim.target(in: t))
    let next = WatchTargets(try state("plain", ["taps": [1, 3, 4, 7]]).picture)
    aim.turn(1, in: next)
    XCTAssertEqual(aim.target(in: next)?.id, 4, "Picks up near the last aim")
  }

  func testHighlightFollowsWhatSurroundsIt() throws {
    // Light above, dark below, with a black stone in the light half.
    let c = try XCTUnwrap(
      CGContext(
        data: nil, width: 200, height: 200, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
    c.setFillColor(gray: 0.1, alpha: 1)
    c.fill(CGRect(x: 0, y: 0, width: 200, height: 200))
    c.setFillColor(gray: 0.9, alpha: 1)
    c.fill(CGRect(x: 0, y: 100, width: 200, height: 100))
    c.setFillColor(gray: 0, alpha: 1)
    c.fill(CGRect(x: 80, y: 130, width: 40, height: 40))
    let tone = try XCTUnwrap(WatchTone(try XCTUnwrap(c.makeImage())))
    let size = CGSize(width: 100, height: 100)
    XCTAssertFalse(tone.dark(around: CGRect(x: 40, y: 15, width: 20, height: 20), in: size))
    XCTAssertTrue(tone.dark(around: CGRect(x: 40, y: 65, width: 20, height: 20), in: size))
    XCTAssertTrue(tone.dark(around: CGRect(x: 0, y: 80, width: 20, height: 20), in: size))
    XCTAssertFalse(tone.dark(around: CGRect(x: 300, y: 300, width: 20, height: 20), in: size))
  }

  // MARK: Playing

  func testPlaysWithTouchAndCrown() async throws {
    var felt: [WatchFeel] = []
    let p = WatchPlay(slug: "tic-tac-toe", table: table, shelf: shelf, pace: 0)
    p.feel = { felt.append($0) }
    await p.load(room: [180, 170])
    XCTAssertEqual(asked.last?.body as NSDictionary?, ["surface": "watch", "room": [180, 170]])
    XCTAssertTrue(p.asksFirst)
    XCTAssertNil(p.quick)

    var before = fixture("plain", ["taps": [Int](), "up": 1])
    before["token"] = nil
    always(fixture("plain", ["token": "t2", "taps": [0, 2, 6], "before": before, "wait": 900]))
    await p.touch(CGPoint(x: 75, y: 75), width: 150)
    XCTAssertEqual(
      asked.last?.body as NSDictionary?,
      ["surface": "watch", "room": [180, 170], "token": "fixture-plain", "cell": 4])
    XCTAssertEqual(p.state?.token, "t2")
    XCTAssertFalse(p.busy)
    XCTAssertEqual(felt, [.select, .move, .select])

    p.turn(1)
    XCTAssertEqual(p.quick, .tap(.cell(2)))
    always(fixture("plain", ["token": "t3", "taps": [Int](), "over": true, "won": true]))
    await p.touch(CGPoint(x: 1, y: 1), width: 150)
    XCTAssertEqual(asked.last?.body["cell"] as? Int, 2)
    XCTAssertEqual(felt.last, .won)
    XCTAssertFalse(p.asksFirst)
    XCTAssertEqual(p.quick, .tap(.again))
    always(fixture("plain"))
    await p.play(p.quick!)
    XCTAssertNil(asked.last?.body["token"])
  }

  func testFeels() throws {
    let was = try state("turn")
    XCTAssertEqual(WatchFeel.after(was, try state("lost"), mine: false), .lost)
    XCTAssertEqual(WatchFeel.after(was, try state("lost", ["winner": NSNull()]), mine: true), .drawn)
    XCTAssertEqual(WatchFeel.after(try state("waiting"), was, mine: false), .turn)
    XCTAssertEqual(WatchFeel.after(was, was, mine: false), .none)
    XCTAssertEqual(WatchFeel.after(was, try state("turn", ["feel": "nope"]), mine: true), .nope)
    XCTAssertEqual(WatchFeel.after(was, try state("turn", ["feel": "odd"]), mine: true), .move)
    XCTAssertEqual(WatchFeel.after(was, try state("turn", ["feel": 3]), mine: true), .move)
    XCTAssertEqual(WatchFeel.after(was, try state("wide"), mine: true), .select)
  }

  func testFollowsAMatch() async throws {
    WidgetKey.keep(key(secret), in: vault)
    always(fixture("waiting", ["live": 30]))
    let p = await play("_latest")
    XCTAssertEqual(asked.last?.key, secret)
    XCTAssertNil(asked.last?.body["push"])
    XCTAssertEqual(p.interval, 30)
    always(["v": 1, "same": true, "refresh": 1800, "live": 500])
    clock += 30
    await p.load()
    XCTAssertEqual(p.interval, 120)
    always(fixture("waiting", ["live": 0]))
    clock += 30
    await p.load()
    XCTAssertNil(p.interval)
    var felt: [WatchFeel] = []
    p.feel = { felt.append($0) }
    always(fixture("turn"))
    clock += 30
    await p.load()
    XCTAssertEqual(felt, [.turn])
    XCTAssertNil(p.interval, "Nothing to wait for on the player's turn")
  }

  func testHandsOffWhatNeedsThePhone() async throws {
    always(fixture("opens"))
    let p = await play("_table_k3v9x2m7qa")
    XCTAssertTrue(p.handoff)
    await p.touch(.zero, width: 150)
    XCTAssertEqual(p.elsewhere, "/table/k3v9x2m7qa?turn=8f2c1a9b.3")
    let rematch: JSON = ["id": "rematch", "icon": "again", "label": "Rematch", "strong": true]
    always(grid("_table_c", rows: 8, cols: 8, taps: [], ["over": true, "refresh": 1800, "action": rematch]))
    let over = await play("_table_c")
    XCTAssertTrue(over.handoff)
    XCTAssertEqual(over.button?.tap, .action("rematch"))
    XCTAssertEqual(over.quick, .tap(.action("rematch")))
    always(fixture("hand"))
    let h = await play("dice-table")
    XCTAssertFalse(h.barred)
    await h.touch(CGPoint(x: 100, y: 290), width: 320)
    XCTAssertEqual(h.elsewhere, "/play/dice-table?from=widget&hand=1")
  }

  func testFailures() async throws {
    serve = { _, _, _ in .fail(.notConnectedToInternet) }
    let p = await play("tic-tac-toe")
    XCTAssertEqual(p.phase, .failed(.offline))
    always(fixture("plain"))
    await p.load()
    XCTAssertEqual(p.phase, .playing)
    var felt: [WatchFeel] = []
    p.feel = { felt.append($0) }
    serve = { _, _, _ in .json(503, [:]) }
    await p.play(.tap(.cell(0)))
    XCTAssertEqual(p.trouble, .busy)
    XCTAssertFalse(p.stopped)
    XCTAssertEqual(felt.last, .nope)
    serve = { _, _, _ in .json(422, [:]) }
    await p.play(.tap(.cell(0)))
    XCTAssertEqual(p.trouble, .stopped)
    XCTAssertTrue(p.stopped, "VoiceOver offers only starting over")
    XCTAssertEqual(p.quick, .tap(.again))
    always(fixture("plain"))
    await p.touch(.zero, width: 150)
    XCTAssertNil(asked.last?.body["token"], "Starts over")
    serve = { _, _, _ in .json(404, [:]) }
    await p.play(.tap(.cell(0)))
    XCTAssertEqual(p.phase, .failed(.empty))
    let gone = await play("reversi")
    XCTAssertEqual(gone.phase, .failed(.empty), "The watch doesn't swap in another game")
  }

  // MARK: Stages drawn for watches

  /// A stage as the server draws one for a watch, without pieces.
  private func wrist(_ spots: [JSON], _ more: JSON = [:]) -> JSON {
    var s = fixture("tall", (["stage": stage(spots)] as JSON).merging(more) { $1 })
    s["pieces"] = nil
    return s
  }

  func testAsksSmallWatchesForEnoughRoom() async {
    XCTAssertEqual(WatchFit.room(CGSize(width: 199, height: 179)), [199, 179])
    XCTAssertEqual(WatchFit.room(CGSize(width: 176, height: 160)), [176, 160])
    XCTAssertEqual(WatchFit.room(CGSize(width: 154, height: 140)), [176, 160])
    XCTAssertEqual(WatchFit.room(CGSize(width: 154, height: 130)), [192, 160])
    await WatchPlay(slug: "tic-tac-toe", table: table, shelf: shelf).load(room: [154, 140])
    XCTAssertEqual(asked.last?.body["room"] as? [Int], [176, 160])
  }

  func testPlaysAWatchStage() async throws {
    var felt: [WatchFeel] = []
    let spots: [JSON] = [
      ["r": [10, 40, 24, 50], "cell": 2000, "label": "Two of spades"],
      ["r": [34, 40, 24, 50], "cell": 2001, "label": "Seven of spades"],
      ["r": [150, 40, 24, 50], "cell": 9242, "crown": false, "label": "More cards"],
      ["r": [8, 120, 160, 30], "cell": 9003, "main": true, "label": "Bank"],
      ["r": [8, 4, 160, 22], "label": "Your turn"],
    ]
    always(wrist(spots))
    let p = WatchPlay(slug: "dice-table", table: table, shelf: shelf, pace: 0)
    p.feel = { felt.append($0) }
    await p.load(room: [180, 170])
    XCTAssertFalse(p.barred)
    XCTAssertTrue(p.asksFirst)
    XCTAssertEqual(p.quick, .tap(.cell(9003)))
    let t = try XCTUnwrap(p.targets)
    XCTAssertEqual(t.stops.map(\.name), ["watch-cell-2000", "watch-cell-2001", "watch-cell-9003"])
    XCTAssertEqual(t.move(at: CGPoint(x: 40, y: 95), width: 180), .tap(.cell(2001)), "A near miss")
    XCTAssertEqual(t.move(at: CGPoint(x: 100, y: 60), width: 180), .tap(.nothing))
    XCTAssertEqual(t.move(at: CGPoint(x: 160, y: 60), width: 180), .tap(.cell(9242)))

    always(wrist(spots, ["token": "t2", "feel": "nope"]))
    await p.play(.tap(.cell(2000)))
    XCTAssertEqual(felt, [.select, .nope])

    let again: JSON = ["r": [8, 120, 160, 30], "again": true, "main": true, "label": "Play again"]
    always(wrist([again], ["token": "t3", "over": true, "winner": 1, "status": "Bot 2 won · Round 5"]))
    await p.play(.tap(.cell(9003)))
    XCTAssertEqual(felt.last, .lost)
    XCTAssertNil(p.button, "The stage draws its own")
    XCTAssertEqual(p.quick, .tap(.again))
    serve = { _, _, _ in .json(503, [:]) }
    await p.play(.tap(.again))
    XCTAssertEqual(p.button?.tap, .again)
    always(wrist(spots))
    await p.play(.tap(.again))
    XCTAssertNil(asked.last?.body["token"])

    let way: JSON = ["r": [8, 120, 160, 30], "open": "/table/abc", "main": true, "label": "Continue on iPhone"]
    always(wrist([way], ["refresh": 1800, "action": NSNull()]))
    WidgetKey.keep(key(secret), in: vault)
    let m = await play("_table_abc")
    XCTAssertFalse(m.handoff)
    XCTAssertEqual(m.quick, .open("/table/abc"))
  }

  func testRedrawsAGridKeptFromBefore() async throws {
    _ = await play("tic-tac-toe")
    shelf.chosen = true
    always(wrist([["r": [0, 0, 40, 40], "cell": 0]], ["game": game("tic-tac-toe")]))
    let p = await play("tic-tac-toe")
    XCTAssertEqual(asked.last?.body["token"] as? String, "fixture-plain")
    XCTAssertNotNil(p.picture?.stage)
    XCTAssertNotNil(shelf.read("tic-tac-toe")?.state.picture.stage)
  }

  func testReadsTheWatchExamples() async throws {
    let w = try XCTUnwrap(Self.fixtures["watch"] as? JSON)
    let catalog = try XCTUnwrap(w["catalog"] as? JSON)
    let s = try XCTUnwrap(w["state"] as? JSON)
    list = catalog
    let model = WatchModel(table: table, shelf: shelf, vault: vault, phone: FakePhone(pass(secret)))
    await model.start()
    XCTAssertTrue(shelf.chosen)
    XCTAssertEqual(model.games.count, (catalog["games"] as? [JSON])?.count)
    always(s)
    let slug = try XCTUnwrap((s["game"] as? JSON)?["slug"] as? String)
    let p = await play(slug)
    XCTAssertEqual(p.phase, .playing)
    XCTAssertFalse(p.barred)
    XCTAssertNotNil(p.quick)
    always(try XCTUnwrap(w["same"] as? JSON))
    clock += 30
    await p.load()
    XCTAssertNil(p.trouble)
    XCTAssertNotNil(p.interval)
  }

  // MARK: The link to the iPhone

  func testPassCarriesNoSession() {
    let held = WidgetKey(key: secret, expires: 4_102_444_800_000, session: "digest")
    let sent = WatchPass(gate: .open, key: held, site: site.name)
    XCTAssertEqual(sent.key?.session, "")
    XCTAssertEqual(WatchPass(sent.message, site: site.name), sent)
    XCTAssertNil(WatchPass(sent.message, site: "https://elsewhere.test"))
    XCTAssertNil(WatchPass(gate: .tooYoung, key: held).key)
    XCTAssertNil(WatchPass(["pass": Data("x".utf8)]))
    for ask in [WatchAsk.pass(refused: nil), .pass(refused: "m"), .open("/table/abc?turn=1")] {
      XCTAssertEqual(WatchAsk(ask.message), ask)
    }
    XCTAssertNil(WatchAsk(["ask": "open", "path": "https://example.com"]))
    XCTAssertNil(WatchAsk(["ask": "open", "path": "/api/session"]))
  }

  func testWaitsForThePhone() async {
    let phone = FakePhone(nil)
    let model = WatchModel(table: table, shelf: shelf, vault: vault, phone: phone)
    await model.start()
    XCTAssertEqual(model.gate, .waiting)
    XCTAssertTrue(asked.isEmpty, "Nothing loads before the age check")
    phone.heard(pass())
    XCTAssertEqual(model.gate, .open)
    await settle { !model.games.isEmpty }
    XCTAssertEqual(model.games.count, 2)

    // Later launches don't need the iPhone nearby.
    let again = WatchModel(table: table, shelf: shelf, vault: vault, phone: FakePhone(nil))
    await again.start()
    XCTAssertEqual(again.gate, .open)
    XCTAssertEqual(again.games.count, 2)
    again.path = ["tic-tac-toe"]
    again.take(pass(nil, .tooYoung))
    XCTAssertEqual(again.gate, .tooYoung)
    XCTAssertTrue(again.games.isEmpty)
    XCTAssertTrue(again.path.isEmpty)
  }

  func testForgetsMatchesWithTheirKey() async throws {
    list = ["v": 1, "games": [game("_latest"), game("tic-tac-toe")]]
    let phone = FakePhone(pass(secret))
    let model = WatchModel(table: table, shelf: shelf, vault: vault, phone: phone)
    model.open(["zolvery": ["table": "abc"]])
    await model.start()
    XCTAssertEqual(model.path, ["_latest"])
    XCTAssertEqual(asked.first?.key, secret)
    always(fixture("turn"))
    _ = await play("_latest")
    XCTAssertNotNil(shelf.read("_latest"))
    model.open(["zolvery": ["table": "abc"]])
    await settle { self.shelf.read("_latest")?.got == nil }
    XCTAssertNil(shelf.read("_latest")?.got, "News is newer than what is kept")
    let lists = { self.asked.filter { $0.path == "/api/widgets" }.count }
    model.path = []
    await model.back(from: "tic-tac-toe")
    XCTAssertEqual(lists(), 2)
    await model.back(from: "_latest")
    XCTAssertEqual(lists(), 3, "Leaving a match refreshes the list")
    model.take(pass())
    XCTAssertNil(shelf.read("_latest"))
    XCTAssertTrue(model.path.isEmpty)
    XCTAssertEqual(model.games.map(\.slug), ["tic-tac-toe"])
    await settle()
  }

  func testOpensNewsOfMatchesOnScreenAndOffTheList() async {
    list = ["v": 1, "surface": "watch", "games": [game("_table_a", ["path": "/table/a"]), game("tic-tac-toe")]]
    let model = WatchModel(table: table, shelf: shelf, vault: vault, phone: FakePhone(pass(secret)))
    await model.start()
    var stirred: [String] = []
    let hearing = model.stirred.sink { stirred.append($0) }
    defer { hearing.cancel() }

    model.open(["zolvery": ["table": "far", "widget": "_table_far"]])
    await settle { model.path == ["_table_far"] }
    XCTAssertEqual(model.path, ["_table_far"])
    XCTAssertTrue(stirred.isEmpty)

    always(fixture("waiting"))
    let p = await play("_table_far")
    always(fixture("turn"))
    model.open(["zolvery": ["table": "far", "widget": "_table_far"]])
    await settle { !stirred.isEmpty }
    XCTAssertEqual(stirred, ["_table_far"], "A match on screen hears of it")
    XCTAssertNotNil(shelf.read("_table_far"))
    var felt: [WatchFeel] = []
    p.feel = { felt.append($0) }
    await p.look()
    XCTAssertEqual(felt, [.turn])
  }

  func testAsksForAnotherKeyAfterARefusal() async {
    let phone = FakePhone(pass(secret))
    let model = WatchModel(table: table, shelf: shelf, vault: vault, phone: phone)
    await model.start()
    let turn = fixture("turn")
    serve = { _, _, key in key == nil ? .json(200, turn) : .json(401, [:]) }
    phone.pass = pass(other)
    let p = WatchPlay(slug: "_latest", table: table, shelf: shelf, pace: 0)
    p.answered = { model.noticed() }
    await p.load()
    await settle { WidgetKey.current(in: self.vault)?.key == self.other }
    XCTAssertTrue(phone.asked.contains(.pass(refused: key(secret).mark)))
    XCTAssertEqual(WidgetKey.current(in: vault)?.key, other)
    model.take(pass(secret))
    XCTAssertEqual(WidgetKey.current(in: vault)?.key, other, "An old message changes nothing")
    await settle()
  }

  func testKeeperVouchesForTheAgeCheck() async {
    let keys = WidgetKeys(reload: {})
    let keeper = WatchKeeper(api: api, keys: keys, source: Applies(on: true), now: { [unowned self] in clock })
    var got = await keeper.pass()
    XCTAssertEqual(got.gate, .waiting)
    got = await WatchKeeper(api: api, keys: keys, source: Applies(on: false)).pass()
    XCTAssertEqual(got.gate, .open)

    vault.save(Credential(token: "s1", expires: .now.addingTimeInterval(3600)), Credential.key)
    WidgetKey.keep(WidgetKey(key: secret, expires: 4_102_444_800_000, session: WidgetKey.digest("s1")), in: vault)
    XCTAssertFalse(keeper.settled(.checking))
    XCTAssertTrue(keeper.settled(.passed))
    got = await keeper.answer(.pass(refused: nil))
    XCTAssertEqual(got, pass(secret))

    // A launch in the background goes by the last check.
    let later = WatchKeeper(api: api, keys: keys, source: Applies(on: true))
    got = await later.pass()
    XCTAssertEqual(got, pass(secret))
    vault.write(Credential.key, nil)
    got = await later.pass()
    XCTAssertEqual(got, pass(), "Signing out takes the key from the watch")

    _ = await keeper.answer(.open("/table/abc"))
    XCTAssertEqual(keeper.take(), "/table/abc")
    XCTAssertNil(keeper.take())
    _ = await keeper.answer(.open("/table/abc"))
    clock += WatchKeeper.patience + 1
    XCTAssertNil(keeper.take())
    keeper.settled(.tooYoung)
    got = await WatchKeeper(api: api, keys: keys, source: Applies(on: true)).pass()
    XCTAssertEqual(got.gate, .tooYoung)
  }

  func testKeeperGetsAKeyForTheWatch() async {
    vault.save(Credential(token: "s1", expires: .now.addingTimeInterval(3600)), Credential.key)
    let fresh = other
    serve = { path, _, _ in
      switch path {
      case "catalog": .json(200, ["v": 1, "terms": 1, "games": [Any](), "widget": ["keys": true]])
      case "widget-key": .json(200, ["key": fresh, "expires": 4_102_444_800_000.0])
      default: .json(404, [:])
      }
    }
    WidgetKey.keep(WidgetKey(key: secret, expires: 4_102_444_800_000, session: WidgetKey.digest("s1")), in: vault)
    let keeper = WatchKeeper(api: api, keys: WidgetKeys(reload: {}), source: nil)
    let got = await keeper.answer(.pass(refused: key(secret).mark))
    XCTAssertEqual(got.key?.key, other)
  }

  /// Runs against the server `scripts/test.sh` starts.
  func testPlaysEveryRealGame() async throws {
    guard let given = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"], let origin = URL(string: given)
    else { throw XCTSkip("No server") }
    let real = WidgetTable(
      api: WidgetAPI(api: API(site: Site(origin: origin)), surface: WatchFit.surface), shelf: shelf,
      swaps: false)
    let games = WatchFit.offer(try await real.games(), chosen: shelf.chosen)
    XCTAssertFalse(games.isEmpty)
    for g in games.prefix(12) {
      let p = WatchPlay(slug: g.slug, table: real, shelf: shelf, pace: 0)
      // The room of the smallest watch.
      await p.load(room: [154, 137])
      XCTAssertEqual(p.phase, .playing, g.slug)
      XCTAssertFalse(p.handoff, g.slug)
      if shelf.chosen { XCTAssertFalse(p.barred, g.slug) }
      p.turn(1)
      let move = try XCTUnwrap(p.quick, g.slug)
      await p.play(move)
      XCTAssertNil(p.trouble, g.slug)
      XCTAssertEqual(p.kept?.turn, 1, g.slug)
      // A few more moves, taking the main one or the first.
      for _ in 0..<4 {
        guard p.picture?.over == false, let t = p.targets,
          let next = (t.main(over: false) ?? t.stops.first)?.move
        else { break }
        await p.play(next)
        XCTAssertNil(p.trouble, g.slug)
      }
    }
  }

  /// Runs against a server with matches on, behind `scripts/watch-stub.mjs`.
  func testPlaysARealMatch() async throws {
    guard let given = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"], let origin = URL(string: given)
    else { throw XCTSkip("No server") }
    func stub(_ body: JSON) async -> JSON? {
      var r = URLRequest(url: origin.appendingPathComponent("stub"))
      r.httpMethod = "POST"
      r.httpBody = try? JSONSerialization.data(withJSONObject: body)
      guard let (d, _) = try? await URLSession.shared.data(for: r) else { return nil }
      return try? JSONSerialization.jsonObject(with: d) as? JSON
    }
    let made = await stub(["reset": true, "matches": true])
    XCTAssertNil(made?["error"])
    guard let made, made["real"] as? Bool == true,
      let k = made["key"] as? String
    else { throw XCTSkip("No server with matches") }
    Relay.origin = origin
    let c = URLSessionConfiguration.ephemeral
    c.protocolClasses = [Relay.self]
    let real = WidgetTable(
      api: WidgetAPI(api: API(site: site, config: c), surface: WatchFit.surface), shelf: shelf, swaps: false,
      now: { [unowned self] in clock })
    let model = WatchModel(
      table: real, shelf: shelf, vault: vault, phone: FakePhone(WatchPass(gate: .open, key: key(k), site: site.name)))
    await model.start()
    let first = try XCTUnwrap(model.games.first)
    XCTAssertEqual(first.slug, "_table_demo1")
    XCTAssertEqual(first.strong, true)
    XCTAssertNotNil(first.icon)
    XCTAssertEqual(model.games.dropFirst().first?.slug, "_table_demo2")

    let p = WatchPlay(slug: first.slug, table: real, shelf: shelf, pace: 0)
    await p.load(room: [180, 170])
    XCTAssertEqual(p.phase, .playing)
    XCTAssertFalse(p.handoff)
    XCTAssertNil(p.interval)
    XCTAssertNotNil(Site.table(inPath: p.page))
    p.turn(1)
    await p.play(try XCTUnwrap(p.quick))
    XCTAssertNil(p.trouble)
    XCTAssertEqual(p.picture?.up, 1)
    XCTAssertNotNil(p.interval)
    if shelf.chosen {
      XCTAssertFalse(p.barred)
      XCTAssertNotNil(p.state?.live)
    }
    await model.back(from: first.slug)
    XCTAssertNotEqual(model.games.first { $0.slug == first.slug }?.strong, true)

    var felt: [WatchFeel] = []
    p.feel = { felt.append($0) }
    clock += 30
    await p.load()
    XCTAssertEqual(felt, [.turn])

    _ = await stub(["forfeit": true])
    clock += 30
    await p.load()
    XCTAssertEqual(felt, [.turn, .won])
    XCTAssertEqual(p.quick, .tap(.action("rematch")))
    await p.play(try XCTUnwrap(p.quick))
    XCTAssertNil(p.trouble)
    XCTAssertNil(p.button)
    XCTAssertEqual(p.standing?.middle, .note("Rematch asked"))
    _ = await stub(["reset": true])
  }
}
