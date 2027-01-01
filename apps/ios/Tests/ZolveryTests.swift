import WebKit
import XCTest

@testable import Zolvery

final class SiteTests: XCTestCase {
  let site = Site(origin: URL(string: "https://zolvery.com")!)

  func testLinks() {
    XCTAssertEqual(site.name, "https://zolvery.com")
    XCTAssertEqual(site.cookieName, "__Host-zolvery_session")
    XCTAssertEqual(site.table(in: URL(string: "https://zolvery.com/table/aB_-1?turn=x.3")!), "aB_-1")
    XCTAssertNil(site.table(in: URL(string: "https://evil.test/table/abc")!))
    XCTAssertNil(site.table(in: URL(string: "http://zolvery.com/table/abc")!))
    XCTAssertNil(site.table(in: URL(string: "https://zolvery.com:444/table/abc")!))
    XCTAssertNil(site.table(in: URL(string: "https://zolvery.com/table/abc/more")!))
    XCTAssertNil(Site.table(inPath: "/table/a.b"))
    XCTAssertEqual(site.url("//evil.test/x"), site.origin)
    XCTAssertEqual(site.url("@evil.test"), site.origin)
    XCTAssertTrue(site.owns(scheme: "https", host: "zolvery.com", port: 0))
  }

  func testLocal() {
    let local = Site(origin: URL(string: "http://127.0.0.1:3799")!)
    XCTAssertEqual(local.name, "http://127.0.0.1:3799")
    XCTAssertEqual(local.cookieName, "zolvery_session")
    XCTAssertTrue(local.owns(URL(string: "http://127.0.0.1:3799/x")!))
    XCTAssertFalse(local.owns(URL(string: "http://127.0.0.1:80/x")!))
  }

  func testAppLinks() {
    let p = Site.signIn(next: "/play/chess?mode=online")
    XCTAssertEqual(p, "/signin?next=/play/chess%3Fmode%3Donline")
    XCTAssertEqual(Site.path(fromAppLink: Site.appLink(p)), p)
    XCTAssertNil(Site.path(fromAppLink: Site.appLink("//evil.test")))
    XCTAssertNil(Site.path(fromAppLink: Site.appLink("/api/auth/signin")))
    XCTAssertTrue(Site.isIssuer(URL(string: "https://z.auth.us-east-2.amazoncognito.com/login")!))
    XCTAssertFalse(Site.isIssuer(URL(string: "https://amazoncognito.com.evil.test/")!))
  }
}

