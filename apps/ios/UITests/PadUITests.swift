import XCTest

/// Runs on an iPad simulator with `scripts/test.sh ipad`.
final class PadUITests: UICase {
  override func tearDown() async throws {
    XCUIDevice.shared.orientation = .portrait
  }

  private func turn(_ app: XCUIApplication, _ to: UIDeviceOrientation, line: UInt = #line) async {
    XCUIDevice.shared.orientation = to
    let window = app.windows.firstMatch
    for _ in 0..<20 {
      let f = window.frame
      if (f.width > f.height) == to.isLandscape { break }
      await pause(0.5)
    }
    await pause(1)
    let f = window.frame
    XCTAssertEqual(f.width > f.height, to.isLandscape, "The app didn't turn", line: line)
    XCTAssertGreaterThan(min(f.width, f.height), 600, "The app doesn't fill the screen", line: line)
  }

  private func tab(_ app: XCUIApplication, _ name: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
  }

  func testTurnsAndPlays() async throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "Needs an iPad")
    let ada = try await Player.signedIn("Iris")
    let sam = try await Player.signedIn("Otto")
    let id = try await ada.awaiting(from: sam)
    XCUIDevice.shared.orientation = .portrait
    let app = launch(ada, chat: false)
    let field = search(app)
    wait(field)
    await turn(app, .portrait)
    let window = app.windows.firstMatch
    let page = app.webViews.firstMatch
    XCTAssertEqual(page.frame.width, window.frame.width)
    await pause(2)
    shot("ipad-portrait")
    await turn(app, .landscapeLeft)
    XCTAssertEqual(page.frame.width, window.frame.width)
    shot("ipad-landscape")

    await search(app, for: "four in a row")
    let row = game(app, "Four in a Row")
    wait(row)
    shot("ipad-search")
    app.webViews.buttons["Cancel"].tap()
    gone(app.webViews.buttons["Cancel"])

    open(app, "/browse/board")
    let share = app.webViews.buttons["Share"]
    wait(share)
    share.tap()
    await pause(3)
    XCTAssertEqual(app.state, .runningForeground)
    shot("ipad-share")
    window.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.9)).tap()
    await pause(1)

    let cancel = app.webViews.buttons["Cancel"]
    // A simulator can drop the first key it gets.
    for _ in 0..<3 where !cancel.exists {
      app.typeKey("f", modifierFlags: .command)
      _ = cancel.waitForExistence(timeout: 5)
    }
    wait(cancel)
    app.typeKey("[", modifierFlags: .command)
    gone(cancel)

    tab(app, "Your turn").tap()
    let waiting = app.buttons["turn-four-in-a-row"]
    wait(waiting)
    XCTAssertLessThanOrEqual(waiting.frame.width, 640)
    shot("ipad-turns")
    waiting.tap()
    await drop(app, 5)
    for _ in 0..<20 where try await ada.match(id).seq < 2 { await pause(0.5) }
    let played = try await ada.match(id)
    XCTAssertEqual(played.seq, 2)
    XCTAssertEqual(page.frame.width, app.windows.firstMatch.frame.width)
    shot("ipad-game-landscape")
    await turn(app, .portrait)
    XCTAssertEqual(page.frame.width, app.windows.firstMatch.frame.width)
    wait(board(app))
    shot("ipad-game-portrait")
    await turn(app, .portraitUpsideDown)
    await turn(app, .landscapeRight)
    app.buttons["back"].tap()
    wait(waiting)

    app.buttons["You"].firstMatch.tap()
    wait(app.staticTexts["who"])
    XCTAssertFalse(app.switches["Haptics"].exists)
    shot("ipad-you")
  }

  func testPlaysInAChat() async throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "Needs an iPad")
    XCUIDevice.shared.orientation = .landscapeLeft
    let app = launch(try await Player.signedIn("Pia"))
    let game = app.buttons["game-four-in-a-row"]
    wait(game)
    await pause(2)
    shot("ipad-picker")
    game.tap()
    await drop(app, 4)
    wait(app.buttons["bubble"])
  }
}
