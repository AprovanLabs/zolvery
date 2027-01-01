import XCTest

/// Tries the real extension inside the simulator's Messages app. That app changes
/// between iOS versions, so this records what it finds and runs only when asked.
@MainActor
final class MessagesTests: XCTestCase {
  let env = ProcessInfo.processInfo.environment
  let messages = XCUIApplication(bundleIdentifier: "com.apple.MobileSMS")

  func shot(_ name: String) {
    guard let dir = env["ZOLVERY_SHOTS"] else { return }
    try? XCUIScreen.main.screenshot().pngRepresentation.write(
      to: URL(fileURLWithPath: "\(dir)/messages-\(name).png"))
    try? messages.debugDescription.write(
      toFile: "\(dir)/messages-\(name).txt", atomically: true, encoding: .utf8)
  }

  func note(_ text: String) {
    print("[messages] \(text)")
    guard let dir = env["ZOLVERY_SHOTS"] else { return }
    let file = URL(fileURLWithPath: "\(dir)/messages-outcome.txt")
    let old = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
    try? (old + text + "\n").write(to: file, atomically: true, encoding: .utf8)
  }

  func pause(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }

  func any(_ format: String, _ args: String...) -> XCUIElement {
    messages.descendants(matching: .any).matching(NSPredicate(format: format, argumentArray: args))
      .firstMatch
  }

  func button(_ label: String) -> XCUIElement {
    messages.buttons.matching(NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", label, label))
      .firstMatch
  }

  func tapFirst(_ labels: [String]) -> Bool {
    for l in labels {
      let b = button(l)
      if b.exists && b.isHittable {
        b.tap()
        return true
      }
    }
    return false
  }

  /// Messages often calls visible things untappable, so this taps where they are.
  func tap(_ e: XCUIElement) {
    let f = e.frame
    messages.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: f.midX, dy: f.midY)).tap()
  }

  func onScreen(_ e: XCUIElement) -> Bool {
    guard e.exists else { return false }
    let f = e.frame
    return !f.isEmpty && messages.frame.insetBy(dx: 0, dy: 40).contains(CGPoint(x: f.midX, y: f.midY))
  }

  var game: XCUIElement { button("game-four-in-a-row") }
  /// Messages' own send button is also labeled "Send", so match the words.
  var send: XCUIElement {
    messages.buttons.matching(
      NSPredicate(format: "label IN %@", ["Send invite", "Send move", "Send result", "Send rematch"])
    ).firstMatch
  }

  func openExtension() async -> Bool {
    if !tapFirst(["add", "Apps", "add button", "plus"]) {
      messages.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.94)).tap()
    }
    await pause(3)
    shot("3-menu")

    let entry = any("label == %@ OR identifier ENDSWITH %@", "Zolvery", "app.aprovan.zolvery.messages")
    if !entry.waitForExistence(timeout: 2), tapFirst(["More"]) { await pause(2) }
    for _ in 0..<5 where !onScreen(entry) {
      let from = messages.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.75))
      from.press(
        forDuration: 0.05,
        thenDragTo: messages.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.3)))
      await pause(1.5)
    }
    shot("4-list")
    guard entry.exists else { return false }
    tap(entry)
    return game.waitForExistence(timeout: 15)
  }

  /// Finishes sending when Messages left the bubble in the compose field.
  func finishSending(_ what: String) async {
    let held = any("identifier == %@", "sendButton")
    if held.waitForExistence(timeout: 3) {
      note("\(what): Messages accepted it and held it in the compose field")
      tap(held)
      await pause(4)
    } else {
      note("\(what): Messages sent it at once")
    }
  }

  func testInMessages() async throws {
    try XCTSkipIf(env["ZOLVERY_MESSAGES"] == nil, "Only runs when asked")
    if let dir = env["ZOLVERY_SHOTS"] {
      try? FileManager.default.removeItem(atPath: "\(dir)/messages-outcome.txt")
    }
    let ada = try await Player.signedIn("Alex")
    let sam = try await Player.signedIn("Sam")
    let app = XCUIApplication()
    app.launchEnvironment = [
      "ZOLVERY_ORIGIN": Player.origin, "ZOLVERY_RESET": "1", "ZOLVERY_SESSION": ada.token,
    ]
    app.launch()
    _ = app.staticTexts["Playing as Alex"].waitForExistence(timeout: 20)

    messages.launch()
    await pause(6)
    shot("1-open")
    for _ in 0..<3 where tapFirst(["Continue", "OK", "Not Now", "Cancel", "Close"]) {
      await pause(2)
    }
    let cell = messages.cells.firstMatch
    if !button("add").exists, cell.waitForExistence(timeout: 10) { cell.tap() }
    await pause(4)
    _ = tapFirst(["Continue", "OK", "Not Now"])
    shot("2-chat")

    // The first launch after an install sometimes falls back to the keyboard.
    var opened = await openExtension()
    if !opened {
      note("The extension didn't open on the first try")
      opened = await openExtension()
    }
    await pause(2)
    shot("5-extension")
    guard opened else { return XCTFail("The extension didn't show games in Messages") }
    tap(game)
    _ = send.waitForExistence(timeout: 20)
    await pause(2)
    shot("6-invite")
    guard send.exists else { return XCTFail("The extension didn't open a table") }
    tap(send)
    await pause(5)
    shot("7-sent")
    await finishSending("Invite from the button")
    shot("8-invite-sent")

    let mine = try await ada.tables()
    guard let id = mine.first?["id"] as? String else { return XCTFail("No table") }
    try await sam.post("/api/tables/\(id)/join")
    let open = button("Open board")
    let bubble = any("label CONTAINS %@", "Alex invited you")
    if open.waitForExistence(timeout: 3) {
      tap(open)
    } else if bubble.waitForExistence(timeout: 5) {
      tap(bubble)
    }
    let board = any("label BEGINSWITH %@", "Column 4, row 6,")
    guard board.waitForExistence(timeout: 25) else {
      shot("9-board")
      return XCTFail("No board in Messages")
    }
    await pause(1.5)
    shot("9-board")
    tap(board)
    let refused = any("label == %@", "Tap to send")
    let moved = any("label CONTAINS %@", "Sam's move")
    // Slow simulators can take a while to draw the bubble.
    for _ in 0..<30 where !refused.exists && !moved.exists { await pause(1) }
    await pause(3)
    shot("10-moved")
    let m = try await sam.match(id)
    guard m.seq == 1 else { return XCTFail("The move didn't reach the server") }

    if refused.exists {
      note("Move: Messages refused the automatic send")
      tap(send)
      await pause(5)
      shot("11-tapped")
      await finishSending("Move from the button")
    } else if moved.exists {
      await finishSending("Move, sent automatically after a tap in the web view")
    } else {
      note("Move: no bubble appeared")
      return XCTFail("No bubble after the move")
    }
    shot("12-move-sent")
  }
}
