import AuthenticationServices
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

  func testAcceptsTheCustomSignInDomain() {
    func issuer(_ s: String) -> Bool { Site.isIssuer(URL(string: s)!) }
    XCTAssertTrue(issuer("https://auth.zolvery.com/oauth2/authorize?client_id=x"))
    XCTAssertTrue(issuer("https://AUTH.zolvery.com/login"))
    for other in [
      "http://auth.zolvery.com/login", "https://evil.auth.zolvery.com/", "https://xauth.zolvery.com/",
      "https://auth.zolvery.com.evil.test/", "https://other.zolvery.com/",
      "https://auth.zolvery.com@evil.test/",
    ] {
      XCTAssertFalse(issuer(other), other)
    }
  }

  func testPages() {
    XCTAssertEqual(Site.table(inPath: "/t/abc"), "abc")
    XCTAssertEqual(Site.table(inPath: "/t/abc/x1"), "abc")
    XCTAssertEqual(Site.game(inPath: "/play/chess?mode=daily"), "chess")
    XCTAssertEqual(site.path(of: URL(string: "https://zolvery.com/table/a?turn=m.2")!), "/table/a?turn=m.2")
    XCTAssertEqual(site.path(of: URL(string: "https://zolvery.com")!), "/")
    XCTAssertFalse(Site.validPage("/\\evil.test"))
    XCTAssertFalse(Site.validPage("/api/session"))
    XCTAssertTrue(Site.validPicture("/preview/icon/a-b.png"))
    XCTAssertFalse(Site.validPicture("/preview/../api/session"))
    let out = URL(string: "https://example.com/a?b=c&d=e")!
    XCTAssertEqual(Site.outside(fromAppLink: Site.outsideLink(out)), out)
    XCTAssertNil(Site.outside(fromAppLink: Site.outsideLink(URL(string: "tel:123")!)))
  }

  func testNotifications() {
    let info: [AnyHashable: Any] = ["zolvery": ["kind": "turn", "table": "abc", "path": "/table/abc?turn=m.2"]]
    XCTAssertEqual(Push.table(in: info), "abc")
    XCTAssertEqual(Push.path(in: info), "/table/abc?turn=m.2")
    XCTAssertEqual(Push.path(in: ["zolvery": ["table": "abc", "path": "//evil.test"]]), "/table/abc")
    XCTAssertNil(Push.path(in: ["aps": [:]]))
  }
}

let tableJSON = #"{"id":"abc","game":"chess","title":"Chess","rev":1798667364580,"status":"playing","seated":true,"myTurn":false,"invite":false,"players":[{"id":"a","name":"Ada"},{"id":"b","name":"Bo"}],"match":{"id":"match12345","seq":7},"caption":"Chess","subcaption":"Bo's move","summary":"Ada played Chess"}"#

final class BridgeTests: XCTestCase {
  let site = Site(origin: URL(string: "https://zolvery.com")!)

