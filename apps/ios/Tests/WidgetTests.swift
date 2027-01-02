import SwiftUI
import XCTest

@testable import Zolvery

/// Answers widget requests from a closure.
final class WidgetStub: URLProtocol {
  enum Reply {
    case json(Int, Any)
    case fail(URLError.Code)
    case data(Data)
    indirect case later(Double, Reply)
  }
  nonisolated(unsafe) static var answer: (String, [String: Any]) -> Reply = { _, _ in .json(500, [:]) }
  nonisolated(unsafe) static var seen: [URLRequest] = []

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}
  override func startLoading() {
    Self.seen.append(request)
    var body: [String: Any] = [:]
    if let stream = request.httpBodyStream {
      stream.open()
      var data = Data()
      var buffer = [UInt8](repeating: 0, count: 4096)
      while case let n = stream.read(&buffer, maxLength: buffer.count), n > 0 { data.append(buffer, count: n) }
      stream.close()
      body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }
    let url = request.url!
    reply(Self.answer(url.path, body), url)
  }

  private func reply(_ r: Reply, _ url: URL) {
    switch r {
    case .later(let wait, let r):
      DispatchQueue.global().asyncAfter(deadline: .now() + wait) { self.reply(r, url) }
    case .fail(let code): client?.urlProtocol(self, didFailWithError: URLError(code))
    case .data(let d):
      let res = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!
      client?.urlProtocol(self, didReceive: res, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: d)
      client?.urlProtocolDidFinishLoading(self)
    case .json(let status, let value):
      let res = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!
      client?.urlProtocol(self, didReceive: res, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: value))
      client?.urlProtocolDidFinishLoading(self)
    }
  }
}

final class WidgetTests: XCTestCase {
  private var shelf: WidgetShelf!
  private var table: WidgetTable!
  private let site = Site(origin: URL(string: "https://widget.test")!)

  private static func listing(_ slug: String) -> [String: Any] {
    ["slug": slug, "name": slug.capitalized, "icon": NSNull(), "path": "/play/\(slug)"]
  }

  private static func picture(_ more: [String: Any] = [:]) -> [String: Any] {
    let base: [String: Any] = [
      "image": "iVBORw0KGgo=", "rows": 2, "cols": 2, "taps": [1, 2], "holding": false,
      "labels": ["a", "b", "c", "d"], "status": "Your turn", "over": false, "won": false, "up": 0,
    ]
    return base.merging(more) { $1 }
  }

  private static func state(_ slug: String = "chess", _ more: [String: Any] = [:]) -> [String: Any] {
    picture([
      "v": 1, "game": listing(slug), "token": "t1", "pieces": ["iVBORw0KGgo=", "iVBORw0KGgo="],
    ].merging(more) { $1 })
  }

  private func decode(_ o: [String: Any]) throws -> WidgetState {
    try JSONDecoder().decode(WidgetState.self, from: JSONSerialization.data(withJSONObject: o))
  }

  private func standing(_ more: [String: Any], waiting: Bool = false, trouble: WidgetTrouble? = nil) throws -> Standing {
    let s = try decode(Self.state("chess", more))
    return Standing(s.picture, in: s, waiting: waiting, trouble: trouble)
  }

