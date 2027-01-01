import XCTest

/// Drives the watch app against scripts/watch-stub.mjs. Run with scripts/watch.sh.
final class WatchUITests: XCTestCase {
  private let env = ProcessInfo.processInfo.environment
  private var origin: String { env["ZOLVERY_ORIGIN"] ?? "" }
  private let key = "watchstubwatchstubwatchstubwatchstubwatch00"
  private var app = XCUIApplication()

  override func setUp() {
    continueAfterFailure = false
    // Long lists keep rows further down out of reach.
    stub(["reset": true, "only": ["four-in-a-row", "tic-tac-toe"]])
  }

  @discardableResult
  private func stub(_ body: [String: Any]) -> [String: Any] {
    var r = URLRequest(url: URL(string: origin + "/stub")!)
    r.httpMethod = "POST"
    r.httpBody = try! JSONSerialization.data(withJSONObject: body)
    r.timeoutInterval = 120
    var out: [String: Any] = [:]
    let done = expectation(description: "stub")
    URLSession.shared.dataTask(with: r) { d, _, _ in
      out = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
      done.fulfill()
    }.resume()
    wait(for: [done], timeout: 130)
    return out
  }

  private func launch(_ more: [String: String] = [:]) {
    app = XCUIApplication()
    app.launchEnvironment = ["ZOLVERY_ORIGIN": origin, "ZOLVERY_RESET": "1", "ZOLVERY_WATCH_GATE": "open"]
      .merging(more) { $1 }
    app.launch()
  }

