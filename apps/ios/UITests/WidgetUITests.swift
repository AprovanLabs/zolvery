import XCTest

/// Adds the widget to the simulator's Home Screen and plays it there. Driving the Home
/// Screen is slow and fragile, so this runs only when asked: `scripts/test.sh widget`.
final class WidgetUITests: UICase {
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  private func any(_ format: String, _ arg: String) -> XCUIElement {
    home.descendants(matching: .any).matching(NSPredicate(format: format, arg)).firstMatch
  }

  private var standing: XCUIElement { any("identifier == %@", "widget-standing") }

  private func goHome() async {
    XCUIDevice.shared.press(.home)
    await pause(1.5)
  }

  /// Goes to the Home Screen page that holds the widget. Leaving the app returns to the
  /// page of its icon, which may come after the widget's.
  private func findWidget() async {
    await goHome()
    let widget = home.icons.matching(NSPredicate(format: "identifier == 'Zolvery' AND value == 'Widget'")).firstMatch
    func here() -> Bool { widget.exists && widget.frame.width > 0 }
    for _ in 0..<3 where !here() {
      home.swipeRight()
      await pause()
    }
    for _ in 0..<5 where !here() {
      home.swipeLeft()
      await pause()
    }
  }

  private func addWidget() async {
    await goHome()
    if standing.exists { return }
    // The strip between the page dots and the dock is usually empty.
    home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.86)).press(forDuration: 2)
    await pause()
    wait(home.buttons["Edit"])
    home.buttons["Edit"].tap()
    wait(home.buttons["Add Widget"])
    home.buttons["Add Widget"].tap()
    let search = home.searchFields["Search Widgets"]
    wait(search)
    await pause()
    search.tap()
    search.typeText("Zolvery")
    let found = home.cells["Zolvery"]
    wait(found)
    found.tap()
    let add = home.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch
    wait(add)
    await pause(2)
    shot("widget-gallery")
    add.tap()
    await pause(2)
    wait(home.buttons["Done"])
    home.buttons["Done"].tap()
  }

  private func removeWidget() async {
    await findWidget()
    guard standing.exists else { return }
    standing.press(forDuration: 1.5)
    let remove = home.buttons["Remove Widget"]
    guard remove.waitForExistence(timeout: 5) else { return }
    remove.tap()
    let sure = home.alerts.buttons["Remove"]
    if sure.waitForExistence(timeout: 5) { sure.tap() }
    await pause()
  }

  func testPlaysOnTheHomeScreen() async throws {
    try XCTSkipIf(env["ZOLVERY_WIDGET"] == nil, "Only runs when asked")
    executionTimeAllowance = 240
    var app = launch(nil, chat: false)
    wait(app.buttons["category-all"])
    await addWidget()
    wait(standing)
    let start = standing.label
    let name = String(start.split(separator: ".")[0])
    shot("widget-home")

    // A tap on the board plays without leaving the Home Screen.
    let cells = home.buttons.matching(identifier: "widget-cell")
    wait(cells.firstMatch)
    let before = (0..<cells.count).map { cells.element(boundBy: $0).label }
    cells.firstMatch.tap()
    await pause(4)
    XCTAssertNotEqual(app.state, .runningForeground)
    wait(standing)
    let after = (0..<cells.count).map { cells.element(boundBy: $0).label }
    XCTAssertTrue(after != before || standing.label != start, "The tap changed nothing")
    shot("widget-played")
    home.buttons["New game"].tap()
    await pause(3)
    XCTAssertEqual(standing.label, start)

    // The bar opens the game in the app.
    standing.tap()
    XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20))
    wait(app.buttons["back"])
    wait(find(app, name))
    shot("widget-opened")

    // Where age rules apply, the widget waits for the app.
    app.terminate()
    app = launch(nil, chat: false, ["ZOLVERY_AGE": "10", "ZOLVERY_WIDGET_AGE": "fail"])
    wait(app.staticTexts["Zolvery is for ages 13 and up"])
    await findWidget()
    let locked = any("label CONTAINS %@", "Tap to play")
    wait(locked)
    XCTAssertFalse(standing.exists)
    shot("widget-locked")

    app.terminate()
    app = launch(nil, chat: false, reset: false, ["ZOLVERY_AGE": "18"])
    wait(app.buttons["category-all"])
    await findWidget()
    wait(standing)
    gone(locked)

    await removeWidget()
    app.terminate()
    _ = launch(nil, chat: false, ["ZOLVERY_WIDGET_AGE": "none"])
  }
}