final class BridgeTests: XCTestCase {
  func testEvents() {
    XCTAssertEqual(BridgeEvent(#"{"v":1,"type":"route","path":"/table/a"}"#), .route("/table/a"))
    XCTAssertEqual(
      BridgeEvent(#"{"v":1,"type":"session","id":null,"name":"Guest"}"#),
      .session(id: nil, name: "Guest"))
    let t = BridgeEvent(
      #"{"v":1,"type":"table","action":null,"table":{"id":"abc","game":"chess","rev":1798667364580,"status":"playing","players":[{"id":"p","name":"Ada","ready":false}],"match":{"id":"m-1","seq":2,"me":0,"turn":[1],"seats":[{"name":"Ada","bot":false},{"name":"Bo","bot":false}],"winners":null,"botting":false}}}"#
    )
    guard case .table(let table, let action)? = t else { return XCTFail("no table") }
    XCTAssertNil(action)
    XCTAssertEqual(table.match?.seq, 2)
    XCTAssertEqual(Site.path(table: "abc", match: table.match), "/table/abc?turn=m-1.2")
  }

  func testRefuses() {
    XCTAssertEqual(
      BridgeEvent(#"{"v":1,"type":"orientation","turns":true}"#), .orientation(turns: true))
    XCTAssertNil(BridgeEvent(#"{"v":1,"type":"orientation"}"#))
    XCTAssertNil(BridgeEvent("nonsense"))
    XCTAssertNil(BridgeEvent(#"{"v":2,"type":"auth"}"#))
    XCTAssertNil(BridgeEvent(#"{"v":1,"type":"other"}"#))
    XCTAssertNil(BridgeEvent(#"{"v":1,"type":"route","path":"https://evil.test"}"#))
    XCTAssertNil(
      BridgeEvent(
        #"{"v":1,"type":"table","table":{"id":"../x","game":"chess","rev":1,"status":"waiting","players":[]}}"#
      ))
  }

  func testServerTable() throws {
    let json = #"{"id":"abc","game":"chess","rev":5,"status":"over","players":[{"id":"p","ready":false,"name":"Ada","here":false}],"match":{"id":"m","observation":{"state":{"x":1},"me":null,"seats":[{"seat":0,"name":"Ada","bot":false,"local":false}],"turn":[],"result":{"winners":[0]},"seq":9}}}"#
    let t = try JSONDecoder().decode(ServerTable.self, from: Data(json.utf8)).state
    XCTAssertEqual(t.match?.winners, [0])
    XCTAssertNil(t.match?.me)
    XCTAssertNil(t.match?.coop)
    let quit = json.replacingOccurrences(
      of: #"{"winners":[0]}"#, with: #"{"winners":[],"coop":"lost","forfeit":0}"#)
    let q = try JSONDecoder().decode(ServerTable.self, from: Data(quit.utf8)).state
    XCTAssertEqual(q.match?.coop, "early")
    XCTAssertFalse(t.isAhead)
    let early = #"{"id":"abc","game":"chess","rev":5,"status":"playing","players":[{"id":"p","ready":false,"name":"Ada"}],"invitation":{"players":2,"open":[1]},"match":{"id":"m","observation":{"me":0,"seats":[{"name":"Ada","bot":false},{"name":"Opponent","bot":false}],"turn":[0],"result":null,"seq":0}}}"#
    XCTAssertTrue(try JSONDecoder().decode(ServerTable.self, from: Data(early.utf8)).state.isAhead)
  }

  func testActor() throws {
    func actor(_ json: String) throws -> Actor {
      try JSONDecoder().decode(Actor.self, from: Data(json.utf8))
    }
    XCTAssertTrue(try actor(#"{"id":"g1","name":"Jo","guest":{"until":1798667364580}}"#).guest)
    XCTAssertFalse(try actor(#"{"id":"p1","name":"Ada","maker":false}"#).guest)
    XCTAssertNil(try actor(#"{"id":null,"name":"Guest"}"#).id)
  }
}

final class TurnsTests: XCTestCase {
  func match(_ seq: Int, turn: [Int], winners: [Int]? = nil, bot: Bool = false) -> MatchState {
    MatchState(
      id: "match12345", seq: seq, me: 0, turn: turn,
      seats: [.init(name: "Ada", bot: false), .init(name: "Bo", bot: bot)], winners: winners,
      botting: false)
  }

  func table(_ rev: Int, _ m: MatchState?, ready: Bool = false) -> TableState {
    TableState(
      id: "t1", game: "four-in-a-row", rev: rev,
      status: m == nil ? "waiting" : m!.over ? "over" : "playing",
      players: [.init(id: "a", name: "Ada", ready: ready), .init(id: "b", name: "Bo", ready: false)],
      match: m)
  }

  func testSendsWhenTheTurnPasses() {
    var t = Turns(table: table(1, match(0, turn: [0])), me: "a")
    XCTAssertEqual(t.status, "Your turn")
    XCTAssertFalse(t.moved(match(1, turn: [0])), "a chained move keeps the turn")
    XCTAssertTrue(t.moved(match(2, turn: [1])))
    XCTAssertFalse(t.take(table(2, match(2, turn: [1])), action: nil), "sends once")
    XCTAssertFalse(t.take(table(3, match(3, turn: [0])), action: nil), "the other's move")
    XCTAssertFalse(t.take(table(2, match(2, turn: [1])), action: nil))
    XCTAssertEqual(t.table?.rev, 3)
  }

  func testSocketFirst() {
    var t = Turns(table: table(1, match(0, turn: [0])), me: "a")
    XCTAssertFalse(t.take(table(2, match(1, turn: [1])), action: nil))
    XCTAssertTrue(t.moved(match(1, turn: [1])))
  }

  func testSocketBeforeAction() {
    let over = match(4, turn: [], winners: [0])
    var t = Turns(table: table(1, over), me: "a")
    XCTAssertFalse(t.take(table(3, over, ready: true), action: nil))
    XCTAssertTrue(t.take(table(2, over, ready: true), action: "rematch"))
    XCTAssertEqual(t.table?.rev, 3)
    XCTAssertEqual(t.status, "Rematch requested")
  }

  func testStaleTableKeepsMove() {
    var t = Turns(table: table(1, match(0, turn: [0])), me: "a")
    _ = t.moved(match(1, turn: [1]))
    _ = t.take(table(2, match(0, turn: [0])), action: nil)
    XCTAssertEqual(t.table?.match?.seq, 1)
  }

  func testBotsStayQuiet() {
    var t = Turns(table: table(1, match(0, turn: [0], bot: true)), me: "a")
    XCTAssertFalse(t.canSend)
    XCTAssertFalse(t.moved(match(1, turn: [], winners: [0], bot: true)))
  }

  func testWords() {
    var t = Turns(table: table(1, nil), me: "a")
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Ada invited you")
    XCTAssertEqual(t.bubble(game: "Chess")?.path, "/table/t1")
    XCTAssertEqual(t.sendLabel, "Send invite")
    t = Turns(table: table(1, match(3, turn: [1])), me: "a")
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Bo's move")
    XCTAssertEqual(t.bubble(game: "Chess")?.path, "/table/t1?turn=match123.3")
    XCTAssertTrue(t.moved(match(4, turn: [], winners: [0])))
    XCTAssertEqual(t.status, "You won")
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Ada won")
    XCTAssertTrue(t.take(table(5, match(4, turn: [], winners: [0]), ready: true), action: "rematch"))
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Ada wants a rematch")
  }

  func testWordsTogether() {
    var over = match(4, turn: [], winners: [0, 1])
    over.coop = "won"
    var t = Turns(table: table(1, over), me: "a")
    XCTAssertEqual(t.status, "You won together")
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Won together")
    XCTAssertEqual(t.bubble(game: "Chess")?.summary, "Everyone won Chess together")
    XCTAssertTrue(t.take(table(2, over, ready: true), action: "rematch"))
    XCTAssertEqual(t.status, "Asked to play again")
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Ada wants to play again")
    over.winners = []
    over.coop = "lost"
    XCTAssertEqual(Turns(table: table(1, over), me: "a").status, "You lost together")
    over.coop = "early"
    XCTAssertEqual(Turns(table: table(1, over), me: "a").status, "Game ended early")
  }

  func testFirstMoveInvites() {
    var early = table(1, match(0, turn: [0]))
    early.players.removeLast()
    early.ahead = true
    var t = Turns(table: early, me: "a")
    XCTAssertEqual(t.status, "Make the first move")
    XCTAssertEqual(t.sendLabel, "Send invite")
    XCTAssertTrue(t.canSend)
    XCTAssertEqual(t.bubble(game: "Chess")?.path, "/table/t1")
    XCTAssertTrue(t.moved(match(1, turn: [1])))
    XCTAssertEqual(t.status, "Waiting for them to join")
    XCTAssertEqual(t.bubble(game: "Chess")?.subcaption, "Ada invited you")
    XCTAssertEqual(t.bubble(game: "Chess")?.path, "/table/t1?turn=match123.1")

    var seen = early
    seen.match?.me = nil
    let guest = Turns(table: seen, me: "b")
    XCTAssertEqual(guest.status, "Accept to play")
    XCTAssertFalse(guest.canSend)

    XCTAssertFalse(t.take(table(2, match(2, turn: [0])), action: nil))
    XCTAssertEqual(t.status, "Your turn")
    XCTAssertEqual(t.sendLabel, "Send move")
  }

  func testEveryGameHasAnIcon() {
    for g in ChatGame.all { XCTAssertNotNil(GameIcon.image(g.id), g.id) }
    XCTAssertNotNil(Bundle.main.url(forResource: "bridge", withExtension: "js"))
  }
}

@MainActor
final class SessionTests: XCTestCase {
  func testSharesBothWays() async throws {
    for origin in ["https://sync.test", "http://127.0.0.1:3999"] {
      let site = Site(origin: URL(string: origin)!)
      let vault = Vault(site: site)
      vault.write(Credential.key, nil)
      let a = WKWebsiteDataStore.nonPersistent()
      let b = WKWebsiteDataStore.nonPersistent()
      let app = SessionSync(site: site, store: a.httpCookieStore)
      let chat = SessionSync(site: site, store: b.httpCookieStore)
      await app.sync()
      await chat.sync()

      let c = Credential(token: "one", expires: Date().addingTimeInterval(3600))
      let cookie = try XCTUnwrap(c.cookie(for: site))
      await a.httpCookieStore.setCookie(cookie)
      await app.sync()
      XCTAssertEqual(Credential.current(in: vault)?.token, "one", origin)

      await chat.sync()
      let got = await b.httpCookieStore.allCookies()
      XCTAssertEqual(got.first?.value, "one", origin)
      XCTAssertEqual(got.first?.isHTTPOnly, true)

      // Signing out on one side clears the other.
      let held = try XCTUnwrap(got.first)
      await b.httpCookieStore.deleteCookie(held)
      await chat.sync()
      XCTAssertNil(Credential.current(in: vault))
      await app.sync()
      let left = await a.httpCookieStore.allCookies()
      XCTAssertTrue(left.isEmpty)
      app.stop()
      chat.stop()
    }
  }
}
