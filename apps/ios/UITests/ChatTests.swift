import XCTest

/// Drives the chat screens against a local server. `scripts/test.sh` starts both.
@MainActor
final class ChatTests: XCTestCase {
  nonisolated var env: [String: String] { ProcessInfo.processInfo.environment }

  override func setUpWithError() throws {
    continueAfterFailure = false
    try XCTSkipIf(env["ZOLVERY_ORIGIN"] == nil, "Run scripts/test.sh to start a local server")
  }

  func launch(_ who: Player?, chat: Bool = true, reset: Bool = true, _ more: [String: String] = [:])
    -> XCUIApplication
  {
    let app = XCUIApplication()
    var e = ["ZOLVERY_ORIGIN": Player.origin]
    if chat { e["ZOLVERY_HARNESS"] = "1" }
    if reset { e["ZOLVERY_RESET"] = "1" }
    if let who { e["ZOLVERY_SESSION"] = who.token }
    app.launchEnvironment = e.merging(more) { _, new in new }
    app.launch()
    return app
  }

  func shot(_ name: String) {
    let s = XCUIScreen.main.screenshot()
    let a = XCTAttachment(screenshot: s)
    a.name = name
    a.lifetime = .keepAlways
    add(a)
    if let dir = env["ZOLVERY_SHOTS"] {
      try? s.pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
    }
  }

  func find(_ app: XCUIApplication, _ prefix: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", prefix))
      .firstMatch
  }

  /// The first page after a simulator boots can take over half a minute on a CI runner.
  static var cold = true

  func wait(_ e: XCUIElement, _ seconds: TimeInterval = 30, line: UInt = #line) {
    let limit = ChatTests.cold ? max(seconds, 90) : seconds
    if e.waitForExistence(timeout: limit) {
      ChatTests.cold = false
    } else {
      shot("failed-\(line)")
      print(XCUIApplication().debugDescription)
      XCTFail("Missing \(e)", line: line)
    }
  }

  func pause(_ s: Double = 1) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }

  func drop(_ app: XCUIApplication, _ col: Int) async {
    let cell = find(app, "Column \(col), row 6,")
    wait(cell)
    await pause(0.5)
    cell.tap()
  }

  func testPlayThroughChat() async throws {
    let ada = try await Player.signedIn("Robin")
    let sam = try await Player.signedIn("Sam")
    let app = launch(ada)

    wait(app.buttons["game-four-in-a-row"])
    await pause()
    shot("picker")
    app.buttons["game-four-in-a-row"].tap()

    wait(app.buttons["send"])
    wait(app.staticTexts["Make the first move"])
    wait(find(app, "Column 4, row 6,"))
    await pause()
    shot("invite")
    // The first move sends the invitation.
    await drop(app, 4)
    wait(app.buttons["bubble"])
    XCTAssertTrue(app.buttons["bubble"].label.contains("Robin invited you"))

    let mine = try await ada.tables()
    let id = try XCTUnwrap(mine.first?["id"] as? String)
    try await sam.post("/api/tables/\(id)/join")
    try await sam.drop(id, 3)
    app.buttons["bubble"].tap()

    // A few more exchanges, so the board has something on it.
    for (mine, theirs) in [(2, 4), (4, 2)] {
      await drop(app, mine + 1)
      wait(app.buttons["Open board"])
      XCTAssertTrue(app.buttons["bubble"].label.contains("Sam's move"))
      try await sam.drop(id, theirs)
      app.buttons["Open board"].tap()
    }
    wait(find(app, "Column 4, row 6,"))
    // The other player's answer replaces "Sent".
    wait(app.staticTexts["Your turn"])
    await pause(1.5)
    shot("board")
    await drop(app, 6)
    wait(app.buttons["Open board"])
    await pause()
    shot("bubble")

    let m = try await sam.match(id)
    XCTAssertEqual(m.seq, 7)
    try await sam.post("/api/tables/\(id)/forfeit", ["match": m.id])
    app.buttons["Open board"].tap()
    wait(app.buttons["Rematch"])
    await pause(1.5)
    shot("result")
    app.buttons["Rematch"].tap()
    wait(find(app, "Sent."))
  }

  func testRefusedSendWaitsForATap() async throws {
    let a = try await Player.signedIn("Kit")
    let b = try await Player.signedIn("Lou")
    let id = try await a.open()
    try await b.post("/api/tables/\(id)/join")
    let app = launch(a, ["ZOLVERY_TABLE": id, "ZOLVERY_REFUSE": "1"])
    await drop(app, 4)
    wait(app.staticTexts["Tap to send"])
    app.buttons["send"].tap()
    wait(app.buttons["bubble"])
  }

  func testGuestSessionReachesTheApp() async throws {
    let a = try await Player.signedIn("Max")
    let id = try await a.open(invite: true)
    try await a.drop(id, 3)
    let app = launch(nil, ["ZOLVERY_TABLE": id])
    let field = app.webViews.textFields.firstMatch
    wait(field)
    shot("guest")
    field.tap()
    field.typeText("Jo\n")
    let join = app.webViews.buttons["Accept invite"]
    let board = find(app, "Column 4, row 6,")
    // Return usually joins. Tap only if the form is still waiting.
    for _ in 0..<16 where !board.exists { await pause(0.5) }
    if !board.exists && join.exists && join.isEnabled && join.isHittable { join.tap() }
    wait(board)
    await pause()
    app.terminate()

    let home = launch(nil, chat: false, reset: false)
    wait(home.staticTexts["Playing as Jo"])
    await pause()
    shot("home")
    home.buttons["Browse all games"].tap()
    wait(home.webViews.firstMatch)
    await pause(3)
    shot("home-games")
  }

  func testNewcomerAndClosedTable() async throws {
    var app = launch(nil)
    wait(app.buttons["game-reversi"])
    app.buttons["game-reversi"].tap()
    let signIn = find(app, "Sign in to play online")
    // Where guests may host, a name is enough.
    let open = app.webViews.buttons["Invite a friend"].firstMatch
    for _ in 0..<60 where !signIn.exists && !open.exists { await pause(0.5) }
    await pause()
    shot("lobby")
    if signIn.exists {
      signIn.tap()
      wait(app.staticTexts["opened"])
      XCTAssertTrue(app.staticTexts["opened"].label.hasPrefix("/signin"))
    } else {
      wait(open)
      open.tap()
      let field = app.webViews.textFields.firstMatch
      wait(field)
      field.tap()
      field.typeText("Wren\n")
      wait(app.buttons["send"])
      app.buttons["send"].tap()
      wait(app.buttons["bubble"])
      XCTAssertTrue(app.buttons["bubble"].label.contains("Wren invited you"))
    }
    app.terminate()

    app = launch(nil, ["ZOLVERY_TABLE": "missing"])
    wait(app.staticTexts["This table has closed"])
    shot("closed")
  }

  func testOtherGamesOpen() async throws {
    let a = try await Player.signedIn("Noor")
    let b = try await Player.signedIn("Omar")
    for game in ["upslope", "mancala", "reversi", "chess", "naval-battle"] {
      let id = try await a.open(game)
      try await b.post("/api/tables/\(id)/join")
      let app = launch(a, ["ZOLVERY_TABLE": id])
      wait(app.buttons["send"])
      await pause(4)
      shot("game-\(game)")
      app.terminate()
      let m = try await a.match(id)
      try await a.post("/api/tables/\(id)/forfeit", ["match": m.id])
    }
  }
}