  private func find(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }
  private var cells: XCUIElementQuery {
    app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'watch-cell-'"))
  }
  private func need(_ e: XCUIElement, _ what: String = "", line: UInt = #line) {
    if e.waitForExistence(timeout: 15) { return }
    // A busy machine can miss the first request's deadline.
    let again = find("watch-notice-action")
    if again.exists, again.label == "Try again" { again.tap() }
    if !e.waitForExistence(timeout: 20) {
      shot("missing-\(line)")
      print(app.debugDescription)
      XCTFail("Missing \(what.isEmpty ? e.description : what)", line: line)
    }
  }
  private func shot(_ name: String) {
    guard let dir = env["ZOLVERY_SHOTS"] else { return }
    try? XCUIScreen.main.screenshot().pngRepresentation
      .write(to: URL(fileURLWithPath: dir).appendingPathComponent("watch-\(name).png"))
  }
  private func gone(_ e: XCUIElement, line: UInt = #line) {
    let off = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: e)
    wait(for: [off], timeout: 15)
  }
  private func until(_ what: String, line: UInt = #line, _ ok: () -> Bool) {
    let end = Date().addingTimeInterval(25)
    while !ok() {
      if Date() > end {
        shot("late-\(line)")
        print(app.debugDescription)
        return XCTFail(what, line: line)
      }
      usleep(250_000)
    }
  }
  /// Whether the game says this, in the bar or on the board.
  private func says(_ words: String) -> Bool {
    ["watch-standing", "watch-board"].contains { find($0).exists && find($0).label.contains(words) }
  }
  /// A real touch at the middle of a target.
  private func touch(_ e: XCUIElement) { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }

  /// Opens a row of the list, tapping again if a busy simulator missed the first tap.
  private func open(_ row: XCUIElement, line: UInt = #line) {
    row.tap()
    if !cells.firstMatch.waitForExistence(timeout: 10), row.exists, row.isHittable { row.tap() }
    need(cells.firstMatch, line: line)
  }

  func testPlaysFromTheList() {
    launch()
    let row = find("watch-game-tic-tac-toe")
    need(row)
    XCTAssertFalse(find("watch-game-chess").exists)
    sleep(1)
    shot("list")
    open(row)
    need(find("watch-cell-4"))
    XCTAssertEqual(cells.count, 9)
    touch(find("watch-cell-4"))
    gone(find("watch-cell-4"))
    until("The computer answers") { cells.count == 7 }
    shot("played")

    find("watch-action").tap()
    let confirm = app.buttons["Start over"].firstMatch
    need(confirm)
    shot("confirm")
    confirm.tap()
    until("A new game starts") { cells.count == 9 }
  }

  func testCrownAims() {
    stub(["prepare": ["four-in-a-row": 4]])
    launch(["ZOLVERY_WATCH_OPEN": "four-in-a-row"])
    need(find("watch-cell-3"))
    sleep(1)
    let aimed = app.buttons.matching(
      NSPredicate(format: "identifier BEGINSWITH 'watch-cell-' AND selected == true"))
    XCTAssertEqual(aimed.count, 0)
    XCUIDevice.shared.rotateDigitalCrown(delta: 0.3)
    until("The crown aims") { aimed.count == 1 }
    shot("crown")
    // While the crown aims, a touch anywhere plays.
    find("watch-board").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    until("The aimed move is played") { aimed.count == 0 }
  }

  func testFinishesAGame() {
    let next = stub(["prepare": ["tic-tac-toe": "win"]])["next"] as? [String: Int]
    XCTAssertNotNil(next?["tic-tac-toe"], "The stub prepared a win")
    launch(["ZOLVERY_WATCH_OPEN": "tic-tac-toe"])
    need(cells.firstMatch)
    touch(cells.firstMatch)
    until("The game ends") { says("You won") }
    shot("won")
    // A stage draws its own button.
    let drawn = app.buttons["Play again"].firstMatch
    if find("watch-action").exists { find("watch-action").tap() } else { touch(drawn) }
    until("A new game starts") { cells.count == 9 }
  }

  func testPlaysAStage() {
    stub(["stages": true])
    launch(["ZOLVERY_WATCH_OPEN": "tic-tac-toe"])
    need(find("watch-cell-4"))
    XCTAssertFalse(find("watch-standing").exists)
    let room = stub([:])["room"] as? [Int] ?? []
    print("WATCH ROOM \(room)")
    XCTAssertEqual(room.count, 2)
    XCTAssertGreaterThanOrEqual(room.first ?? 0, 176)
    XCTAssertGreaterThanOrEqual(room.last ?? 0, 160)
    stub(["fail": 503])
    touch(find("watch-cell-4"))
    need(find("Zolvery is busy"))
    shot("stage-busy")
    stub(["fail": 0])
    touch(find("watch-cell-4"))
    gone(find("watch-cell-4"))
  }

  /// A game beyond the two every server has, when this one offers more.
  func testPlaysAnotherGame() throws {
    let games = (stub(["reset": true, "games": true])["games"] as? [String] ?? [])
      .filter { !["four-in-a-row", "tic-tac-toe"].contains($0) }
    guard !games.isEmpty else { throw XCTSkip("No other games") }
    var next: [String: Int] = [:]
    for g in games.prefix(3) where next.isEmpty {
      next = stub(["prepare": [g: "run2"]])["next"] as? [String: Int] ?? [:]
    }
    let (g, cell) = try XCTUnwrap(next.first)
    launch(["ZOLVERY_WATCH_OPEN": g])
    need(find("watch-cell-\(cell)"))
    XCTAssertFalse(find("watch-standing").exists)
    shot("other")
    touch(find("watch-cell-\(cell)"))
    until("The move is taken") { stub([:])["taken"] as? Int == 1 }
    need(cells.firstMatch)
  }

  func testTakesATurnInAMatch() {
    stub(["matches": true])
    launch(["ZOLVERY_WATCH_KEY": key])
    let row = find("watch-game-_table_demo1")
    need(row)
    sleep(1)
    shot("matches")
    open(row)
    touch(cells.firstMatch)
    until("The turn passes") { says("Waiting for Sam") }
    shot("match-waiting")
  }

  func testRecoversFromTrouble() {
    stub(["fail": 503])
    launch()
    need(find("watch-notice-action"))
    shot("busy")
    stub(["fail": 0])
    find("watch-notice-action").tap()
    need(find("watch-game-four-in-a-row"))
  }

  func testWaitsForThePhone() {
    launch(["ZOLVERY_WATCH_GATE": "away"])
    need(find("watch-notice-action"))
    shot("gate")
    launch(["ZOLVERY_WATCH_GATE": "tooYoung"])
    need(app.staticTexts["Zolvery is for ages 13 and up"])
    shot("young")
  }
}
