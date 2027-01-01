import WebKit
import XCTest

@testable import Zolvery

@MainActor
private final class FakeEars: Ears {
  var allowed = ListenState.on
  var starts = ListenState.on
  var holding = false
  var held: [CheckedContinuation<Void, Never>] = []
  var asked = 0
  var on = false
  var requests: [[String]] = []
  var tell: ((Speech) -> Void)?

  func allow() async -> ListenState {
    asked += 1
    if holding { await withCheckedContinuation { held.append($0) } }
    return allowed
  }
  func grant() {
    holding = false
    for h in held { h.resume() }
    held = []
  }
  func start(_ hints: [String], _ tell: @escaping (Speech) -> Void) -> ListenState {
    guard starts == .on else { return starts }
    on = true
    self.tell = tell
    requests = [hints]
    return .on
  }
  func next(_ hints: [String]) { requests.append(hints) }
  func stop() { on = false }
}

@MainActor
final class ListenerTests: XCTestCase {
  private let site = Site(origin: URL(string: "https://zolvery.com")!)
  private var ears: FakeEars!
  private var listener: Listener!
  private var hosts: [WebHost] = []

  override func setUp() async throws {
    ears = FakeEars()
    listener = Listener(ears: ears)
    listener.quiet = 0.2
    listener.brief = 0.2
  }

  override func tearDown() async throws {
    listener.halt()
    for h in hosts { h.close() }
    hosts = []
  }

