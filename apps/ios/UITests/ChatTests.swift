import XCTest

final class ChatTests: UICase {
  func sendButton(_ app: XCUIApplication) -> XCUIElement {
    app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Send'")).firstMatch
  }

  func testPlayThroughChat() async throws {
    let robin = try await Player.signedIn("Robin")
    let sam = try await Player.signedIn("Sam")
    let app = launch(robin)
    let bubble = app.buttons["bubble"]
    let reopen = app.buttons["Open board"]

    wait(app.buttons["game-four-in-a-row"])
    await pause(2)
    shot("picker")
    app.buttons["game-four-in-a-row"].tap()

    wait(board(app))
    await pause()
    shot("invite")
    // The first move sends the invitation and folds the board away.
    await drop(app, 4)
    wait(bubble)
    wait(reopen)

    let mine = try await robin.tables()
    let id = try XCTUnwrap(mine.first?["id"] as? String)
    try await sam.post("/api/tables/\(id)/join")
    try await sam.drop(id, 3)
    wait(app.staticTexts["Your turn"])
    bubble.tap()

    // A few more exchanges, so the board has something on it.
    for (mine, theirs) in [(2, 4), (4, 2)] {
      await drop(app, mine + 1)
      wait(reopen)
      XCTAssertTrue(bubble.label.contains("Sam"), bubble.label)
      try await sam.drop(id, theirs)
      reopen.tap()
    }
    wait(board(app))
    await pause(2)
    shot("board")
    await drop(app, 6)
    wait(reopen)
    await pause()
    shot("bubble")

    let m = try await sam.match(id)
    XCTAssertEqual(m.seq, 7)
    // Play on to a win. The board stays open on the result.
    try await sam.drop(id, 0)
    reopen.tap()
    await drop(app, 6)
    wait(reopen)
    try await sam.drop(id, 0)
    reopen.tap()
    await drop(app, 6)
    wait(reopen)
    try await sam.drop(id, 1)
    reopen.tap()
    await drop(app, 6)
    let again = app.webViews.buttons.matching(
      NSPredicate(format: "label CONTAINS[c] 'rematch' OR label CONTAINS[c] 'play again'")
    ).firstMatch
    wait(again)
    await pause(1.5)
    shot("result")
    again.tap()
    wait(reopen)

    app.buttons["Send as a link"].tap()
    let compose = app.staticTexts["compose"]
    wait(compose)
    await pause()
    XCTAssertTrue(compose.label.contains("/table/\(id)"), compose.label)
  }

  func testRefusedSendWaitsForATap() async throws {
    let kit = try await Player.signedIn("Kit")
    let lou = try await Player.signedIn("Lou")
    let id = try await kit.awaiting(from: lou)
    let app = launch(kit, ["ZOLVERY_TABLE": id, "ZOLVERY_REFUSE": "1"])
    await drop(app, 5)
    wait(sendButton(app))
    await pause()
    shot("needs-tap")
    sendButton(app).tap()
    wait(app.buttons["bubble"])
  }

  func testStagedBubble() async throws {
    let ivy = try await Player.signedIn("Ivy")
    let ben = try await Player.signedIn("Ben")
    let id = try await ivy.awaiting(from: ben)
    let app = launch(ivy, ["ZOLVERY_TABLE": id, "ZOLVERY_REFUSE": "3"])
    await drop(app, 5)
    wait(sendButton(app))
    sendButton(app).tap()
    wait(app.staticTexts["Tap send to share it"])
    app.buttons["withdraw"].tap()
    wait(app.staticTexts["Open the board to send your move"])
    app.buttons["Open board"].tap()
    wait(sendButton(app))
    sendButton(app).tap()
    wait(app.buttons["dispatch"])
    app.buttons["dispatch"].tap()
    wait(app.buttons["bubble"])
    gone(app.staticTexts["Tap send to share it"])
  }

  func testGuestSessionReachesTheApp() async throws {
    let max = try await Player.signedIn("Max")
    let id = try await max.open()
    try await max.drop(id, 3)
    let app = launch(nil, ["ZOLVERY_TABLE": id, "ZOLVERY_GUEST": "Jo"])
    wait(app.webViews.textFields.firstMatch)
    await pause()
    shot("guest")
    enterName(app)
    wait(board(app))
    await pause()
    app.terminate()

    let home = launch(nil, chat: false, reset: false)
    home.tabBars.buttons["You"].tap()
    wait(home.staticTexts["who"])
    XCTAssertEqual(home.staticTexts["who"].label, "Jo")
    wait(home.buttons["Delete guest data"])
    shot("you-guest")
  }

  func testNewcomerStartsAGame() async throws {
    let app = launch(nil, ["ZOLVERY_GUEST": "Wren"])
    wait(app.buttons["game-four-in-a-row"])
    app.buttons["game-four-in-a-row"].tap()
    wait(app.webViews.textFields.firstMatch)
    await pause()
    shot("newcomer")
    enterName(app)
    await drop(app, 4)
    wait(app.buttons["bubble"])
  }

  func testPickerLeadsWithFavorites() async throws {
    let fay = try await Player.signedIn("Fay")
    let gus = try await Player.signedIn("Gus")
    _ = try await fay.awaiting(from: gus)
    let c = try await Player.catalog()
    let chats = (c["games"] as! [[String: Any]]).filter { $0["chat"] is [String: Any] }
      .map { $0["slug"] as! String }.filter { $0 != "four-in-a-row" }
    let loved = try XCTUnwrap(chats.last)
    try await fay.favorite(loved)

    let app = launch(fay)
    let first = app.buttons["game-\(loved)"]
    let next = app.buttons["game-four-in-a-row"]
    wait(app.staticTexts["Favorites"])
    wait(first)
    wait(next)
    XCTAssertEqual(first.value as? String, "Favorite")
    XCTAssertTrue(app.staticTexts["Recently played"].exists)
    XCTAssertLessThan(first.frame.minY, next.frame.minY)
    await pause(2)
    shot("picker-favorites")
  }

  func testClosedTable() async throws {
    let app = launch(nil, ["ZOLVERY_TABLE": "missing"])
    wait(app.staticTexts["This table has closed"])
    shot("closed")
    app.buttons["Choose a game"].tap()
    wait(app.buttons["game-four-in-a-row"])
  }
}
