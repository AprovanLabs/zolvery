import XCTest

/// Signs in through the system sheet. `scripts/test.sh` puts a stand-in for the
/// server's side in front of the local server.
final class HandoffTests: UICase {
  private var origin: String { env["ZOLVERY_HANDOFF"] ?? "" }
  private let sheet = XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")

  override func setUpWithError() throws {
    try super.setUpWithError()
    try XCTSkipIf(env["ZOLVERY_HANDOFF"] == nil, "Run scripts/test.sh to start the sign-in stand-in")
  }

  private func open(_ who: Player?) -> XCUIApplication {
    let app = launch(who, chat: false, ["ZOLVERY_ORIGIN": origin])
    wait(app.tabBars.buttons["You"])
    app.tabBars.buttons["You"].tap()
    return app
  }

  private func begin(_ app: XCUIApplication) {
    let go = app.webViews.descendants(matching: .any).matching(
      NSPredicate(format: "label BEGINSWITH 'Continue' OR label == 'Try again'")
    ).firstMatch
    wait(go)
    go.tap()
    wait(sheet.buttons["Sign in"])
  }

  /// Taps where `e` is on screen. XCTest can still think the sheet's process is in
  /// the background after the sheet reopens, and `e.tap()` then opens that process
  /// as an app of its own, which sends Zolvery to the background.
  private func tapInSheet(_ app: XCUIApplication, _ e: XCUIElement, line: UInt = #line) async {
    wait(e, line: line)
    var at = e.frame
    for _ in 0..<10 {
      await pause(0.4)
      let now = e.frame
      if now == at { break }
      at = now
    }
    app.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: at.midX, dy: at.midY)).tap()
  }

  private var cancel: XCUIElement {
    sheet.buttons.matching(
      NSPredicate(format: "label IN {'Cancel', 'Close', 'Done'} OR identifier == 'Close'")
    ).firstMatch
  }

  private func counts() async throws -> [String: Int] {
    let (data, _) = try await URLSession.shared.data(from: URL(string: origin + "/__handoff")!)
    return try JSONDecoder().decode([String: Int].self, from: data)
  }

  func testSignInThroughTheSheet() async throws {
    _ = try await Player.signedIn("Dev")
    let before = try await counts()
    let app = open(nil)
    wait(app.buttons["signin"])
    app.buttons["signin"].tap()

    // Cancelling leaves the page where it was.
    begin(app)
    await pause()
    shot("handoff-sheet")
    if !cancel.waitForExistence(timeout: 10) { print(sheet.debugDescription) }
    wait(cancel, 2)
    await tapInSheet(app, cancel)
    gone(sheet.buttons["Sign in"])
    wait(find(app, "Continue"))
    XCTAssertTrue(app.buttons["back"].exists)

    // An error from the sheet is explained on the page.
    begin(app)
    await tapInSheet(app, sheet.links["Expire this sign-in"])
    gone(sheet.buttons["Sign in"])
    wait(find(app, "That sign-in took too long"))
    shot("handoff-expired")

    begin(app)
    await tapInSheet(app, sheet.buttons["Sign in"])
    wait(app.staticTexts["who"])
    XCTAssertEqual(app.staticTexts["who"].label, "Dev")
    gone(app.buttons["back"])

    let after = try await counts()
    XCTAssertEqual(after["sheets"]! - before["sheets"]!, 3)
    XCTAssertEqual(after["finished"]! - before["finished"]!, 1)
    XCTAssertEqual(after["refused"], before["refused"])
    XCTAssertEqual(after["leaked"], 0, "The web view loaded the sheet's address itself")
  }

  func testDeleteThroughTheSheet() async throws {
    let dev = try await Player.signedIn("Dev")
    let before = try await counts()
    let app = open(dev)
    wait(app.buttons["Delete account"])
    app.buttons["Delete account"].tap()
    let confirm = app.webViews.buttons["Delete permanently"]
    await scrollAndTap(app, confirm)
    wait(sheet.buttons["Sign in"])

    // Cancelling deletes nothing and leaves the button usable.
    await tapInSheet(app, cancel)
    gone(sheet.buttons["Sign in"])
    await scrollAndTap(app, confirm)
    wait(sheet.buttons["Sign in"])

    // A deletion left half done stays on the page that finishes it.
    await tapInSheet(app, sheet.links["Delete only partly"])
    let rest = app.webViews.descendants(matching: .any)["Remove my email"].firstMatch
    wait(rest)
    await pause(2)
    XCTAssertTrue(rest.exists)
    rest.tap()
    wait(sheet.buttons["Sign in"])
    await tapInSheet(app, sheet.buttons["Sign in"])
    wait(app.buttons["signin"])
    gone(app.buttons["back"])
    let after = try await counts()
    XCTAssertEqual(after["finished"]! - before["finished"]!, 2)
    XCTAssertEqual(after["refused"], before["refused"])
    XCTAssertEqual(after["leaked"], 0, "The web view loaded the sheet's address itself")
    XCTAssertNotEqual(
      XCUIApplication(bundleIdentifier: "com.apple.mobilesafari").state, .runningForeground)
  }
}
