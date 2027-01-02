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