  private func parse(_ args: String, _ s: Surface = .app) -> Result<Call, BridgeError> {
    Bridge.parse(#"{"v":2,"call":"listen","args":\#(args)}"#, site: site, surface: s)
  }

  func testParsing() {
    XCTAssertEqual(parse(#"{"on":true}"#), .success(.listen(on: true, hints: [])))
    XCTAssertEqual(parse(#"{"on":false}"#), .success(.listen(on: false, hints: [])))
    for bad in ["{}", #"{"on":"true"}"#, #"{"on":1}"#, #"{"on":null}"#] {
      XCTAssertEqual(parse(bad), .failure(.invalid), bad)
    }
    XCTAssertEqual(parse(#"{"on":true}"#, .chat), .failure(.unsupported))
    XCTAssertFalse(Bridge.capabilities(.chat).contains("listen"))

    for odd in [#""Roll""#, "7", "null", "{}"] {
      XCTAssertEqual(parse(#"{"on":true,"hints":\#(odd)}"#), .success(.listen(on: true, hints: [])))
    }
    let long = String(repeating: "a", count: 81)
    let wide = String(repeating: "😀", count: 41)
    XCTAssertEqual(
      parse(#"{"on":true,"hints":["Roll","",3,null,"\#(long)","\#(wide)","Pass"]}"#),
      .success(.listen(on: true, hints: ["Roll", "Pass"])))
    let many = (0..<50).map { "m\($0)" }
    let json = String(decoding: try! JSONEncoder().encode(many), as: UTF8.self)
    XCTAssertEqual(
      parse(#"{"on":true,"hints":\#(json)}"#), .success(.listen(on: true, hints: Array(many.prefix(40)))))
  }

  func testOnlyTheAppAsksForTheMicrophone() throws {
    XCTAssertNotNil(Bundle.main.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription"))
    XCTAssertNotNil(Bundle.main.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription"))
    let plugins = try XCTUnwrap(Bundle.main.builtInPlugInsURL)
    let found = try FileManager.default.contentsOfDirectory(at: plugins, includingPropertiesForKeys: nil)
    XCTAssertFalse(found.isEmpty)
    for url in found {
      let b = try XCTUnwrap(Bundle(url: url))
      XCTAssertNil(b.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription"), url.lastPathComponent)
      XCTAssertNil(b.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription"))
    }
  }

  // MARK: Pages

  private func fill(_ h: WebHost) async throws {
    let html = """
      <script>
      window.got = []; window.take = true;
      window.call = (call, args) => webkit.messageHandlers.zolveryBridge
        .postMessage(JSON.stringify({v: 2, call, args})).then(JSON.parse);
      window.__zolveryBridge = { receive(e) { got.push(JSON.parse(e).data); return take; } };
      call('hello', {versions: [2]});
      </script>
      """
    h.view.loadHTMLString(html, baseURL: h.site.url("/play/chess"))
    try await until { h.greeted }
  }

  private func page() async throws -> WebHost {
    let h = WebHost(site: site, surface: .app, store: .nonPersistent())
    hosts.append(h)
    h.onGone = { [weak self, weak h] in if let h { self?.listener.drop(h) } }
    h.onCall = { [weak self, weak h] call in
      guard let self, let h, case .listen(let on, let hints) = call else { return .success([:]) }
      return .success(["state": (await listener.listen(h, on, hints)).rawValue])
    }
    try await fill(h)
    return h
  }

  private func js(_ h: WebHost, _ code: String) async throws -> Any? {
    try await h.view.callAsyncJavaScript(code, contentWorld: .page)
  }

  private func got(_ h: WebHost) async throws -> [String] {
    try await Task.sleep(nanoseconds: 100_000_000)
    let all = try await js(h, "return got") as? [[String: Any]] ?? []
    return all.map { e in
      if let s = e["stopped"] as? String { return "stopped \(s)" }
      return (e["text"] as? String ?? "") + (e["final"] as? Bool == true ? "." : "")
    }
  }

  private func until(_ ok: () -> Bool, line: UInt = #line) async throws {
    for _ in 0..<200 {
      if ok() { return }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    XCTFail("timed out", line: line)
  }

  private func expect(_ h: WebHost, _ want: [String], line: UInt = #line) async throws {
    var seen = try await got(h)
    for _ in 0..<20 where seen.count < want.count { seen = try await got(h) }
    XCTAssertEqual(seen, want, line: line)
  }

  // MARK: Calls

  func testCallsKeepTheirOrder() async throws {
    let h = try await page()
    let r = try await js(
      h,
      """
      const run = (ons) => Promise.all(ons.map((on) => call('listen', {on})))
        .then((all) => all.map((r) => r.result.state).join(' '));
      return [await run([true, false, true, false]), await run([false, true, false, true])];
      """) as? [String]
    XCTAssertTrue(r?[0].hasSuffix(" off") == true)
    XCTAssertTrue(r?[1].hasSuffix(" on") == true)
    XCTAssertTrue(ears.on)
  }

  func testStopCancelsAPendingStart() async throws {
    let h = try await page()
    ears.holding = true
    let first = Task { await listener.listen(h, true) }
    try await until { !self.ears.held.isEmpty }
    let stopped = await listener.listen(h, false)
    let answer = await first.value
    XCTAssertEqual([stopped, answer], [.off, .off])
    ears.grant()
    try await expect(h, [])
    XCTAssertFalse(ears.on)
    XCTAssertTrue(ears.requests.isEmpty)
  }

  func testAnswers() async throws {
    let h = try await page()
    var a = await listener.listen(h, false)
    XCTAssertEqual(a, .off)
    XCTAssertEqual(ears.asked, 0)
    for s in [ListenState.blocked, .none] {
      ears.allowed = s
      a = await listener.listen(h, true)
      XCTAssertEqual(a, s)
    }
    ears.allowed = .on
    ears.starts = .off
    a = await listener.listen(h, true)
    XCTAssertEqual(a, .off)
    ears.starts = .on
    a = await listener.listen(h, true, ["Roll"])
    XCTAssertEqual(a, .on)
    a = await listener.listen(h, true, ["Pass"])
    XCTAssertEqual(a, .on)
    XCTAssertEqual(ears.requests, [["Roll"]])
    ears.tell?(.ended(nil))
    try await until { self.ears.requests.count == 2 }
    XCTAssertEqual(ears.requests.last, ["Pass"])
  }

  func testOneSessionAtATime() async throws {
    let a = try await page()
    let b = try await page()
    _ = await listener.listen(a, true)
    _ = await listener.listen(b, false)
    XCTAssertTrue(ears.on)
    _ = await listener.listen(b, true)
    try await expect(a, ["stopped off"])
    XCTAssertTrue(ears.on)
  }

  // MARK: Phrases

  func testPhrases() async throws {
    let h = try await page()
    _ = await listener.listen(h, true)
    ears.tell?(.words(" "))
    ears.tell?(.words("pawn"))
    ears.tell?(.words("pawn"))
    ears.tell?(.words("pawn to e4"))
    try await expect(h, ["pawn", "pawn to e4", "pawn to e4."])
    XCTAssertEqual(ears.requests.count, 2)

    ears.tell?(.words("cancel"))
    ears.tell?(.ended(nil))
    ears.tell?(.ended("yes"))
    try await expect(h, ["pawn", "pawn to e4", "pawn to e4.", "cancel", "cancel.", "yes."])

    ears.tell?(.words("dropped"))
    try await expect(h, ["pawn", "pawn to e4", "pawn to e4.", "cancel", "cancel.", "yes.", "dropped"])
    _ = await listener.listen(h, false)
    ears.tell?(.words("late"))
    try await Task.sleep(nanoseconds: 300_000_000)
    let last = try await got(h).last
    XCTAssertEqual(last, "dropped")
    XCTAssertFalse(ears.on)
  }

  func testLongPhrasesAreCut() async throws {
    listener.quiet = 5
    listener.longest = 0.3
    let h = try await page()
    _ = await listener.listen(h, true)
    ears.tell?(.words("and"))
    try await Task.sleep(nanoseconds: 150_000_000)
    ears.tell?(.words("and then"))
    try await expect(h, ["and", "and then", "and then."])
  }

  func testGivesUpAfterQuickFailures() async throws {
    let h = try await page()
    _ = await listener.listen(h, true)
    for n in 1..<5 {
      ears.tell?(.ended(nil))
      try await until { self.ears.requests.count == n + 1 }
    }
    XCTAssertTrue(ears.on)
    ears.tell?(.ended(nil))
    try await expect(h, ["stopped off"])
    XCTAssertFalse(ears.on)
  }

  func testStopsWhenThePageIsNotListening() async throws {
    let h = try await page()
    _ = try await js(h, "take = false")
    _ = await listener.listen(h, true)
    ears.tell?(.words("hello"))
    try await until { !self.ears.on }
  }

  // MARK: Lifecycle

  func testStopsWithTheDocument() async throws {
    let h = try await page()
    _ = await listener.listen(h, true)
    h.view.loadHTMLString("<p>next</p>", baseURL: site.url("/play/go"))
    try await until { !self.ears.on }

    try await fill(h)
    _ = await listener.listen(h, true)
    h.webView(h.view, didFail: nil, withError: URLError(.timedOut))
    XCTAssertFalse(ears.on)

    _ = await listener.listen(h, true)
    h.webViewWebContentProcessDidTerminate(h.view)
    XCTAssertFalse(ears.on)

    _ = await listener.listen(h, true)
    ears.tell?(.lost(.blocked))
    XCTAssertFalse(ears.on)

    _ = await listener.listen(h, true)
    h.close()
    XCTAssertFalse(ears.on)
  }

  func testStopsWhenTheAppLeavesThePage() async throws {
    let model = AppModel.shared
    let real = model.listener.ears
    model.listener.ears = ears
    defer {
      model.open("/")
      model.listener.ears = real
    }
    model.open("/")
    let h = try await page()
    model.pages[.games] = [Page(host: h, signingIn: false, start: "/play/chess")]

    var stops = 0
    func start() async throws {
      try await expect(h, Array(repeating: "stopped off", count: stops))
      stops += 1
      let r = await model.listener.listen(h, true)
      XCTAssertEqual(r, .on)
    }

    try await start()
    model.away()
    XCTAssertFalse(ears.on)
    try await expect(h, ["stopped off"])

    try await start()
    let over = try await page()
    model.pages[.games]?.append(Page(host: over, signingIn: false, start: "/play/reversi"))
    XCTAssertFalse(ears.on)
    let hidden = await model.listener.listen(h, true)
    XCTAssertEqual(hidden, .off)
    model.pop(try XCTUnwrap(model.top), .games)

    try await start()
    model.tab = .turns
    XCTAssertFalse(ears.on)
    model.tab = .games

    try await start()
    _ = try await js(h, "await call('unavailable', {reason: 'offline', message: ''})")
    model.listener.look()
    XCTAssertFalse(ears.on)
    try await expect(h, Array(repeating: "stopped off", count: 4))
    h.problem = nil

    try await start()
    model.pop(try XCTUnwrap(model.top), .games)
    XCTAssertFalse(ears.on)
  }
}
