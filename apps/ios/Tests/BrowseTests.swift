import XCTest

@testable import Zolvery

private let answer = #"""
  {"filters":"category=cards","extra":1,
   "tabs":[{"id":"all","label":"All","to":""},{"id":"cards","label":"Cards","on":true,"to":"category=cards"},{"id":7}],
   "narrow":[],"chosen":[{"id":"0","label":"Under 5 min","to":"category=cards"}],
   "ideas":[{"id":"solitaire","label":"Solitaire","count":9,"to":"tag=solitaire","fresh":true}],
   "title":"1 game","about":"Card games.","games":["hearts"],
   "filter":{"title":"Filter games","count":1,"done":"Show 1 game",
     "clear":{"id":"clear","label":"Clear all","to":""},
     "groups":[
       {"id":"players","title":"Players","kind":"one","choices":[
         {"id":"solo","label":"Solo","on":true,"to":"category=cards"},
         {"id":"2","label":"2 players","to":"category=cards&players=2"}]},
       {"id":"tag","title":"Tags","kind":"one","shown":1,"more":"More tags","choices":[
         {"id":"a","label":"A","to":"tag=a"},{"id":"b","label":"B","to":"tag=b"},
         {"id":"c","label":"C","on":true,"to":""}]},
       {"id":"later","title":"Later","kind":"dial","choices":[{"id":"x","label":"X","to":"x=1"}]}]}}
  """#

private func catalog(_ browse: String?) throws -> Catalog {
  let more = browse.map { ",\"browse\":\($0)" } ?? ""
  let json = """
    {"v":1,"terms":1,"pages":{},"categories":[{"id":"cards","name":"Cards"}],
     "games":[{"slug":"hearts","name":"Hearts","category":"cards","path":"/play/hearts","detail":"Daily · 4 players"},
              {"slug":"chess","name":"Chess","category":"board","path":"/play/chess"}]\(more)}
    """
  return try JSONDecoder().decode(Catalog.self, from: Data(json.utf8))
}

private let start = #"{"filters":"","tabs":[{"id":"all","label":"All","on":true,"to":""},{"id":"cards","label":"Cards","to":"category=cards"}],"games":["hearts","chess"]}"#
private let finder = #"{"path":"/api/app/browse","start":\#(start)}"#

final class BrowseTests: XCTestCase {
  private func read(_ json: String) throws -> Browse {
    try JSONDecoder().decode(Browse.self, from: Data(json.utf8))
  }

  func testReadsWhatTheServerDescribes() throws {
    let b = try read(answer)
    XCTAssertEqual(b.tabs.map(\.id), ["all", "cards"])
    XCTAssertTrue(b.tabs[1].isOn)
    XCTAssertEqual(b.ideas.first?.count, 9)
    XCTAssertEqual(b.ideas.first?.fresh, true)
    XCTAssertEqual(b.about, "Card games.")
    let groups = try XCTUnwrap(b.filter).groups
    XCTAssertEqual(groups.map(\.id), ["players", "tag", "later"])
    XCTAssertEqual(groups[1].folded.map(\.id), ["a", "c"])
    XCTAssertEqual(groups[0].folded.count, 2)
    XCTAssertNil(try read(start).filter)
    XCTAssertEqual(try read(start).narrow, [])
  }

  func testMarksAChoiceAtOnce() throws {
    let b = try read(answer)
    let two = try XCTUnwrap(b.filter).groups[0].choices[1]
    let marked = try XCTUnwrap(b.marking(two).filter).groups[0].choices
    XCTAssertEqual(marked.map(\.isOn), [false, true])
    XCTAssertEqual(b.marking(b.tabs[0]).tabs.map(\.isOn), [true, false])
  }

  func testCatalogCarriesTheFinder() throws {
    let c = try catalog(finder)
    XCTAssertEqual(c.browse?.start.games, ["hearts", "chess"])
    XCTAssertEqual(c.game("hearts")?.facts, "Daily · 4 players")
    XCTAssertEqual(c.listed(["chess", "gone", "hearts", "chess"]).map(\.slug), ["chess", "hearts"])
    XCTAssertNil(try catalog(nil).browse)
    XCTAssertNil(try catalog(#"{"path":"//evil.test/x","start":\#(start)}"#).browse)
    XCTAssertNil(try catalog(#"{"path":"/api/../x","start":\#(start)}"#).browse)
    XCTAssertNil(try catalog(#"{"path":3}"#).browse)
  }

  func testAddresses() throws {
    let f = try XCTUnwrap(catalog(finder).browse)
    XCTAssertEqual(f.address("", ""), "/api/app/browse")
    XCTAssertEqual(f.address("a&b c+", ""), "/api/app/browse?q=a%26b%20c%2B")
    XCTAssertEqual(f.address("", "tag=x"), "/api/app/browse?tag=x")
    XCTAssertEqual(f.address("go", "tag=x"), "/api/app/browse?q=go&tag=x")
    XCTAssertTrue(Browse.validFilters("collection=Old+%26+new"))
    XCTAssertFalse(Browse.validFilters("a=b c"))
    XCTAssertFalse(Browse.validFilters("a=b#c"))
    XCTAssertEqual(Browse.filters(inPath: "/?like=chess&q=x"), "like=chess")
    XCTAssertNil(Browse.filters(inPath: "/"))
    XCTAssertNil(Browse.filters(inPath: "/play/chess?mode=local"))
    XCTAssertNil(f.filters(inPath: "/browse/solitaire"))
  }

  func testFollowsPagesThatAreLists() throws {
    let f = try XCTUnwrap(
      catalog(#"{"path":"/api/app/browse","start":\#(start),"links":["/browse/","/",3]}"#).browse)
    XCTAssertEqual(f.filters(inPath: "/?like=chess"), "like=chess")
    XCTAssertEqual(f.filters(inPath: "/browse/solitaire"), "page=/browse/solitaire")
    XCTAssertEqual(
      f.filters(inPath: "/browse/cards?tag=a&length=b#x"), "page=/browse/cards%3Ftag%3Da%26length%3Db")
    XCTAssertNil(f.filters(inPath: "/browse"))
    XCTAssertNil(f.filters(inPath: "/browse/"))
    XCTAssertNil(f.filters(inPath: "/play/chess"))
    XCTAssertNotNil(try catalog(#"{"path":"/api/app/browse","start":\#(start),"links":7}"#).browse)
  }

  func testOlderServersStillFilter() throws {
    let c = try catalog(nil)
    XCTAssertEqual(Browse.local(c, text: "", category: "cards").games, ["hearts"])
    XCTAssertEqual(Browse.local(c, text: "chess", category: "").games, ["chess"])
    XCTAssertEqual(Browse.local(c, text: "zzz", category: "").empty?.action?.fresh, true)
  }
}

@MainActor
final class BrowserTests: XCTestCase {
  private var asked: [String] = []
  private var failing = false

  private func make() throws -> Browser {
    let b = Browser { [unowned self] path in
      self.asked.append(path)
      if self.failing { throw APIError(status: 0, message: "Offline") }
      let json = path.contains("category=cards") ? answer : start
      return try JSONDecoder().decode(Browse.self, from: Data(json.utf8))
    }
    b.use(try catalog(finder), personal: false)
    return b
  }

  private func settled(_ b: Browser) async throws {
    for _ in 0..<200 where b.busy { try await Task.sleep(nanoseconds: 10_000_000) }
    XCTAssertFalse(b.busy)
  }

  func testChoosingAndLeaving() async throws {
    let b = try make()
    XCTAssertEqual(asked, [])
    XCTAssertFalse(b.active)
    b.choose(b.shown.tabs[1])
    XCTAssertTrue(b.active)
    XCTAssertTrue(b.shown.tabs[1].isOn)
    try await settled(b)
    XCTAssertEqual(asked, ["/api/app/browse?category=cards"])
    XCTAssertTrue(b.listing)
    XCTAssertEqual(b.shown.games, ["hearts"])
    b.choose(try XCTUnwrap(b.shown.filter?.clear))
    XCTAssertFalse(b.active)
    XCTAssertFalse(b.listing)
    XCTAssertEqual(b.shown.games.count, 2)
  }

  func testTypingAsksOnce() async throws {
    let b = try make()
    b.text = "h"
    b.text = "he"
    try await settled(b)
    XCTAssertEqual(asked, ["/api/app/browse?q=he"])
    b.choose(Choice(id: "cards", label: "Cards", to: "category=cards", fresh: true))
    XCTAssertEqual(b.text, "")
    try await settled(b)
    XCTAssertEqual(asked.last, "/api/app/browse?category=cards")
  }

  func testFailureAndRetry() async throws {
    let b = try make()
    failing = true
    b.open("category=cards")
    try await settled(b)
    XCTAssertEqual(b.problem, "Offline")
    failing = false
    b.retry()
    try await settled(b)
    XCTAssertNil(b.problem)
    XCTAssertEqual(b.filters, "category=cards")
  }

  func testAskingAgainKeepsTheList() async throws {
    let b = try make()
    b.open("category=cards")
    XCTAssertTrue(b.stale)
    try await settled(b)
    failing = true
    b.use(try catalog(finder), personal: true)
    XCTAssertTrue(b.busy)
    XCTAssertFalse(b.stale)
    try await settled(b)
    XCTAssertNil(b.problem)
    XCTAssertTrue(b.listing)

    failing = false
    b.open("category=board")
    XCTAssertFalse(b.listing, "The earlier list gives way at once")
    XCTAssertEqual(b.opened, 2)
    try await settled(b)
    XCTAssertFalse(b.active)
    XCTAssertFalse(b.follow("/play/chess"))
  }

  func testSignedInPlayersAskForTheirOwnStart() async throws {
    let b = try make()
    b.use(try catalog(finder), personal: true)
    try await settled(b)
    XCTAssertEqual(asked, ["/api/app/browse"])
    XCTAssertFalse(b.listing)
  }
}
