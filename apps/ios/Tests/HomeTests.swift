import WebKit
import XCTest

@testable import Zolvery

@MainActor
final class HomeTests: XCTestCase {
  // Nothing listens here, so a real load fails.
  let site = Site(origin: URL(string: "http://127.0.0.1:4799")!)
  let ada = Actor(id: "p1", name: "Ada", guest: false)
  let nobody = Actor(id: nil, name: "Guest", guest: false)
  var homes: [Home] = []

  override func tearDown() async throws {
    for h in homes { h.host.close() }
    homes = []
  }

  func testCatalogPaths() {
    for p in ["/", "/?all=1", "/?q=chess", "/?favorites=1", "/#top", "/browse", "/browse/board?sort=az"] {
      XCTAssertTrue(Site.isCatalog(p), p)
    }
    for p in ["/play/chess", "/table/a", "/tables", "/browser", "/browse/a/b", "//evil.test", "/api/x", ""] {
      XCTAssertFalse(Site.isCatalog(p), p)
    }
  }

  func testOnlyTheRootIsMarked() {
    XCTAssertTrue(Bridge.setup(site, .app, root: true).contains(#""root":true"#))
    XCTAssertFalse(Bridge.setup(site, .app).contains("root"))
    XCTAssertFalse(Bridge.setup(site, .chat, root: true).contains("root"))
    let call = #"{"v":2,"call":"refreshed","args":{}}"#
    XCTAssertEqual(Bridge.parse(call, site: site, surface: .app, root: true), .success(.refreshed))
    XCTAssertEqual(Bridge.parse(call, site: site, surface: .app), .failure(.unsupported))
    let can = Bridge.capabilities(.app, root: true)
    XCTAssertTrue(can.contains("openApp"))
    XCTAssertFalse(can.contains("listen"))
  }

  func testOnlyInternalBuildsNameTheirChannel() {
    XCTAssertNil(Build.channel)
    XCTAssertEqual(Build.mark(.app), "")
    XCTAssertEqual(Build.mark(.app, channel: "internal"), " ZolveryChannel/internal")
    XCTAssertEqual(Build.mark(.app, channel: "store"), "")
    XCTAssertEqual(Build.mark(.chat, channel: "internal"), "")
  }

  func testExits() {
    func exit(_ p: String) -> Exit { Exit(p, turns: "/tables") }
    XCTAssertEqual(exit("/tables"), .turns)
    XCTAssertEqual(exit("/signin?next=/"), .push(.games, "/signin?next=/"))
    XCTAssertEqual(exit("/account"), .push(.you, "/account"))
    for p in ["/play/chess", "/table/a", "/t/a", "/support", "/terms", "/privacy", "/friends", "/find-players"] {
      XCTAssertEqual(exit(p), .push(.games, p))
    }
    XCTAssertEqual(exit("/browse/board"), .catalog("/browse/board"))
  }

  func testArrivals() {
    func go(_ start: String, _ path: String, _ who: Actor?) -> Arrival {
      Arrival(start: start, path: path, actor: who, turns: "/tables")
    }
    XCTAssertEqual(go("/play/chess", "/table/a", ada), .stay)
    XCTAssertEqual(go("/play/chess", "/browse/capture", nil), .catalog("/browse/capture"))
    XCTAssertEqual(go("/play/chess", "/?like=chess", ada), .catalog("/?like=chess"))
    XCTAssertEqual(go("/table/a", "/", ada), .catalog("/"))
    XCTAssertEqual(go("/table/a", "/tables", ada), .close)

    XCTAssertEqual(go("/signin", "/?favorites=1", ada), .close)
    XCTAssertEqual(go("/signin", "/account", ada), .close)
    XCTAssertEqual(go("/signin", "/play/chess", ada), .stay)
    XCTAssertEqual(go("/signin", "/welcome", ada), .stay)
    XCTAssertEqual(go("/signin", "/", nobody), .stay)

    XCTAssertEqual(go("/account", "/?favorites=1", ada), .catalog("/?favorites=1"))
    XCTAssertEqual(go("/account", "/", ada), .close)
    XCTAssertEqual(go("/account", "/account", nobody), .close)
    XCTAssertEqual(go("/account?delete=1", "/signin?done=partial", nobody), .stay)
  }

  // MARK: Pages

  private func make() -> Home {
    let h = Home(site: site, store: .nonPersistent())
    h.host.onCall = { [weak h] call in
      if call == .refreshed { h?.settle() }
      return .success([:])
    }
    homes.append(h)
    return h
  }

  private func fill(_ h: Home) async throws {
    let html = """
      <script>
      window.got = []; window.take = true;
      window.call = (call, args) => webkit.messageHandlers.zolveryBridge
        .postMessage(JSON.stringify({v: 2, call, args})).then(JSON.parse);
      window.__zolveryBridge = { receive(e) { const m = JSON.parse(e); got.push(m.data.path ? m.event + ' ' + m.data.path : m.event); return take; } };
      call('hello', {versions: [2]});
      </script>
      """
    h.host.view.loadHTMLString(html, baseURL: site.url("/"))
    try await until { h.host.greeted }
  }

  /// A catalog that has loaded.
  private func loaded() async throws -> Home {
    let h = make()
    h.open()
    try await until { h.host.failed }
    h.host.failed = false
    try await fill(h)
    return h
  }

  @discardableResult
  private func js(_ h: Home, _ code: String) async throws -> Any? {
    try await h.host.view.callAsyncJavaScript(code, contentWorld: .page)
  }

  private func until(_ ok: () -> Bool, line: UInt = #line) async throws {
    for _ in 0..<200 {
      if ok() { return }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    XCTFail("timed out", line: line)
  }

  private func expect(_ h: Home, _ want: [String], line: UInt = #line) async throws {
    var seen: [String] = []
    for _ in 0..<20 {
      try await Task.sleep(nanoseconds: 100_000_000)
      seen = try await js(h, "return got") as? [String] ?? []
      if seen.count >= want.count { break }
    }
    XCTAssertEqual(seen, want, line: line)
  }

  func testNavigatesInsideThePage() async throws {
    let h = try await loaded()
    let marked = try await js(h, "return window.__zolveryHost.root") as? Bool
    XCTAssertEqual(marked, true)
    h.back()
    h.show("/browse/board")
    try await expect(h, ["navigate /browse/board"])
    try await js(h, "await call('route', {path: '/browse/board', title: '', canGoBack: true}); return 1")
    XCTAssertTrue(h.host.canGoBack)
    h.back()
    h.search()
    h.resume()
    try await expect(h, ["navigate /browse/board", "back", "search", "resume"])
  }

  func testHoldsAPathUntilThePageGreets() async throws {
    let h = make()
    h.show("/?favorites=1")
    XCTAssertEqual(h.host.path, "/")
    try await until { h.host.failed }
    h.host.failed = false
    try await fill(h)
    try await expect(h, ["navigate /?favorites=1"])
  }

  func testReloadsWhenThePageRefuses() async throws {
    let h = try await loaded()
    try await js(h, "take = false; return 1")
    h.show("/browse/board")
    try await until { h.host.failed }
    h.host.failed = false
    try await fill(h)
    try await expect(h, ["navigate /browse/board"])
  }

  func testLeavesForOtherPages() async throws {
    let h = try await loaded()
    var left: [String] = []
    h.leave = { left.append($0) }
    h.host.view.load(URLRequest(url: site.url("/play/chess")))
    try await until { left == ["/play/chess"] }
    XCTAssertTrue(h.host.greeted, "A cancelled load keeps the page")
    try await js(h, "call('route', {path: '/table/a', title: '', canGoBack: true}); return 1")
    try await until { left == ["/play/chess", "/table/a"] }
    XCTAssertFalse(h.host.greeted)
    XCTAssertEqual(h.host.path, "/")
  }

  func testPullingWaitsForThePage() async throws {
    let h = try await loaded()
    XCTAssertNotNil(h.host.view.scrollView.refreshControl)
    XCTAssertTrue(h.host.view.scrollView.alwaysBounceVertical)
    h.refresh()
    try await expect(h, ["refresh"])
    XCTAssertTrue(h.refreshing)
    try await js(h, "await call('refreshed', {}); return 1")
    XCTAssertFalse(h.refreshing)

    h.patience = 0.2
    h.refresh()
    try await until { !h.refreshing }

    try await js(h, "take = false; return 1")
    h.refresh()
    try await until { !h.refreshing && h.host.failed }
  }

  func testIgnoresTroubleThePageReports() async throws {
    let h = try await loaded()
    try await js(h, "await call('unavailable', {reason: 'offline', message: ''}); return 1")
    XCTAssertNil(h.host.problem)
  }
}
