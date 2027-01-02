import Foundation

/// Calls the widget routes. Nothing here carries the session. A widget key goes only to
/// the list and to entries.
struct WidgetAPI {
  var api = API(patience: 8, config: WidgetAPI.config, redirects: false)
  /// The kind of screen asking, such as `watch`. Nil is a Home Screen widget.
  var surface: String?

  private static var config: URLSessionConfiguration {
    let c = URLSessionConfiguration.ephemeral
    c.urlCache = nil
    c.urlCredentialStorage = nil
    // WidgetKit gives up on slow work, so a trickling answer can't run on.
    c.timeoutIntervalForResource = 15
    return c
  }

  static var environment: String {
    #if DEBUG
      return "sandbox"
    #else
      return "production"
    #endif
  }

  enum Answer {
    case whole(WidgetState)
    /// Nothing shown has changed. Ask again after this many seconds.
    case same(Double?, live: Double?)
  }

  struct List: Decodable {
    var games: [WidgetGame]
    /// The surface the server chose these games for.
    var surface: String?

    private enum Keys: String, CodingKey { case games, surface }

    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: Keys.self)
      games = try c.decode([WidgetGame].self, forKey: .games)
      surface = try? c.decodeIfPresent(String.self, forKey: .surface)
    }
  }

  private func send(_ path: String, _ body: [String: Any]? = nil, key: WidgetKey?) async throws -> Data {
    var headers = ["X-Zolvery-Widget": "3"]
    if let key { headers["Authorization"] = "Bearer \(key.key)" }
    return try await api.data(path, body: body, signed: false, headers: headers)
  }

  func games(key: WidgetKey? = nil) async throws -> [WidgetGame] {
    try await list(key: key).games
  }

  func list(key: WidgetKey? = nil) async throws -> List {
    let path = surface.map { "/api/widgets?surface=\($0)" } ?? "/api/widgets"
    var list = try read(List.self, try await send(path, key: key))
    list.games = list.games.filter { Site.validID($0.slug) }
    return list
  }

  /// Starts a game without a token, shows it again with one, and taps `cell` or `action` when given.
  func play(
    _ slug: String, token: String? = nil, cell: Int? = nil, action: String? = nil,
    key: WidgetKey? = nil, push: String? = nil, room: [Int]? = nil
  ) async throws -> Answer {
    guard Site.validID(slug) else { throw WidgetTrouble.empty }
    let key = WidgetGame.isEntry(slug) ? key : nil
    var body: [String: Any] = [:]
    if let token {
      body["token"] = token
      if let cell { body["cell"] = cell } else if let action { body["action"] = action }
    }
    if let room { body["room"] = room }
    // Other surfaces draw their own way back to the list.
    if let surface { body["surface"] = surface } else { body["picker"] = true }
    if key != nil, let push {
      body["push"] = ["transport": "apns", "endpoint": push, "environment": Self.environment]
    }
    let data = try await send("/api/widgets/\(slug)", body, key: key)
    if token != nil, cell == nil, action == nil,
      let same = try? JSONDecoder().decode(WidgetSame.self, from: data), same.same
    {
      return .same(same.refresh, live: same.live)
    }
    var state = try read(WidgetState.self, data)
    // State is kept under the id asked for.
    if state.game.slug != slug {
      state.game = WidgetGame(slug: slug, name: state.game.name, path: state.game.path, icon: state.game.icon)
    }
    return .whole(state)
  }

  private func read<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
    do { return try JSONDecoder().decode(type, from: data) } catch {
      Journal.note("unreadable widget answer")
      throw WidgetTrouble.unreachable
    }
  }
}

/// Games kept on this device, one for each slug.
struct WidgetShelf {
  struct Kept: Codable {
    var state: WidgetState
    /// Counts the moves, so a tap meant for an earlier board is dropped.
    var turn: Int
    var trouble: WidgetTrouble?
    var since: Date?
    /// When the server last confirmed this.
    var got: Date?
    /// The digest of the key it was fetched with.
    var mark: String?
    /// The room the widget has, sent along with taps.
    var room: [Int]?
  }

