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
    await pause()
    shot("search-tag")
  }

  func testFavorites() async throws {
    let wren = try await Player.signedIn("Wren")
    try await wren.favorite("chess")

    let app = launch(wren, chat: false)
    let mine = app.buttons["category-favorites"]
    wait(mine)
    mine.tap()
    wait(app.buttons["open-chess"])
    wait(app.staticTexts["1 game"])
  }
}
