import Foundation

enum ListenState: String { case on, off, blocked, none }

/// What a recognizer reports.
enum Speech: Equatable {
  /// The words of the current request so far.
  case words(String)
  /// The request ended by itself, with its last words if it has any.
  case ended(String?)
  /// Listening can't go on.
  case lost(ListenState)
}

/// A microphone and a recognizer that takes one request at a time.
@MainActor
protocol Ears: AnyObject {
  /// Asks the player for permission if needed. `.on` means listening may start.
  func allow() async -> ListenState
  /// Starts capturing and the first request.
  func start(_ hints: [String], _ tell: @escaping (Speech) -> Void) -> ListenState
  /// Replaces the request with a fresh one.
  func next(_ hints: [String])
  func stop()
}

/// Turns speech into phrases for one page at a time.
@MainActor
final class Listener {
  enum Place { case shown, hidden, gone }

  var ears: Ears
  var place: (WebHost) -> Place = { _ in .shown }
  /// Quiet that ends a phrase, and the longest a phrase runs.
  var quiet = 1.0
  var longest = 15.0
  /// Requests in a row that end within `brief` before giving up.
  var tries = 5
  var brief = 1.0

  private final class Session {
    let host: WebHost
    var hints: [String]
    var live = false
    var waiting: [CheckedContinuation<ListenState, Never>] = []
    var words = ""
    var began = Date()
    var quick = 0
    var pause: Task<Void, Never>?
    var cap: Task<Void, Never>?

    init(_ host: WebHost, _ hints: [String]) {
      self.host = host
      self.hints = hints
    }

    func answer(_ s: ListenState) {
      for w in waiting { w.resume(returning: s) }
      waiting = []
    }

    func clear() {
      pause?.cancel()
      cap?.cancel()
      pause = nil
      cap = nil
      words = ""
    }
  }

  private var now: Session?
  private var sent: Task<Void, Never>?

  init(ears: Ears) { self.ears = ears }

  var listening: Bool { now?.live == true }

  func listen(_ host: WebHost, _ on: Bool, _ hints: [String] = []) async -> ListenState {
    let mine = now?.host === host ? now : nil
    guard on else {
      if mine != nil { end() }
      return .off
    }
    guard place(host) == .shown else { return .off }
    let s: Session
    if let mine {
      s = mine
      if !hints.isEmpty { s.hints = hints }
      if s.live { return .on }
    } else {
      halt()
      s = Session(host, hints)
      now = s
      Task { await begin(s) }
    }
    return await withCheckedContinuation { s.waiting.append($0) }
  }

  private func begin(_ s: Session) async {
    guard now === s else { return }
    var state = await ears.allow()
    guard now === s else { return }
    if state == .on, place(s.host) != .shown { state = .off }
    if state == .on {
      s.began = Date()
      state = ears.start(s.hints) { [weak self, weak s] speech in
        guard let self, let s, now === s, s.live else { return }
        hear(speech, s)
      }
    }
    Journal.note("listen: \(state.rawValue)")
    if state == .on { s.live = true } else { now = nil }
    s.answer(state)
  }

  /// Stops listening and tells the page.
  func halt(_ why: ListenState = .off) {
    guard let s = now else { return }
    let live = s.live
    end()
    guard live else { return }
    Journal.note("listening stopped: \(why.rawValue)")
    send(["stopped": why.rawValue], s) { [weak self] in self?.now?.host !== s.host }
  }

  /// Stops listening for a document that is gone.
  func drop(_ host: WebHost) {
    if now?.host === host { end() }
  }

  /// Stops listening when its page is no longer in front.
  func look() {
    guard let s = now else { return }
    switch place(s.host) {
    case .shown: break
    case .hidden: halt()
    case .gone: end()
    }
  }

  private func end() {
    guard let s = now else { return }
    now = nil
    s.clear()
    if s.live { ears.stop() }
    s.live = false
    s.answer(.off)
  }

  // MARK: Phrases

  private func hear(_ speech: Speech, _ s: Session) {
    switch speech {
    case .words(let text):
      let text = trim(text, 500)
      guard !text.isEmpty, text != s.words else { return }
      s.words = text
      s.quick = 0
      tell(["text": text], s)
      s.pause?.cancel()
      s.pause = after(quiet, s) { $0.cut(s) }
      if s.cap == nil { s.cap = after(longest, s) { $0.cut(s) } }
    case .ended(let text):
      let last = trim(text, 500)
      if !last.isEmpty { s.words = last }
      if !s.words.isEmpty {
        s.quick = 0
        return cut(s)
      }
      s.quick = Date().timeIntervalSince(s.began) < brief ? s.quick + 1 : 0
      if s.quick >= tries { return halt() }
      if s.quick == 0 { return next(s) }
      s.pause = after(brief * 0.3 * Double(s.quick), s) { $0.next(s) }
    case .lost(let why):
      halt(why)
    }
  }

  /// Ends the phrase and starts over.
  private func cut(_ s: Session) {
    let text = s.words
    next(s)
    if !text.isEmpty { tell(["text": text, "final": true], s) }
  }

  private func next(_ s: Session) {
    s.clear()
    s.began = Date()
    ears.next(s.hints)
  }

  private func after(
    _ seconds: Double, _ s: Session, _ run: @escaping (Listener) -> Void
  ) -> Task<Void, Never> {
    Task { [weak self] in
      try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
      guard !Task.isCancelled, let self, now === s else { return }
      run(self)
    }
  }

  // MARK: Events

  private func tell(_ data: [String: Any], _ s: Session) {
    send(data, s) { [weak self] in self?.now === s }
  }

  /// Delivers events one at a time, in order.
  private func send(_ data: [String: Any], _ s: Session, while wanted: @escaping () -> Bool) {
    let before = sent
    sent = Task { [weak self] in
      await before?.value
      guard wanted() else { return }
      let taken = await s.host.send("heard", data)
      if !taken, let self, now === s { end() }
    }
  }
}