  var dir: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("widgets", isDirectory: true)

  private func file(_ slug: String) -> URL { dir.appendingPathComponent("game-\(slug).json") }
  private var listFile: URL { dir.appendingPathComponent("games.json") }
  private var ownerFile: URL { dir.appendingPathComponent("owner.json") }
  private var firstFile: URL { dir.appendingPathComponent("first.json") }
  private var settledFile: URL { dir.appendingPathComponent("settled.json") }
  private var listedFile: URL { dir.appendingPathComponent("listed.json") }
  private var heardFile: URL { dir.appendingPathComponent("heard.json") }
  private var pushFile: URL { dir.appendingPathComponent("push.json") }
  private var swapsFile: URL { dir.appendingPathComponent("swaps.json") }
  private var chosenFile: URL { dir.appendingPathComponent("chosen.json") }

  func read(_ slug: String) -> Kept? {
    guard Site.validID(slug) else { return nil }
    return load(Kept.self, file(slug))
  }

  func write(_ slug: String, _ kept: Kept?) {
    guard Site.validID(slug) else { return }
    keep(kept, in: file(slug))
  }

  /// The entries something is kept for.
  var entries: [String] {
    ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [])
      .filter { $0.hasPrefix("game-_") && $0.hasSuffix(".json") }
      .map { String($0.dropFirst(5).dropLast(5)) }
  }

  /// The games last offered.
  var games: [WidgetGame] {
    get { load([WidgetGame].self, listFile) ?? [] }
    nonmutating set { keep(newValue, in: listFile) }
  }

  /// Whether the server chose `games` for the surface that asked.
  var chosen: Bool {
    get { load(Bool.self, chosenFile) ?? false }
    nonmutating set { keep(newValue ? true : nil, in: chosenFile) }
  }

  /// The digest of the key `games` was fetched with.
  var owner: String? {
    get { load(String.self, ownerFile) }
    nonmutating set { keep(newValue, in: ownerFile) }
  }

  /// What a widget shows until the player chooses: the first game offered when one first
  /// asked, or the entry that leads the list once a key arrives.
  var first: String? {
    get { load(String.self, firstFile) }
    nonmutating set { keep(newValue, in: firstFile) }
  }

  /// The digest of the key `first` was settled under.
  var settled: String? {
    get { load(String.self, settledFile) }
    nonmutating set { keep(newValue, in: settledFile) }
  }

  /// When `games` was last asked for.
  var listedAt: Date? {
    get { load(Date.self, listedFile) }
    nonmutating set { keep(newValue, in: listedFile) }
  }

  /// The key and push token the server was last told of for a widget on a game.
  var heard: String? {
    get { load(String.self, heardFile) }
    nonmutating set { keep(newValue, in: heardFile) }
  }

  /// Entries the player dismissed from under a game, each with the turn dismissed.
  var dismissed: [String: String] {
    get { load([String: String].self, dir.appendingPathComponent("dismissed.json")) ?? [:] }
    nonmutating set {
      keep(newValue.isEmpty ? nil : newValue, in: dir.appendingPathComponent("dismissed.json"))
    }
  }

  /// Where WidgetKit pushes for this device go.
  var push: String? {
    get { load(String.self, pushFile) }
    nonmutating set { keep(newValue, in: pushFile) }
  }

  /// What widgets show in place of a choice no longer offered.
  var swaps: [String: String] {
    get { load([String: String].self, swapsFile) ?? [:] }
    nonmutating set { keep(newValue.isEmpty ? nil : newValue, in: swapsFile) }
  }

  /// What was chosen inside widgets, by the value each was configured with.
  var picks: [String: WidgetPick] {
    get { load([String: WidgetPick].self, dir.appendingPathComponent("picks.json")) ?? [:] }
    nonmutating set { keep(newValue.isEmpty ? nil : newValue, in: dir.appendingPathComponent("picks.json")) }
  }

  private func load<T: Decodable>(_ type: T.Type, _ file: URL) -> T? {
    (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(type, from: $0) }
  }

  private func keep<T: Encodable>(_ value: T?, in file: URL) {
    guard let value else {
      try? FileManager.default.removeItem(at: file)
      return
    }
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    try? JSONEncoder().encode(value).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
}