  override func setUp() {
    shelf = WidgetShelf(dir: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    let c = URLSessionConfiguration.ephemeral
    c.protocolClasses = [WidgetStub.self]
    table = WidgetTable(api: WidgetAPI(api: API(site: site, config: c)), shelf: shelf)
    WidgetStub.seen = []
    serve()
  }

  override func tearDown() {
    try? FileManager.default.removeItem(at: shelf.dir)
    Vault(site: site).write(Credential.key, nil)
  }

  private func serve(_ slugs: [String] = ["chess", "reversi"]) {
    WidgetStub.answer = { path, body in
      if path == "/api/widgets" { return .json(200, ["v": 1, "games": slugs.map(Self.listing)]) }
      let slug = String(path.split(separator: "/").last!)
      guard slugs.contains(slug) else { return .json(404, ["error": "This game has no widget"]) }
      if body["cell"] == nil { return .json(200, Self.state(slug)) }
      return .json(200, Self.state(slug, ["token": "t2", "wait": 900, "before": Self.picture(["taps": [Int](), "up": 1])]))
    }
  }

  func testReadsAndKeepsTheServersAnswer() throws {
    let s = try decode(Self.state("chess", ["scores": [3, 5], "note": "Check!", "before": Self.picture(), "wait": 900]))
    XCTAssertEqual(s.picture.image.prefix(4), Data([0x89, 0x50, 0x4e, 0x47]))
    XCTAssertTrue(s.picture.takes(1))
    XCTAssertFalse(s.picture.takes(0))
    XCTAssertEqual(s.picture.label(1), "b")
    XCTAssertEqual(s.picture.label(9), "")
    XCTAssertEqual(s.pieces?.count, 2)
    shelf.write("chess", .init(state: s, turn: 3, trouble: .busy))
    XCTAssertEqual(shelf.read("chess")?.state, s)
    XCTAssertEqual(shelf.read("chess")?.trouble, .busy)
    XCTAssertNil(shelf.read("../chess"))
    XCTAssertThrowsError(try decode(Self.state("chess", ["rows": 500])))
    XCTAssertThrowsError(try decode(Self.state("chess", ["cols": 0])))
  }

  func testOpensTheGameInTheApp() {
    let g = WidgetGame(slug: "chess", name: "Chess", path: "/play/chess")
    XCTAssertEqual(Site.path(fromAppLink: g.link), "/play/chess")
    let odd = WidgetGame(slug: "x", name: "X", path: "https://example.com")
    XCTAssertEqual(Site.path(fromAppLink: odd.link), "/")
  }

  func testShowsWhoseTurnItIs() throws {
    let mine = try standing([:])
    XCTAssertEqual(mine.mine, .init(index: 0, score: nil, look: .active))
    XCTAssertEqual(mine.theirs, .init(index: 1, score: nil, look: .waiting))
    XCTAssertEqual(mine.middle, .name("Chess"))
    XCTAssertEqual(mine.spoken, "Chess. Your turn")
    XCTAssertFalse(mine.restart)

    let held = try standing(["holding": true, "status": "Choose where to move"])
    XCTAssertEqual(held.middle, .name("Chess"))
    XCTAssertEqual(held.spoken, "Chess. Choose where to move")

    let theirs = try standing(["up": 1, "scores": [12, 7], "note": "Check!"], waiting: true)
    XCTAssertEqual(theirs.mine, .init(index: 0, score: "12", look: .waiting))
    XCTAssertEqual(theirs.theirs, .init(index: 1, score: "7", look: .active))
    XCTAssertEqual(theirs.middle, .thinking)

    XCTAssertEqual(try standing(["note": "Check!"]).middle, .note("Check!"))
    XCTAssertEqual(try standing(["up": NSNull()]).middle, .note("No moves left"))
  }

  func testShowsHowItEnded() throws {
    let over: [String: Any] = ["over": true, "up": NSNull(), "taps": [Int]()]
    let won = try standing(over.merging(["won": true, "winner": 0, "status": "You won! · Checkmate"]) { $1 })
    XCTAssertEqual(won.mine.look, .winner)
    XCTAssertEqual(won.theirs?.look, .waiting)
    XCTAssertEqual(won.middle, .note("You won"))
    XCTAssertEqual(won.spoken, "Chess. You won! · Checkmate")
    XCTAssertTrue(won.restart)

    let lost = try standing(over.merging(["winner": 1, "status": "Computer won"]) { $1 })
    XCTAssertEqual(lost.theirs?.look, .winner)
    XCTAssertEqual(lost.middle, .note("Computer won"))

    let draw = try standing(over.merging(["status": "It's a draw · Stalemate"]) { $1 })
    XCTAssertEqual(draw.mine.look, .plain)
    XCTAssertEqual(draw.middle, .note("Draw"))

    let alone = try standing(over.merging(["pieces": ["iVBORw0KGgo="], "status": "Out of moves", "note": "Out of moves"]) { $1 })
    XCTAssertNil(alone.theirs)
    XCTAssertEqual(alone.middle, .note("Out of moves"))
  }

  func testReadsOlderServers() throws {
    let old: [String: Any] = ["pieces": NSNull(), "up": NSNull()]
    XCTAssertEqual(try standing(old).mine.look, .active)
    XCTAssertEqual(try standing(old).middle, .name("Chess"))
    XCTAssertEqual(try standing(old, waiting: true).theirs?.look, .active)
    XCTAssertEqual(try standing(old.merging(["status": "Check!"]) { $1 }).middle, .note("Check!"))
    XCTAssertEqual(try standing(old.merging(["status": "Your turn · 2 to 2"]) { $1 }).middle, .note("2 to 2"))
    XCTAssertEqual(try standing(old.merging(["over": true, "won": true, "status": "You won!"]) { $1 }).mine.look, .winner)
    XCTAssertEqual(try standing(old.merging(["over": true, "status": "Computer won"]) { $1 }).theirs?.look, .winner)
  }

  func testNamesTrouble() throws {
    XCTAssertEqual(WidgetTrouble(APIError(status: 0, message: "", cause: .notConnectedToInternet)), .offline)
    XCTAssertEqual(WidgetTrouble(APIError(status: 0, message: "", cause: .timedOut)), .unreachable)
    XCTAssertEqual(WidgetTrouble(APIError(status: 502, message: "")), .unreachable)
    XCTAssertEqual(WidgetTrouble(APIError(status: 429, message: "")), .busy)
    XCTAssertEqual(WidgetTrouble(APIError(status: 503, message: "")), .busy)
    XCTAssertEqual(WidgetTrouble(APIError(status: 422, message: "")), .stopped)
    XCTAssertEqual(WidgetTrouble(APIError(status: 400, message: "")), .stopped)
    XCTAssertEqual(WidgetTrouble(APIError(status: 404, message: "")), .empty)
    let off = try standing([:], trouble: .offline)
    XCTAssertEqual(off.middle, .trouble(.offline))
    XCTAssertFalse(off.restart)
    XCTAssertTrue(try standing([:], trouble: .stopped).restart)
  }

  func testPlaysWithoutTheSession() async throws {
    Vault(site: site).save(Credential(token: "secret", expires: .now.addingTimeInterval(600)), Credential.key)
    let start = try await table.show(nil)
    XCTAssertEqual(start.state.game.slug, "chess")
    await table.act("chess", turn: 0, cell: 1)
    let next = try await table.show(nil)
    XCTAssertEqual(next.turn, 1)
    XCTAssertNotNil(next.state.before)
    let later = try await table.show(nil)
    XCTAssertNil(later.state.before, "The player's move shows once")
    // A tap meant for the earlier board does nothing.
    await table.act("chess", turn: 0, cell: nil)
    XCTAssertEqual(shelf.read("chess")?.state.token, "t2")
    await table.act("chess", turn: 1, cell: nil)
    XCTAssertEqual(shelf.read("chess")?.state.token, "t1")
    XCTAssertFalse(WidgetStub.seen.isEmpty)
    XCTAssertTrue(WidgetStub.seen.allSatisfy { $0.value(forHTTPHeaderField: "Cookie") == nil })
  }

  func testStartsOneGameWhenAskedTwice() async throws {
    async let a = table.show("chess")
    async let b = table.show("chess")
    _ = try await (a, b)
    XCTAssertEqual(WidgetStub.seen.count, 1)
  }

  func testKeepsTheBoardThroughTrouble() async throws {
    WidgetStub.answer = { _, _ in .fail(.notConnectedToInternet) }
    do {
      _ = try await table.show(nil)
      XCTFail("No board without a connection")
    } catch { XCTAssertEqual(WidgetTrouble(error), .offline) }

    serve()
    _ = try await table.show(nil)
    WidgetStub.answer = { _, _ in .fail(.notConnectedToInternet) }
    let offline = try await table.games()
    XCTAssertEqual(offline.map(\.slug), ["chess", "reversi"])
    await table.act("chess", turn: 0, cell: 1)
    let kept = try await table.show(nil)
    XCTAssertEqual(kept.trouble, .offline)
    XCTAssertEqual(kept.turn, 0)

    var old = kept
    old.since = .now.addingTimeInterval(-120)
    shelf.write("chess", old)
    let forgotten = try await table.show(nil)
    XCTAssertNil(forgotten.trouble)

    WidgetStub.answer = { _, _ in .json(200, ["nonsense": true]) }
    await table.act("chess", turn: 0, cell: 1)
    XCTAssertEqual(shelf.read("chess")?.trouble, .unreachable)

    serve()
    await table.act("chess", turn: 0, cell: 1)
    XCTAssertNil(shelf.read("chess")?.trouble)
  }

  func testReplacesGamesNoLongerOffered() async throws {
    let other = try await table.show("gone")
    XCTAssertEqual(other.state.game.slug, "chess")
    serve(["reversi"])
    await table.act("chess", turn: 0, cell: 1)
    let next = try await table.show(nil)
    XCTAssertEqual(next.state.game.slug, "reversi")

    serve([])
    shelf.games = []
    shelf.first = nil
    do {
      _ = try await table.show(nil)
      XCTFail("Nothing on offer")
    } catch { XCTAssertEqual(WidgetTrouble(error), .empty) }
  }

  func testSampleFitsInMemory() throws {
    let s = try XCTUnwrap(WidgetState.sample)
    let board = try XCTUnwrap(WidgetArt.image(s.picture.image, most: 720)?.cgImage)
    XCTAssertLessThanOrEqual(max(board.width, board.height), 720)
    XCTAssertEqual(board.width * s.picture.rows, board.height * s.picture.cols)
    for p in s.pieces ?? [] {
      XCTAssertLessThanOrEqual(try XCTUnwrap(WidgetArt.image(p, most: 96)?.cgImage).width, 96)
    }
    XCTAssertNil(WidgetArt.image(Data([1, 2, 3]), most: 96))
  }

  /// Draws each state. With `ZOLVERY_SHOTS` the pictures are kept.
  @MainActor
  func testDrawsEveryState() throws {
    let s = try XCTUnwrap(WidgetState.sample)
    func with(_ change: (inout WidgetState) -> Void) -> WidgetState {
      var c = s
      change(&c)
      return c
    }
    func board(_ s: WidgetState, waiting: Bool = false, _ t: WidgetTrouble? = nil) -> AnyView {
      AnyView(WidgetBoard(state: s, waiting: waiting, trouble: t) { _, v in v })
    }
    let ended = with {
      $0.picture.over = true
      $0.picture.up = nil
      $0.picture.taps = []
    }
    func end(_ winner: Int?, _ status: String) -> WidgetState {
      var c = ended
      c.picture.winner = winner
      c.picture.won = winner == 0
      c.picture.status = status
      return c
    }
    let news = WidgetCue(
      entry: WidgetGame(
        slug: "_table_a", name: "Four in a Row with Sam", path: "/table/a", subtitle: "Your turn", strong: true))
    let views: [(String, AnyView)] = [
      ("turn", board(s)),
      ("news", AnyView(WidgetBoard(state: s, news: news) { _, v in v })),
      ("news-scores", AnyView(WidgetBoard(state: with { $0.picture.scores = [34, 28] }, news: news) { _, v in v })),
      ("waiting", board(with { $0.before = $0.picture; $0.before?.up = 1 }, waiting: true)),
      ("note", board(with { $0.picture.note = "Check!" })),
      ("scores", board(with { $0.picture.scores = [34, 28] })),
      ("won", board(end(0, "You won!"))),
      ("lost", board(end(1, "Computer won"))),
      ("draw", board(end(nil, "It's a draw"))),
      ("offline", board(s, .offline)),
      ("stopped", board(s, .stopped)),
      ("none-offline", AnyView(WidgetNotice(.offline))),
      ("none-busy", AnyView(WidgetNotice(.busy))),
      ("locked", AnyView(WidgetNotice.locked)),
    ]
    for (name, view) in views {
      // The smallest large widget, on an iPhone SE.
      let r = ImageRenderer(content: view.frame(width: 321, height: 324).background(.white))
      r.scale = 2
      let image = try XCTUnwrap(r.uiImage, name)
      if let dir = ProcessInfo.processInfo.environment["ZOLVERY_SHOTS"] {
        try image.pngData()?.write(to: URL(fileURLWithPath: "\(dir)/widget-\(name).png"))
      }
    }
  }

  /// Draws the cue under a real game at each size of the large widget.
  @MainActor
  func testDrawsTheCueAtEverySize() async throws {
    guard let given = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"], let origin = URL(string: given)
    else { throw XCTSkip("No server") }
    let real = WidgetTable(api: WidgetAPI(api: API(site: Site(origin: origin))), shelf: shelf)
    let games = try await real.games()
    let other = try XCTUnwrap(games.first { $0.slug == "four-in-a-row" } ?? games.last)
    let path = try XCTUnwrap(other.icon)
    let icon = await real.icons.load([path], patience: 8)[path]
    XCTAssertNotNil(icon)
    let cue = WidgetCue(
      entry: WidgetGame(
        slug: "_table_a", name: "\(other.name) with Sam", path: "/table/a", subtitle: "Your turn", strong: true),
      icon: icon)
    for g in games where ["chess", "reversi", "four-in-a-row"].contains(g.slug) {
      let s = try await real.show(g.slug).state
      for (w, h) in [(292.0, 311.0), (321, 324), (338, 354), (349, 365), (364, 382)] {
        let r = ImageRenderer(
          content: WidgetBoard(state: s, news: cue) { _, v in v }.frame(width: w, height: h).background(.white))
        r.scale = 3
        let image = try XCTUnwrap(r.uiImage)
        if let dir = ProcessInfo.processInfo.environment["ZOLVERY_SHOTS"] {
          try image.pngData()?.write(to: URL(fileURLWithPath: "\(dir)/cue-\(g.slug)-\(Int(w)).png"))
        }
      }
    }
  }

  /// Runs against the server `scripts/test.sh` starts.
  func testPlaysARealGame() async throws {
    guard let given = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"], let origin = URL(string: given)
    else { throw XCTSkip("No server") }
    let real = WidgetTable(api: WidgetAPI(api: API(site: Site(origin: origin))), shelf: shelf)
    let start = try await real.show(nil)
    let slug = start.state.game.slug
    XCTAssertEqual(start.state.picture.up, 0)
    XCTAssertEqual(start.state.pieces?.count, 2)
    XCTAssertEqual(Site.parts(start.state.game.path).first, "play")
    await real.act(slug, turn: 0, cell: try XCTUnwrap(start.state.picture.taps.first))
    let next = try await real.show(slug)
    XCTAssertNil(next.trouble)
    XCTAssertEqual(next.turn, 1)
  }
}