  func call(_ name: String, _ args: String = "{}", _ s: Surface = .app) -> Result<Call, BridgeError> {
    Bridge.parse(#"{"v":2,"call":"\#(name)","args":\#(args)}"#, site: site, surface: s)
  }

  func testCalls() throws {
    XCTAssertEqual(call("hello", #"{"versions":[2],"surface":"app"}"#), .success(.hello(versions: [2])))
    XCTAssertEqual(
      call("route", #"{"path":"/play/chess","title":"Chess","canGoBack":true}"#),
      .success(.route(path: "/play/chess", title: "Chess", canGoBack: true)))
    XCTAssertEqual(call("ready", #"{"path":"/"}"#), .success(.ready(path: "/")))
    XCTAssertEqual(
      call("sessionChanged", #"{"id":null,"name":"Guest","guest":false}"#),
      .success(.session(Actor(id: nil, name: "Guest", guest: false))))
    XCTAssertEqual(
      call("share", #"{"url":"https://zolvery.com/t/abc","title":"Chess","table":"abc"}"#, .chat),
      .success(.share(Sharing(url: site.url("/t/abc"), title: "Chess", table: "abc"))))
    XCTAssertEqual(call("close"), .success(.close))
    XCTAssertEqual(call("expand", "{}", .chat), .success(.expand))
    XCTAssertEqual(call("openApp", #"{"path":"/signin"}"#, .chat), .success(.openApp("/signin")))
    XCTAssertEqual(call("badge", #"{"count":3}"#), .success(.badge(3)))
    XCTAssertEqual(call("seen", #"{"table":"abc"}"#), .success(.seen("abc")))
    XCTAssertEqual(call("haptic", #"{"kind":"tap"}"#), .success(.haptic(.tap)))
    XCTAssertEqual(call("orientation", #"{"turns":true}"#), .success(.orientation(turns: true)))
    XCTAssertEqual(call("enablePush"), .success(.enablePush))
    XCTAssertEqual(
      call("unavailable", #"{"reason":"notInApp","message":"No"}"#),
      .success(.unavailable(.notInApp, message: "No")))
    guard case .success(.turnDone(.move, let t)) = call(
      "turnDone", #"{"reason":"move","table":\#(tableJSON)}"#, .chat)
    else { return XCTFail("no turn") }
    let b = Bubble(t)
    XCTAssertEqual(b.path, "/table/abc?turn=match123.7")
    XCTAssertEqual(b.subcaption, "Bo's move")
    XCTAssertEqual(t.line, "Bo's move")
  }

  func testRefuses() {
    XCTAssertEqual(Bridge.parse("nonsense", site: site, surface: .app), .failure(.invalid))
    XCTAssertEqual(
      Bridge.parse(String(repeating: " ", count: 40_000), site: site, surface: .app), .failure(.invalid))
    XCTAssertEqual(call("other"), .failure(.unsupported))
    XCTAssertEqual(call("expand"), .failure(.unsupported), "chat only")
    XCTAssertEqual(call("enablePush", "{}", .chat), .failure(.unsupported), "app only")
    XCTAssertEqual(call("openApp", #"{"path":"https://evil.test"}"#), .failure(.invalid))
    XCTAssertEqual(call("share", #"{"url":"https://evil.test/","title":""}"#), .failure(.invalid))
    XCTAssertEqual(call("openOutside", #"{"url":"javascript:alert(1)"}"#), .failure(.invalid))
    XCTAssertEqual(call("orientation"), .failure(.invalid))
    XCTAssertEqual(call("badge", #"{"count":-1}"#), .failure(.invalid))
    let bad = tableJSON.replacingOccurrences(of: #""abc""#, with: #""../x""#)
    XCTAssertEqual(call("table", #"{"table":\#(bad)}"#, .chat), .failure(.invalid))
    XCTAssertEqual(
      call("turnDone", #"{"reason":"why","table":\#(tableJSON)}"#, .chat), .failure(.invalid))
  }

  func testReplies() {
    XCTAssertEqual(Bridge.reply(.success([:])), #"{"ok":true,"result":{}}"#)
    XCTAssertEqual(Bridge.reply(.failure(.invalid)), #"{"error":"invalid","ok":false}"#)
    XCTAssertEqual(Bridge.event("resume"), #"{"data":{},"event":"resume","v":2}"#)
    XCTAssertTrue(Bridge.setup(site, .chat).contains(#""origin":"https://zolvery.com""#))
  }

  func testInviteBubble() throws {
    let json = tableJSON.replacingOccurrences(of: #"{"id":"match12345","seq":7}"#, with: "null")
      .replacingOccurrences(of: #""invite":false"#, with: #""invite":true"#)
    let t = try JSONDecoder().decode(ChatTable.self, from: Data(json.utf8))
    XCTAssertEqual(Bubble(t).path, "/table/abc")
    XCTAssertEqual(t.line, "Waiting for someone to join")
  }
}

final class CatalogTests: XCTestCase {
  func testCatalog() throws {
    let json = #"""
      {"v":1,"terms":5,"extra":true,"pages":{"support":"/help","terms":"https://evil.test"},
      "categories":[{"id":"board","name":"Board"}],
      "games":[
      {"slug":"chess","name":"Chess","description":"The classic.","category":"board","length":"long",
       "icon":null,"cover":null,"path":"/play/chess","quick":"/play/chess?mode=local","invite":null,
       "seats":{"min":2,"max":2},"daily":false,"realtime":false,"featured":true,
       "chat":{"players":2,"sizes":[2],"firstMove":true,"start":"/chat/chess"}},
      {"slug":"broken"},
      {"slug":"evil","name":"Evil","path":"https://evil.test"},
      {"slug":"hearts","name":"Hearts","category":null,"length":null,"path":"/play/hearts",
       "seats":{"min":3,"max":5},"daily":true,
       "chat":{"players":4,"sizes":[3,4,5],"start":"/chat/hearts"}},
      {"slug":"sudoku","name":"Sudoku","path":"/play/sudoku","seats":{"min":1,"max":1}}]}
      """#
    let c = try JSONDecoder().decode(Catalog.self, from: Data(json.utf8))
    XCTAssertEqual(c.games.map(\.slug), ["chess", "hearts", "sudoku"])
    XCTAssertEqual(c.pages.support, "/help")
    XCTAssertEqual(c.pages.terms, "/terms")
    XCTAssertEqual(c.shelves.map { $0.games.map(\.slug) }, [["chess", "hearts"]])
    let hearts = try XCTUnwrap(c.game("hearts"))
    XCTAssertEqual(hearts.chat?.size(for: 3), 3)
    XCTAssertEqual(hearts.chat?.size(for: 9), 4)
    XCTAssertEqual(hearts.chat?.start(players: 3), "/chat/hearts?players=3")
    XCTAssertEqual(hearts.facts, "3–5 players")
    XCTAssertEqual(hearts.dailyPath, "/play/hearts?mode=daily")
    XCTAssertEqual(c.game("chess")?.facts, "2 players · Over 20 min")
    XCTAssertEqual(c.games.filter { $0.matches("classic CHESS") }.count, 1)
    XCTAssertEqual(c.name("naval-battle"), "Naval Battle")
  }

  func testShelves() throws {
    func game(_ slug: String, _ more: String = "") -> String {
      #"{"slug":"\#(slug)","name":"\#(slug)","path":"/play/\#(slug)",\#(more)"chat":{"players":2,"sizes":[2],"start":"/chat/\#(slug)"}}"#
    }
    let games = [game("go", #""favorite":true,"#), game("chess"), game("hex")].joined(separator: ",")
    let json = #"{"v":1,"terms":5,"games":[\#(games)],"#
      + #""sections":[{"id":"favorites","title":"Favorites","games":["go"]},{"id":"recent","title":"Recently played","games":["gone"]},"#
      + #"{"id":7},{"id":"popular","title":"Most popular","games":["hex","go","chess"]}]}"#
    let c = try JSONDecoder().decode(Catalog.self, from: Data(json.utf8))
    XCTAssertEqual(c.shelves.map(\.title), ["Favorites", "Most popular"])
    XCTAssertEqual(c.shelves.map { $0.games.map(\.slug) }, [["go"], ["hex", "chess"]])
    XCTAssertEqual(c.games.filter { $0.favorite == true }.map(\.slug), ["go"])
  }

  func testActor() throws {
    func actor(_ json: String) throws -> Actor {
      try JSONDecoder().decode(Actor.self, from: Data(json.utf8))
    }
    XCTAssertTrue(try actor(#"{"id":"g1","name":"Jo","guest":{"until":1798667364580}}"#).guest)
    XCTAssertTrue(try actor(#"{"id":"p1","name":"Ada","maker":false}"#).hasAccount)
    XCTAssertNil(try actor(#"{"id":null,"name":"Guest"}"#).id)
  }

  func testPush() throws {
    let s = try JSONDecoder().decode(
      PushSettings.self, from: Data(#"{"key":"k","on":false,"transports":["web","apns"]}"#.utf8))
    XCTAssertTrue(s.available)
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

@MainActor
private struct FixedAge: AgeSource {
  var on = true
  var answer: Age.Answer
  func applies() async -> Bool { on }
  func ask(in host: UIViewController?) async -> Age.Answer { answer }
}

@MainActor
final class AgeTests: XCTestCase {
  let vault = Vault(site: Site(origin: URL(string: "https://age.test")!))

  private func check(_ s: Age.Place, _ source: FixedAge?) async -> Age.State {
    let gate = AgeGate(s, vault: vault, source: source)
    await gate.run()
    return gate.state
  }

  func testRanges() {
    XCTAssertTrue(Age.tooYoung(lower: nil))
    XCTAssertTrue(Age.tooYoung(lower: 9))
    XCTAssertFalse(Age.tooYoung(lower: 13))
    XCTAssertFalse(Age.tooYoung(lower: 16))
    XCTAssertEqual(Age.judge(.declined), .passed)
  }

  func testGate() async {
    vault.write(Age.fallback, nil)
    let gate = AgeGate(.app, vault: vault, source: FixedAge(answer: .range(lower: 18)))
    var through = 0
    gate.passed = { through += 1 }
    XCTAssertFalse(gate.open)
    await gate.run()
    await gate.run()
    XCTAssertTrue(gate.open)
    XCTAssertEqual(through, 1)
    XCTAssertNil(vault.read(Age.fallback), "Nothing about age is kept")

    let old = await check(.app, nil)
    XCTAssertEqual(old, .passed)
    let elsewhere = await check(.app, FixedAge(on: false, answer: .failed))
    XCTAssertEqual(elsewhere, .passed)
    let young = await check(.chat, FixedAge(answer: .range(lower: nil)))
    XCTAssertEqual(young, .tooYoung)
    let failed = await check(.app, FixedAge(answer: .failed))
    XCTAssertEqual(failed, .failed)
  }

  func testChatFallsBackToTheApp() async {
    vault.write(Age.fallback, nil)
    let broken = FixedAge(answer: .failed)
    let first = await check(.chat, broken)
    XCTAssertEqual(first, .needsApp)
    _ = await check(.app, FixedAge(answer: .range(lower: 13)))
    let second = await check(.chat, broken)
    XCTAssertEqual(second, .passed)
    _ = await check(.app, FixedAge(answer: .range(lower: nil)))
    let third = await check(.chat, broken)
    XCTAssertEqual(third, .needsApp)
    vault.write(Age.fallback, nil)
  }

  func testWidgetWaitsForTheApp() async {
    vault.write(Age.fallback, nil)
    // A widget never asks, even where an answer would be ready.
    let adult = FixedAge(answer: .range(lower: 18))
    let silent = FixedAge(on: false, answer: .failed)
    let free = await check(.widget, silent)
    XCTAssertEqual(free, .passed)
    XCTAssertNil(vault.read(Age.fallback))

    let first = await check(.widget, adult)
    XCTAssertEqual(first, .needsApp)
    let unsure = await check(.widget, silent)
    XCTAssertEqual(unsure, .needsApp, "What the app found still holds")

    let app = AgeGate(.app, vault: vault, source: adult)
    var told = 0
    app.changed = { told += 1 }
    await app.run()
    XCTAssertEqual(told, 1)
    let second = await check(.widget, adult)
    XCTAssertEqual(second, .passed)

    _ = await check(.app, FixedAge(answer: .range(lower: nil)))
    let third = await check(.widget, silent)
    XCTAssertEqual(third, .needsApp)

    // Once the check no longer applies, the app forgets it.
    _ = await check(.app, silent)
    XCTAssertNil(vault.read(Age.fallback))
  }

  func testAppAnswersForAnInstalledWidget() async {
    vault.write(Age.fallback, nil)
    let young = AgeGate(.app, vault: vault, source: FixedAge(answer: .range(lower: nil)))
    young.awaited = { true }
    await young.run()
    let held = await check(.widget, FixedAge(on: false, answer: .failed))
    XCTAssertEqual(held, .needsApp)

    vault.write(Age.fallback, nil)
    let app = AgeGate(.app, vault: vault, source: FixedAge(answer: .range(lower: 18)))
    app.awaited = { true }
    await app.run()
    let open = await check(.widget, FixedAge(answer: .failed))
    XCTAssertEqual(open, .passed)

    // A widget added while the app was already running.
    vault.write(Age.fallback, nil)
    let running = AgeGate(.app, vault: vault, source: FixedAge(answer: .range(lower: 18)))
    await running.run()
    _ = await check(.widget, FixedAge(answer: .failed))
    running.answerWaiting()
    XCTAssertEqual(vault.read(Age.fallback), Age.done)
    vault.write(Age.fallback, nil)
  }
}

@MainActor
final class InstallTests: XCTestCase {
  func testCall() {
    let site = Site(origin: URL(string: "https://zolvery.com")!)
    for s in [Surface.app, .chat] {
      XCTAssertEqual(
        Bridge.parse(#"{"v":2,"call":"appTransaction","args":{}}"#, site: site, surface: s),
        .success(.appTransaction))
    }
    XCTAssertEqual(Bridge.reply(.success(["jws": NSNull()])), #"{"ok":true,"result":{"jws":null}}"#)
  }

  func testAnswers() {
    for s in [400, 404, 405, 413, 415] { XCTAssertTrue(Install.settles(s)) }
    for s in [0, 401, 429, 500, 503] { XCTAssertFalse(Install.settles(s)) }
  }

  func testChatBorrowsTheAppsCopy() async {
    let site = Site(origin: URL(string: "https://install.test")!)
    let app = API(site: site)
    let chat = API(site: site, surface: .chat)
    app.vault.write(Install.key, nil)
    let none = await Install { nil }.jws(chat)
    XCTAssertNil(none)
    let own = await Install { "a.b.c" }.jws(app)
    XCTAssertEqual(own, "a.b.c")
    let lent = await Install { nil }.jws(chat)
    XCTAssertEqual(lent, "a.b.c")
    app.vault.write(Install.key, nil)
  }
}

final class HandoffTests: XCTestCase {
  let site = Site(origin: URL(string: "https://zolvery.com")!)
  let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"

  func testSignInPagesStayOutOfSafari() {
    for s in ["https://appleid.apple.com/auth/authorize?state=1", "https://accounts.google.com/o/oauth2"] {
      let url = URL(string: s)!
      XCTAssertTrue(Site.isProvider(url))
      XCTAssertFalse(Site.isOutside(url))
      XCTAssertNil(Site.outside(fromAppLink: Site.outsideLink(url)))
    }
    XCTAssertTrue(Site.isOutside(URL(string: "https://www.apple.com/")!))
    XCTAssertTrue(Site.isUnfinished("/signin?done=partial"))
    XCTAssertFalse(Site.isUnfinished("/signin?done=deleted"))
  }

  func testStart() throws {
    XCTAssertEqual(Handoff.challenge(verifier), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    let v = try XCTUnwrap(Handoff.verifier())
    XCTAssertEqual(v.count, 43)
    XCTAssertNotEqual(v, Handoff.verifier())
    let url = URL(string: "https://zolvery.com/api/auth/handoff?ticket=a%2Bb")!
    XCTAssertTrue(Handoff.isStart(url, site: site))
    XCTAssertFalse(Handoff.isStart(URL(string: "https://evil.test/api/auth/handoff")!, site: site))
    XCTAssertFalse(
      Handoff.isStart(URL(string: "https://zolvery.com/api/auth/handoff/finish")!, site: site))
    XCTAssertEqual(
      Handoff.start(url, verifier: verifier)?.absoluteString,
      "https://zolvery.com/api/auth/handoff?ticket=a%2Bb&challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    )
  }

  func testFinish() {
    func end(_ s: String) -> String? { Handoff.finish(URL(string: s), error: nil, verifier: "v") }
    XCTAssertEqual(
      end("app.aprovan.zolvery://signin?code=\(verifier)"),
      "/api/auth/handoff/finish?code=\(verifier)&verifier=v")
    for bad in [
      "app.aprovan.zolvery://signin?error=x", "app.aprovan.zolvery://signin?code=short",
      "app.aprovan.zolvery://other?code=\(verifier)", "zolvery://signin?code=\(verifier)",
      "app.aprovan.zolvery://signin?code=\(verifier.dropLast())%26",
    ] { XCTAssertEqual(end(bad), Handoff.expired, bad) }
    let cancelled = ASWebAuthenticationSessionError(.canceledLogin)
    XCTAssertNil(Handoff.finish(nil, error: cancelled, verifier: "v"))
    XCTAssertEqual(
      Handoff.finish(nil, error: URLError(.notConnectedToInternet), verifier: "v"), Handoff.failed)
  }
}