/// Plays the widget's games one tap at a time.
actor WidgetTable {
  typealias Kept = WidgetShelf.Kept

  let api: WidgetAPI
  let shelf: WidgetShelf
  let now: () -> Date
  /// Whether a game no longer offered gives way to another.
  private let swaps: Bool
  private var busy = Set<String>()
  private var starting: [String: Task<Kept, Error>] = [:]
  private var refreshing: [String: Task<Kept, Error>] = [:]
  private var listing: Task<[WidgetGame]?, Never>?

  /// Seconds an answer that refreshes is shown again without asking.
  static let reuse: TimeInterval = 10
  /// Seconds a widget on a game waits before looking again for an entry that needs the player.
  static let look: TimeInterval = 1800
  /// Seconds the reload after a tap trusts the list it has.
  static let calm: TimeInterval = 300
  /// Seconds a game's own words keep the bar before an entry may take their place.
  static let linger: TimeInterval = 300

  init(
    api: WidgetAPI = WidgetAPI(), shelf: WidgetShelf = WidgetShelf(), swaps: Bool = true,
    now: @escaping () -> Date = Date.init
  ) {
    self.swaps = swaps
    self.api = api
    self.shelf = shelf
    self.now = now
  }

  var key: WidgetKey? { WidgetKey.current(in: api.api.vault) }
  private func key(for slug: String) -> WidgetKey? { WidgetGame.isEntry(slug) ? key : nil }

  /// Whether level 2's rules for failures apply.
  private func live(_ slug: String, _ kept: Kept) -> Bool {
    WidgetGame.isEntry(slug) || kept.state.refresh != nil
  }

  private static func status(_ error: Error) -> Int { (error as? APIError)?.status ?? 0 }

  /// Forgets a refused key and everything fetched with it.
  private func refuse(_ key: WidgetKey) {
    WidgetKey.drop(key, in: api.api.vault)
    for id in shelf.entries where shelf.read(id)?.mark == key.mark { shelf.write(id, nil) }
    if shelf.owner == key.mark {
      shelf.games = []
      shelf.owner = nil
      shelf.dismissed = [:]
    }
  }

  /// The games on offer, or the ones last seen when the server can't be reached.
  func games() async throws -> [WidgetGame] {
    var used = key
    do {
      let list: WidgetAPI.List
      do {
        list = try await api.list(key: used)
      } catch where Self.status(error) == 401 && used != nil {
        refuse(used!)
        used = nil
        list = try await api.list()
      }
      let games = list.games
      shelf.games = games
      let dismissed = shelf.dismissed
      if !dismissed.isEmpty {
        // Only a turn still waiting stays dismissed.
        let left = shelf.owner == used?.mark
          ? dismissed.filter { id, turn in games.contains { $0.slug == id && Self.waits($0, on: turn) } }
          : [:]
        if left != dismissed { shelf.dismissed = left }
      }
      if let surface = api.surface { shelf.chosen = list.surface == surface }
      shelf.owner = used?.mark
      shelf.listedAt = now()
      return games
    } catch {
      if shelf.owner == key?.mark { shelf.listedAt = now() }
      let seen = shelf.owner == key?.mark ? shelf.games : []
      if seen.isEmpty { throw error }
      return seen
    }
  }

  /// The kept answer, unless it was fetched with another key.
  func kept(_ slug: String) -> Kept? {
    guard let k = shelf.read(slug) else { return nil }
    if WidgetGame.isEntry(slug), k.mark != key?.mark {
      shelf.write(slug, nil)
      return nil
    }
    return k
  }

  /// The kept game, or a new one. `nil` means the first offered, and a game no longer
  /// offered gives way to another.
  func show(_ chosen: String?, room: [Int]? = nil) async throws -> Kept {
    if chosen == nil { await settle() }
    var slug = chosen ?? shelf.first ?? (shelf.owner == key?.mark ? shelf.games.first?.slug : nil)
    if slug == nil { slug = try await games().first?.slug }
    guard let slug else { throw WidgetTrouble.empty }
    if chosen == nil, shelf.first != slug {
      shelf.first = slug
      if shelf.settled != shelf.owner { shelf.settled = shelf.owner }
    }
    do {
      if var kept = kept(slug) {
        if let room, kept.room != room {
          kept.room = room
          shelf.write(slug, kept)
        }
        // The player's own move is shown once.
        if kept.state.before != nil {
          var rest = kept
          rest.state.before = nil
          shelf.write(slug, rest)
        }
        // A passing failure is forgotten after a while. The next tap finds out again.
        if let t = kept.trouble, !t.final, now().timeIntervalSince(kept.since ?? .distantPast) > 60 {
          kept.trouble = nil
          var rest = kept
          rest.state.before = nil
          shelf.write(slug, rest)
        }
        guard kept.state.refresh != nil, !busy.contains(slug), !fresh(kept) else { return kept }
        return try await refresh(slug, kept, tapped: false)
      }
      return try await start(slug, room: room)
    } catch {
      guard WidgetTrouble(error) == .empty else { throw error }
      guard swaps else {
        forget(slug)
        throw error
      }
      shelf.games = []
      if shelf.first == slug { shelf.first = nil }
      guard let other = try await games().first(where: { $0.slug != slug })?.slug else {
        throw WidgetTrouble.empty
      }
      if let chosen {
        if WidgetGame.isEntry(other) { shelf.swaps[chosen] = other }
      } else {
        shelf.first = other
      }
      if var kept = kept(other) {
        if let room, kept.room != room {
          kept.room = room
          shelf.write(other, kept)
        }
        return kept
      }
      return try await start(other, room: room)
    }
  }

  private func fresh(_ kept: Kept) -> Bool { within(Self.reuse, kept.got) }

  private func within(_ seconds: TimeInterval, _ at: Date?) -> Bool {
    guard let at else { return false }
    let age = now().timeIntervalSince(at)
    return age >= 0 && age < seconds
  }

  /// Moves the default to the entry that leads the list, once for each key. Until the
  /// list comes, the default stays.
  private func settle() async {
    let mark = key?.mark
    guard shelf.settled != mark else { return }
    guard let mark else {
      shelf.settled = nil
      return
    }
    guard shelf.first != nil else { return }
    guard let games = try? await games(), shelf.owner == mark, key?.mark == mark else { return }
    if let lead = games.first?.slug, WidgetGame.isEntry(lead) { shelf.first = lead }
    shelf.settled = mark
  }

  private static func waits(_ g: WidgetGame, on turn: String? = nil) -> Bool {
    WidgetGame.isEntry(g.slug) && g.strong == true && (turn == nil || turn == (g.turn ?? ""))
  }

  /// Stops pointing out `id` until it waits on another turn. A tap aimed at an earlier
  /// turn does nothing.
  func dismiss(_ id: String, turn: String) {
    guard let used = key, shelf.owner == used.mark,
      shelf.games.contains(where: { $0.slug == id && Self.waits($0, on: turn) })
    else { return }
    shelf.dismissed[id] = turn
  }

  /// When the game's own words in the bar of `kept` give way to an entry.
  func settles(_ kept: Kept) -> Date? {
    guard WidgetCue.yields(kept.state.picture, in: kept.state) else { return nil }
    return (kept.got ?? .distantPast).addingTimeInterval(Self.linger)
  }

  /// The entry to point out under `kept`, a game: the first the list marks `strong` that
  /// the player hasn't dismissed. `watch` says whether to look again later.
  func news(over kept: Kept) async -> (entry: WidgetGame?, watch: Bool) {
    guard !WidgetGame.isEntry(kept.state.game.slug), let used = key else { return (nil, false) }
    let tapped = kept.state.before != nil || within(60, kept.got)
    let mine = shelf.owner == used.mark
    if !mine || !within(tapped ? Self.calm : Self.reuse, shelf.listedAt) {
      let going = listing ?? Task<[WidgetGame]?, Never> { try? await self.games() }
      listing = going
      _ = await soon(3, going)
      listing = nil
    }
    guard key?.mark == used.mark, shelf.owner == used.mark else { return (nil, key != nil) }
    let games = shelf.games
    await announce(used, through: games.first { WidgetGame.isEntry($0.slug) }?.slug)
    let dismissed = shelf.dismissed
    return (games.first { Self.waits($0) && dismissed[$0.slug] != ($0.turn ?? "") }, true)
  }

  /// Only a request for an entry carries the push token, so a widget on a game sends one
  /// for each key and token. Pushes then bring news sooner.
  private func announce(_ used: WidgetKey, through entry: String?) async {
    guard let entry, let push = shelf.push else { return }
    let mark = WidgetKey.digest(used.mark + push)
    guard shelf.heard != mark else { return }
    let going = Task<Bool?, Never> {
      (try? await self.api.play(entry, key: used, push: push)) != nil
    }
    if await soon(3, going) == true { shelf.heard = mark }
  }

  /// WidgetKit may ask twice at once. Both get the same new game.
  private func start(_ slug: String, after last: Kept? = nil, room: [Int]? = nil) async throws -> Kept {
    let room = room ?? last?.room
    if let going = starting[slug] { return try current(slug, try await going.value) }
    let going = Task { [self] in
      var used = key(for: slug)
      var answer: WidgetAPI.Answer
      do {
        answer = try await api.play(slug, key: used, push: shelf.push, room: room)
      } catch where Self.status(error) == 401 && used != nil {
        refuse(used!)
        used = nil
        answer = try await api.play(slug, room: room)
      }
      guard case .whole(let state) = answer else { throw WidgetTrouble.unreachable }
      // An entry starts over often, so its count never repeats one an old board holds.
      let turn = last.map { $0.turn + 1 } ?? (WidgetGame.isEntry(slug) ? Int(now().timeIntervalSince1970 * 1000) : 0)
      let kept = Kept(state: state, turn: turn, got: now(), mark: used?.mark, room: room)
      shelf.write(slug, kept)
      return kept
    }
    starting[slug] = going
    defer { starting[slug] = nil }
    return try current(slug, try await going.value)
  }

  /// Asks again for an answer that can change by itself. `tapped` failures are shown.
  private func refresh(_ slug: String, _ was: Kept, tapped: Bool) async throws -> Kept {
    if let going = refreshing[slug] { return try await going.value }
    let going = Task { [self] in try await fetch(slug, was, tapped: tapped) }
    refreshing[slug] = going
    defer { refreshing[slug] = nil }
    return try await going.value
  }

  private func fetch(_ slug: String, _ was: Kept, tapped: Bool) async throws -> Kept {
    let used = key(for: slug)
    /// What a tap left meanwhile, which wins.
    func moved() -> Kept? {
      guard let k = shelf.read(slug) else { return nil }
      return k.turn != was.turn || busy.contains(slug) ? k : nil
    }
    let answer: WidgetAPI.Answer
    do {
      answer = try await api.play(
        slug, token: was.state.token, key: used, push: shelf.push, room: was.room)
    } catch {
      if let k = moved() { return try current(slug, k) }
      if let again = try await recover(slug, was, error, used) { return again }
      var next = was
      if tapped {
        next.trouble = WidgetTrouble(error)
        next.since = now()
        shelf.write(slug, next)
      }
      return try current(slug, next)
    }
    if let k = moved() { return try current(slug, k) }
    guard shelf.read(slug) != nil else { throw WidgetTrouble.unreachable }
    var next = was
    next.state.before = nil
    next.got = now()
    next.trouble = nil
    next.since = nil
    switch answer {
    case .same(let refresh, let live):
      next.state.refresh = refresh ?? was.state.refresh
      next.state.live = live ?? was.state.live
    case .whole(var state):
      state.before = nil
      if !state.shows(same: was.state) { next.turn += 1 }
      next.state = state
    }
    shelf.write(slug, next)
    return try current(slug, next)
  }

  /// The answer to show. If the key changed meanwhile it goes, and the reload that
  /// follows a change of key asks anew.
  private func current(_ slug: String, _ k: Kept) throws -> Kept {
    guard WidgetGame.isEntry(slug), k.mark != key?.mark else { return k }
    shelf.write(slug, nil)
    throw WidgetTrouble.unreachable
  }

  /// Starts over when the server refuses the key or the kept answer. Nil for other failures.
  private func recover(_ slug: String, _ was: Kept, _ error: Error, _ used: WidgetKey?) async throws -> Kept? {
    let status = Self.status(error)
    guard (400..<500).contains(status), status != 429 else { return nil }
    if status == 401, let used { refuse(used) }
    shelf.write(slug, nil)
    return try await start(slug, after: was)
  }

  /// Taps `cell`, or starts over when it is nil.
  func act(_ slug: String, turn: Int, cell: Int?) async {
    await act(slug, turn: turn, cell.map { .cell($0) } ?? .again)
  }

  func act(_ slug: String, turn: Int, _ tap: WidgetTap) async {
    if case .pick = tap { return }
    guard var kept = kept(slug), kept.turn == turn, !busy.contains(slug) else { return }
    if tap == .nothing {
      if kept.state.refresh != nil, !fresh(kept) { _ = try? await refresh(slug, kept, tapped: true) }
      return
    }
    busy.insert(slug)
    defer { busy.remove(slug) }
    let used = key(for: slug)
    var cell: Int?
    var action: String?
    if case .cell(let i) = tap { cell = i }
    if case .action(let id) = tap { action = id }
    do {
      let token = tap == .again ? nil : kept.state.token
      let answer = try await api.play(
        slug, token: token, cell: cell, action: action, key: used, push: shelf.push, room: kept.room)
      guard case .whole(let next) = answer else { throw WidgetTrouble.unreachable }
      kept = Kept(state: next, turn: turn + 1, got: now(), mark: used?.mark, room: kept.room)
    } catch {
      let trouble = WidgetTrouble(error)
      if live(slug, kept) {
        do {
          if try await recover(slug, kept, error, used) != nil { return }
        } catch {
          // Nothing is kept now, so the reload that follows shows why.
          if WidgetTrouble(error) == .empty { forget(slug) }
          return
        }
      } else if trouble == .empty {
        // A game taken off offer makes way for another.
        return forget(slug)
      }
      kept.trouble = trouble
      kept.since = now()
    }
    shelf.write(slug, kept)
  }

  private func forget(_ slug: String) {
    shelf.write(slug, nil)
    shelf.games = shelf.games.filter { $0.slug != slug }
    if shelf.first == slug { shelf.first = nil }
  }

  /// Deletes entries no placed widget shows. `placed` holds each widget's choice.
  func prune(placed: [String?]) {
    let all = shelf.picks
    let picks = all.filter { k, _ in placed.contains { WidgetPick.key($0) == k } }
    if picks != all { shelf.picks = picks }
    let placed = placed.map { picks[WidgetPick.key($0)]?.chosen ?? $0 }
    let swaps = shelf.swaps.filter { placed.contains($0.key) }
    if swaps != shelf.swaps { shelf.swaps = swaps }
    let used = Set(placed.compactMap { $0 ?? shelf.first } + swaps.values)
    for id in shelf.entries where !used.contains(id) && !busy.contains(id) {
      shelf.write(id, nil)
    }
  }

  /// Remembers the push token. True when widgets should send the new one.
  func hear(_ token: Data) -> Bool {
    let hex = token.map { String(format: "%02x", $0) }.joined()
    guard !hex.isEmpty, shelf.push != hex else { return false }
    shelf.push = hex
    guard key != nil else { return false }
    for id in shelf.entries {
      guard var k = shelf.read(id) else { continue }
      k.got = nil
      shelf.write(id, k)
    }
    return true
  }
}
