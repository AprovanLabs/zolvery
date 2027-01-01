import XCTest

final class AppTests: UICase {
  func testBrowseAndPlay() async throws {
    let app = launch(nil, chat: false)
    let featured = button(app, id: "featured-")
    wait(featured)
    await pause(3)
    shot("app")

    app.buttons["messages-help"].tap()
    wait(app.buttons["Open Messages"])
    await pause()
    shot("help")
    app.buttons["Done"].tap()

    let chips = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'category-'"))
    if chips.count > 1 {
      chips.element(boundBy: 1).tap()
      wait(button(app, id: "open-"))
      await pause(1.5)
      shot("category")
      app.buttons["category-all"].tap()
    }

    let search = app.searchFields.firstMatch
    wait(search)
    search.tap()
    search.typeText("four in a row\n")
    let row = app.buttons["open-four-in-a-row"]
    wait(row)
    // A busy simulator can take a long press for a tap and open the game instead.
    let now = app.buttons["Play now"]
    let start = app.webViews.buttons["Start game"]
    for attempt in 1...3 {
      await pause(1.5)
      row.press(forDuration: 2)
      if now.waitForExistence(timeout: 8) {
        shot("menu")
        now.tap()
        break
      }
      if app.buttons["back"].exists {
        if attempt == 3 {
          wait(start)
          start.tap()
          break
        }
        app.buttons["back"].tap()
        wait(row)
      }
    }
    wait(board(app))
    await pause()
    shot("game")
    await drop(app, 4)
    await pause(2)

    let back = app.buttons["back"]
    for _ in 0..<3 where back.exists {
      back.tap()
      await pause(1.5)
    }
    gone(back)
    wait(app.tabBars.buttons["Games"])
  }

