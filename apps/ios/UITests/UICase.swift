import XCTest

/// Drives the app against a local server. `scripts/test.sh` starts both.
@MainActor
class UICase: XCTestCase {
  nonisolated var env: [String: String] { ProcessInfo.processInfo.environment }

  override func setUpWithError() throws {
    continueAfterFailure = false
    try XCTSkipIf(env["ZOLVERY_ORIGIN"] == nil, "Run scripts/test.sh to start a local server")
  }

  func launch(_ who: Player?, chat: Bool = true, reset: Bool = true, _ more: [String: String] = [:])
    -> XCUIApplication
  {
    let app = XCUIApplication()
    var e = ["ZOLVERY_ORIGIN": Player.origin, "ZOLVERY_KNOWN": "1"]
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

  func button(_ app: XCUIApplication, id prefix: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", prefix)).firstMatch
  }

  /// The first page after a simulator boots can take over half a minute on a CI runner.
  static var cold = true

  func wait(_ e: XCUIElement, _ seconds: TimeInterval = 30, line: UInt = #line) {
    let limit = UICase.cold ? max(seconds, 90) : seconds
    if e.waitForExistence(timeout: limit) {
      UICase.cold = false
    } else {
      shot("failed-\(line)")
      print(XCUIApplication().debugDescription)
      XCTFail("Missing \(e)", line: line)
    }
  }

  func gone(_ e: XCUIElement, _ seconds: TimeInterval = 15, line: UInt = #line) {
    if !e.waitForNonExistence(timeout: seconds) {
      shot("failed-\(line)")
      print(XCUIApplication().debugDescription)
      XCTFail("Still there: \(e)", line: line)
    }
  }

  /// Scrolls the page until `e` is on screen and has stopped moving, then taps it.
  func scrollAndTap(_ app: XCUIApplication, _ e: XCUIElement, line: UInt = #line) async {
    wait(e, line: line)
    let page = app.webViews.firstMatch
    var last = CGRect.null
    for _ in 0..<20 {
      let view = page.frame.insetBy(dx: -2, dy: -2)
      let at = e.frame
      if view.contains(at) && e.isHittable {
        if at == last { return e.tap() }
        last = at
        await pause(0.4)
      } else {
        last = .null
        if at.midY < view.minY {
          page.swipeDown()
        } else {
          page.swipeUp()
        }
      }
    }
    if e.isHittable { return e.tap() }
    shot("failed-\(line)")
    print(app.debugDescription)
    XCTFail("Can't scroll to \(e)", line: line)
  }

  /// Waits on a timer, since XCTest sometimes cancels the task a test runs in.
  func pause(_ s: Double = 1) async {
    await withCheckedContinuation { c in
      DispatchQueue.main.asyncAfter(deadline: .now() + s) { c.resume() }
    }
  }

  // MARK: Home

  /// A control on the page with this name, however the page draws it.
  func control(_ app: XCUIApplication, _ name: String) -> XCUIElement {
    app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name))
      .firstMatch
  }

  /// The search field at the top of home.
  func search(_ app: XCUIApplication) -> XCUIElement { app.webViews.searchFields["Search games"] }

  /// A game's row in the catalog.
  func game(_ app: XCUIApplication, _ name: String) -> XCUIElement {
    app.webViews.links.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
  }

  func search(_ app: XCUIApplication, for text: String) async {
    let field = search(app)
    wait(field)
    field.tap()
    wait(app.webViews.buttons["Cancel"])
    await pause()
    app.typeText(text + "\n")
    await pause(1.5)
  }

  /// Opens a page of the site as a link from outside would.
  func open(_ app: XCUIApplication, _ path: String) {
    var c = URLComponents(string: "zolvery://open")!
    c.queryItems = [URLQueryItem(name: "path", value: path)]
    app.open(c.url!)
  }

  func board(_ app: XCUIApplication, _ col: Int = 4) -> XCUIElement {
    find(app, "Column \(col), row 6,")
  }

  func drop(_ app: XCUIApplication, _ col: Int) async {
    let cell = board(app, col)
    wait(cell)
    await pause(0.5)
    cell.tap()
  }

  /// Has the stand-in for Messages fill in the page's name form with `ZOLVERY_GUEST`.
  func enterName(_ app: XCUIApplication) {
    wait(app.webViews.textFields.firstMatch)
    app.buttons["enter-name"].tap()
  }
}
