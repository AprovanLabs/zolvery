import XCTest

/// The site's home page at the root of the Games tab.
final class HomeUITests: UICase {
  func testMovesThroughTheCatalog() async throws {
    let app = launch(nil, chat: false)
    wait(search(app))
    let back = app.webViews.buttons["Back"].firstMatch
    XCTAssertFalse(back.exists)

    // A category opens inside home.
    let board = app.webViews.links.matching(NSPredicate(format: "label MATCHES 'Board,? [0-9]+ games'"))
      .firstMatch
    await scrollAndTap(app, board)
    wait(back)
    XCTAssertFalse(app.buttons["back"].exists)
    wait(app.tabBars.buttons["Games"])
    await pause(1.5)
    shot("category")

    // Coming back from another tab keeps it.
    app.tabBars.buttons["Your turn"].tap()
    wait(app.staticTexts["No games going"])
    app.tabBars.buttons["Games"].tap()
    wait(back)

    // Tapping Games again returns to the top.
    app.tabBars.buttons["Games"].tap()
    gone(back)
    wait(search(app))

    // The page's own button goes back, and so does a swipe from the edge.
    open(app, "/browse/board")
    wait(back)
    back.tap()
    gone(back)
    open(app, "/browse/board")
    wait(back)
    await pause()
    let page = app.webViews.firstMatch
    page.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.05, thenDragTo: page.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5)))
    gone(back)


    search(app).tap()
    let filter = control(app, "Filter")
    wait(filter)
    filter.tap()
    await pause(1.5)
    shot("filters")
    app.tabBars.buttons["Games"].tap()
    gone(app.webViews.buttons["Cancel"])
    wait(search(app))
  }

  func testLinksOnAGamePageOpenTheCatalog() async throws {
    let app = launch(nil, chat: false)
    wait(search(app))
    open(app, "/play/chess")
    let tag = app.webViews.links["Capture"]
    await scrollAndTap(app, tag)
    gone(app.buttons["back"])
    wait(app.webViews.buttons["Back"].firstMatch)
    wait(app.tabBars.buttons["Games"])
    await pause()
    shot("linked-tag")

    open(app, "/play/chess")
    await scrollAndTap(app, app.webViews.links["See all similar games"])
    gone(app.buttons["back"])
    wait(find(app, "Games like"))
    await pause()
    shot("linked-similar")
  }

  func testFavorites() async throws {
    let wren = try await Player.signedIn("Wren")
    let app = launch(wren, chat: false)
    wait(search(app))
    let loved = app.webViews.staticTexts["Favorites"].firstMatch
    XCTAssertFalse(loved.exists)

    // Pulling down reads favorites again.
    try await wren.favorite("reversi")
    let page = app.webViews.firstMatch
    page.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
      .press(forDuration: 0.05, thenDragTo: page.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)))
    wait(loved, 15)

    open(app, "/play/chess")
    let heart = control(app, "Favorite")
    wait(heart)
    heart.tap()
    await pause(1.5)
    app.buttons["back"].tap()
    wait(search(app))

    app.tabBars.buttons["You"].tap()
    app.buttons["Account"].tap()
    let link = app.webViews.links["Favorites"]
    wait(link)
    link.tap()
    gone(app.buttons["back"])
    wait(game(app, "Chess"))
    wait(control(app, "Favorite Chess"))
    XCTAssertTrue(app.tabBars.buttons["Games"].isSelected)
    shot("favorites")

    app.tabBars.buttons["You"].tap()
    app.buttons["Account"].tap()
    wait(link)
    await scrollAndTap(app, app.webViews.buttons["Sign out"])
    wait(app.buttons["signin"])
    app.tabBars.buttons["Games"].tap()
    wait(search(app))
  }

  func testSignInFromHomeKeepsFavorites() async throws {
    _ = try await Player.signedIn("Dev")
    let app = launch(nil, chat: false)
    await search(app, for: "reversi")
    let heart = control(app, "Favorite Reversi")
    wait(heart)
    heart.tap()
    let loved = app.webViews.switches["Favorites"]
    wait(loved)
    loved.tap()
    let signIn = app.webViews.links["Sign in"]
    wait(signIn)
    signIn.tap()
    wait(app.buttons["back"])
    let email = find(app, "Continue with email")
    wait(email)
    email.tap()
    wait(app.webViews.staticTexts["Development sign-in"])
    app.webViews.buttons["Sign in"].tap()
    gone(app.buttons["back"], 30)
    gone(signIn)
    wait(game(app, "Reversi"))
    XCTAssertTrue(app.tabBars.buttons["Games"].isSelected)
  }
}