  func testTurns() async throws {
    let ada = try await Player.signedIn("Ada")
    let sam = try await Player.signedIn("Theo")
    let mia = try await Player.signedIn("Mia")
    let id = try await ada.awaiting(from: sam, moves: [3, 3, 2])
    let other = try await ada.open("mancala")
    try await mia.post("/api/tables/\(other)/join")
    let third = try await mia.awaiting(from: ada)

    let app = launch(ada, chat: false)
    wait(find(app, "Four in a Row, Your turn"))
    await pause(2)
    shot("app-signed-in")
    app.tabBars.buttons["Your turn"].tap()
    let row = app.buttons.matching(identifier: "turn-four-in-a-row").firstMatch
    wait(row)
    await pause(1.5)
    shot("turns")
    row.tap()
    await drop(app, 5)
    await pause(2)
    let m = try await ada.match(id)
    XCTAssertEqual(m.seq, 4)
    app.buttons["back"].tap()
    wait(row)

    app.tabBars.buttons["You"].tap()
    wait(app.staticTexts["who"])
    XCTAssertEqual(app.staticTexts["who"].label, "Ada")
    wait(app.switches["push"])
    shot("you")
    app.buttons["Delete account"].tap()
    wait(app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'delete'")).firstMatch)
    await pause()
    shot("delete")
    app.buttons["back"].tap()
    wait(app.staticTexts["who"])

    // A link from the extension opens the table over the turns.
    app.open(URL(string: "zolvery://open?path=/table/\(third)")!)
    wait(board(app))
    app.buttons["back"].tap()
    wait(app.navigationBars["Your turn"])

    app.buttons["Turn on"].tap()
    let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
    if allow.waitForExistence(timeout: 5) { allow.tap() }
    var on = false
    for _ in 0..<30 where !on {
      await pause(0.5)
      on = (try await ada.get("/api/notifications") as? [String: Any])?["on"] as? Bool == true
    }
    XCTAssertTrue(on, "The server has no device for notifications")
    gone(app.buttons["Turn on"])
  }

  func testFullGameInTheApp() async throws {
    let uma = try await Player.signedIn("Uma")
    let vic = try await Player.signedIn("Vic")
    let id = try await uma.awaiting(from: vic, moves: [0, 3, 0, 3, 1, 3, 1])
    let app = launch(uma, chat: false)
    wait(app.tabBars.buttons["Your turn"])
    app.tabBars.buttons["Your turn"].tap()
    let row = app.buttons.matching(identifier: "turn-four-in-a-row").firstMatch
    wait(row)
    row.tap()
    wait(board(app))

    // Back closes an open menu and stays at the table.
    let more = app.webViews.descendants(matching: .any)["More"].firstMatch
    wait(more)
    more.tap()
    let closer = app.webViews.buttons["Close"].firstMatch
    wait(closer)
    app.buttons["back"].tap()
    gone(closer)
    wait(board(app))

    await drop(app, 4)
    let again = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'rematch'"))
      .firstMatch
    wait(again)
    await pause(1.5)
    shot("app-result")
    let m = try await vic.match(id)
    XCTAssertEqual(m.seq, 8)
    again.tap()
    await pause(1.5)
    try await vic.post("/api/tables/\(id)/rematch", ["ready": true])
    var next = try await vic.match(id)
    for _ in 0..<20 where next.id == m.id {
      await pause(0.5)
      next = try await vic.match(id)
    }
    XCTAssertNotEqual(next.id, m.id)
    if next.turn.contains(next.me) { try await vic.drop(id, 2) }
    await drop(app, 5)
    for _ in 0..<20 where try await uma.match(id).seq < (next.turn.contains(next.me) ? 2 : 1) {
      await pause(0.5)
    }
    let played = try await uma.match(id)
    XCTAssertFalse(played.turn.contains(played.me))
    app.buttons["back"].tap()
    wait(app.navigationBars["Your turn"])
  }

  func testSignInReturnsToSettings() async throws {
    _ = try await Player.signedIn("Dev")
    let app = launch(nil, chat: false)
    wait(app.tabBars.buttons["You"])
    app.tabBars.buttons["Your turn"].tap()
    wait(app.staticTexts["No games going"])
    shot("turns-empty")
    app.tabBars.buttons["You"].tap()
    wait(app.buttons["signin"])
    wait(app.buttons["Game index"])
    shot("you-signed-out")
    app.buttons["signin"].tap()
    wait(app.buttons["back"])
    await pause(2)
    shot("signin")
    find(app, "Continue with email").tap()
    wait(app.webViews.staticTexts["Development sign-in"])
    app.webViews.buttons["Sign in"].tap()
    wait(app.staticTexts["who"])
    XCTAssertEqual(app.staticTexts["who"].label, "Dev")
    gone(app.buttons["back"])
  }

  func testGameOutsideTheApp() async throws {
    let app = launch(nil, chat: false)
    wait(app.buttons["category-all"])
    app.open(URL(string: "zolvery://open?path=/play/blackjack")!)
    wait(app.staticTexts["Not in the app"])
    shot("not-in-app")
    XCTAssertFalse(app.buttons["back"].exists)
    let leave = app.buttons["notice-action"]
    XCTAssertEqual(leave.label, "Go back")
    leave.tap()
    wait(app.buttons["category-all"])
  }

  func testTooYoungIsBlocked() async throws {
    let app = launch(nil, chat: false, ["ZOLVERY_AGE": "10"])
    wait(app.staticTexts["Zolvery is for ages 13 and up"])
    XCTAssertFalse(app.tabBars.firstMatch.exists)
    shot("too-young")
    app.terminate()
    // The chat screens run the same check.
    let chat = launch(nil, ["ZOLVERY_AGE": "10"])
    wait(chat.staticTexts["Zolvery is for ages 13 and up"])
    XCTAssertFalse(button(chat, id: "game-").exists)
    chat.terminate()

    let teen = launch(nil, chat: false, ["ZOLVERY_AGE": "13"])
    wait(teen.buttons["category-all"])
    teen.terminate()

    let unsure = launch(nil, chat: false, ["ZOLVERY_AGE": "fail"])
    wait(unsure.staticTexts["Couldn't check your age range"])
    unsure.buttons["Try again"].tap()
    wait(unsure.buttons["Try again"])
    XCTAssertFalse(unsure.tabBars.firstMatch.exists)
  }

  func testOffline() async throws {
    let app = launch(nil, chat: false, ["ZOLVERY_ORIGIN": "http://127.0.0.1:9"])
    wait(app.staticTexts["Can't reach Zolvery"])
    shot("offline")
  }
}
