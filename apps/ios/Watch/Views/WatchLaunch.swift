#if DEBUG
  import Combine
  import Foundation

  /// Launch settings for simulator tests and recordings, where no iPhone is paired.
  ///   ZOLVERY_WATCH_GATE    open, waiting, tooYoung, or away: stands in for the iPhone
  ///   ZOLVERY_WATCH_KEY     the widget key that stand-in hands over
  ///   ZOLVERY_WATCH_OPEN    a game to open at launch
  ///   ZOLVERY_WATCH_SCRIPT  steps to play by itself, such as "wait:1 crown:3 wait:0.5 play back"
  ///   ZOLVERY_WATCH_DONE    a file written once the script has run, listing what happened when
  ///   ZOLVERY_WATCH_HOLD    1 waits for the file `<done>.go` before the first step
  ///   ZOLVERY_WATCH_TOUCH   0 hides where scripted touches land
  ///   ZOLVERY_RESET         1 forgets everything kept
  ///
  /// Steps: wait:<seconds>, mark:<name>, open:<game>, back, crown:<detents>, aim, tap,
  /// tap:<id>, play, look.
  /// `tap` touches the move a prepared win or run expects, or else the main or middle one.
  /// `tap:<id>` touches that cell. `aim` turns the crown to that move. `play` takes the
  /// one the crown aims at, or the main one.
  /// `look` asks for news of a match, where the friend in `_table_demo1` answers.
  @MainActor
  final class WatchLaunch: ObservableObject {
    static let shared = WatchLaunch()
    static let env = ProcessInfo.processInfo.environment
    /// The target a scripted touch is on.
    @Published var touched: Int?
    weak var play: WatchPlay?
    private var ran = false
    private var events: [[String: Any]] = []

    static var scripted: Bool { env["ZOLVERY_WATCH_SCRIPT"] != nil }

    static func phone(_ shelf: WidgetShelf, _ vault: Vault) -> WatchPhone? {
      if env["ZOLVERY_RESET"] == "1" {
        for k in [WidgetKey.name, WatchModel.gateName, WatchModel.refusedName] { vault.write(k, nil) }
        try? FileManager.default.removeItem(at: shelf.dir)
      }
      guard let gate = env["ZOLVERY_WATCH_GATE"] else { return nil }
      let key = env["ZOLVERY_WATCH_KEY"].map {
        WidgetKey(key: $0, expires: Date().addingTimeInterval(86400).timeIntervalSince1970 * 1000, session: "")
      }
      return StandIn(pass: WatchPass.Gate(rawValue: gate).map { WatchPass(gate: $0, key: key) })
    }

    func felt(_ f: WatchFeel) {
      if Self.scripted, f != .none, f != .select { note(f.rawValue) }
    }

    func run(_ model: WatchModel) async {
      guard !ran else { return }
      ran = true
      if let slug = Self.env["ZOLVERY_WATCH_OPEN"] { await open(slug, model) }
      let done = Self.env["ZOLVERY_WATCH_DONE"]
      if let done, Self.env["ZOLVERY_WATCH_HOLD"] == "1" {
        // Let the screen settle before the camera rolls.
        await pause(1)
        FileManager.default.createFile(atPath: done + ".ready", contents: nil)
        for _ in 0..<600 where !FileManager.default.fileExists(atPath: done + ".go") { await pause(0.05) }
      }
      for step in (Self.env["ZOLVERY_WATCH_SCRIPT"] ?? "").split(separator: " ") {
        let parts = step.split(separator: ":", maxSplits: 1).map(String.init)
        let arg = parts.count > 1 ? parts[1] : ""
        switch parts[0] {
        case "wait": await pause(Double(arg) ?? 1)
        case "mark": note("mark", arg)
        case "open":
          note("open", arg)
          await open(arg, model)
        case "back":
          note("back")
          model.path = []
          play = nil
        case "crown":
          let n = Int(arg) ?? 1
          for _ in 0..<abs(n) { await turn(n < 0 ? -1 : 1) }
        case "aim":
          guard let play, let t = play.targets, let want = await wanted(t),
            let goal = t.stops.firstIndex(of: want)
          else { break }
          if play.aim.target(in: t) == nil { await turn(1) }
          while let now = play.aim.target(in: t).flatMap({ t.stops.firstIndex(of: $0) }), now != goal {
            await turn(now < goal ? 1 : -1)
          }
        case "tap":
          guard let t = play?.targets, !t.stops.isEmpty else { break }
          let want = await wanted(t)
          let hit = Int(arg).flatMap { c in t.stops.first { $0.move == .tap(.cell(c)) } } ?? want
          if let hit { await touch(hit) }
        case "look": await play?.look()
        case "play":
          guard let play, let t = play.targets else { break }
          if let aimed = play.aim.target(in: t) {
            await touch(aimed)
          } else if let m = play.quick {
            if let hit = t.targets.first(where: { $0.move == m }) { await touch(hit) } else { await play.play(m) }
          }
        default: Journal.note("unknown step \(step)")
        }
      }
      if let done {
        let log = (try? JSONSerialization.data(withJSONObject: events)) ?? Data("[]".utf8)
        try? log.write(to: URL(fileURLWithPath: done), options: .atomic)
      }
    }

    private func note(_ what: String, _ name: String? = nil) {
      var e: [String: Any] = ["at": Date().timeIntervalSince1970, "what": what]
      if let name { e["name"] = name }
      events.append(e)
    }

    /// The move a prepared win or run expects next, or else the main or middle one.
    private func wanted(_ t: WatchTargets) async -> WatchTargets.Target? {
      let stops = t.stops
      guard !stops.isEmpty else { return nil }
      struct Stub: Decodable { var next: [String: Int] }
      if let slug = play?.slug, let (data, _) = try? await URLSession.shared.data(from: Site.current.url("/stub")),
        let cell = (try? JSONDecoder().decode(Stub.self, from: data))?.next[slug],
        let hit = stops.first(where: { $0.move == .tap(.cell(cell)) })
      {
        return hit
      }
      return stops.first(where: \.main) ?? stops[stops.count / 2]
    }

    private func open(_ slug: String, _ model: WatchModel) async {
      play = nil
      model.path = [slug]
      for _ in 0..<100 where play == nil { await pause(0.1) }
    }

    private func turn(_ step: Int) async {
      note("crown")
      play?.turn(step)
      await pause(0.28)
    }

    private func touch(_ t: WatchTargets.Target) async {
      guard let m = t.move else { return }
      note("tap")
      if Self.env["ZOLVERY_WATCH_TOUCH"] != "0" { touched = t.id }
      await pause(0.18)
      touched = nil
      await play?.play(m)
      note("settled")
    }

    private func pause(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }

    private final class StandIn: WatchPhone {
      var heard: (WatchPass) -> Void = { _ in }
      let pass: WatchPass?
      init(pass: WatchPass?) { self.pass = pass }
      func start() {}
      func ask(_ what: WatchAsk) async -> WatchPass? { pass }
    }
  }
#endif
