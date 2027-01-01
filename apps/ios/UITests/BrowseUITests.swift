import XCTest

final class BrowseUITests: UICase {
  func testFilterAndClear() async throws {
    let app = launch(nil, chat: false)
    let filter = app.buttons["filter"]
    wait(filter)
    filter.tap()
    wait(app.buttons["filter-sort-az"])
    await pause()
    shot("filters")

    app.buttons["filter-sort-az"].tap()
    wait(app.buttons["filter-clear"])
    await pause(1.5)
    app.buttons["filter-players-solo"].tap()
    await pause(1.5)
    app.buttons["filter-done"].tap()
    gone(app.buttons["filter-done"])

    let chosen = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'chosen-'"))
    wait(chosen.firstMatch)
    XCTAssertEqual(chosen.count, 2)
    wait(app.staticTexts["results-title"])
    await pause()
    shot("filtered")
    chosen.firstMatch.tap()
    await pause(1.5)
    chosen.firstMatch.tap()
    wait(button(app, id: "featured-"))
  }

  func testSearchUnderstandsTyposAndTags() async throws {
    let app = launch(nil, chat: false)
    let search = app.searchFields.firstMatch
    wait(search)
    search.tap()
    wait(button(app, id: "idea-"))
    shot("search-ideas")

    search.typeText("chesss")
    wait(app.buttons["open-chess"])
    search.typeText("zzzzzzzz\n")
    wait(app.staticTexts["No games found"])
    await pause()
    shot("search-empty")
    app.buttons["notice-action"].tap()
    wait(button(app, id: "featured-"))

    search.tap()
    search.typeText("hidden role")
    let idea = app.buttons["idea-social-deduction"]
    wait(idea)
    await pause()
    idea.tap()
    wait(button(app, id: "chosen-"))
    wait(button(app, id: "open-"))
    gone(app.keyboards.firstMatch)
    await pause()
    shot("search-tag")
  }

  func testLinksOnAGamePageOpenLists() async throws {
    let app = launch(nil, chat: false)
    let search = app.searchFields.firstMatch
    wait(search)
    search.tap()
    search.typeText("chess\n")
    let chess = app.buttons["open-chess"]
    wait(chess)
    chess.tap()

    let tag = app.webViews.links["Capture"]
    wait(tag)
    tag.tap()
    let chosen = button(app, id: "chosen-")
    wait(chosen)
    XCTAssertEqual(chosen.label, "Remove Capture")
    gone(app.buttons["back"])
    await pause()
    shot("linked-tag")

    let first = button(app, id: "open-")
    wait(first)
    first.tap()
    wait(app.webViews.links["Capture"])
    reveal(app, app.webViews.links["See all similar games"]).tap()
    wait(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Games like'")).firstMatch)
    await pause()
    shot("linked-similar")
    chosen.tap()
    wait(button(app, id: "featured-"))
  }

  func testFavorites() async throws {
    let wren = try await Player.signedIn("Wren")
    let app = launch(wren, chat: false)
    let search = app.searchFields.firstMatch
    wait(search)
    search.tap()
    search.typeText("chess\n")
    wait(app.buttons["open-chess"])
    app.buttons["open-chess"].tap()
    let heart = app.webViews.descendants(matching: .any)
      .matching(NSPredicate(format: "label == 'Favorite'")).firstMatch
    wait(heart)
    heart.tap()
    await pause(1.5)
    app.buttons["back"].tap()
    let mine = app.buttons["category-favorites"]
    wait(mine)

    app.tabBars.buttons["You"].tap()
    app.buttons["Account"].tap()
    let link = app.webViews.links["Favorites"]
    wait(link)
    link.tap()
    wait(app.staticTexts["1 game"])
    XCTAssertTrue(mine.isSelected)

    app.tabBars.buttons["You"].tap()
    app.buttons["Account"].tap()
    wait(link)
    reveal(app, app.webViews.buttons["Sign out"]).tap()
    wait(app.buttons["signin"])
    app.tabBars.buttons["Games"].tap()
    wait(button(app, id: "featured-"))
    gone(mine)
  }

  /// Scrolls the page until `e` can be tapped.
  private func reveal(_ app: XCUIApplication, _ e: XCUIElement, line: UInt = #line) -> XCUIElement {
    for _ in 0..<10 where !(e.exists && e.isHittable) { app.webViews.firstMatch.swipeUp() }
    wait(e, line: line)
    return e
  }
}
