import Foundation

/// What the player is looking for in the catalog. The server does the finding.
@MainActor
final class Browser: ObservableObject {
  typealias Ask = @MainActor (String) async throws -> Browse

  @Published var text = "" {
    didSet { if text != oldValue && !quiet { load(after: 250) } }
  }
  /// The filters asked for, as the server wrote them.
  @Published private(set) var filters = ""
  @Published private(set) var shown = Browse()
  /// Whether `shown` answers a search or filters, even if an earlier one.
  @Published private(set) var listing = false
  @Published private(set) var busy = false
  /// Whether `shown` is about to give way to the answer to something new.
  @Published private(set) var stale = false
  /// True from a tap until its answer, since every other choice was worked out before it.
  @Published private(set) var choosing = false
  @Published private(set) var problem: String?
  /// Counts the lists opened from elsewhere, so the screen can start each at the top.
  @Published private(set) var opened = 0

  private let ask: Ask
  private var catalog: Catalog?
  private var personal = false
  private var quiet = false
  private var task: Task<Void, Never>?
  private var turn = 0

  init(ask: @escaping Ask) { self.ask = ask }

  private var typed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
  /// Whether the player has left the home screen for a list.
  var active: Bool { !typed.isEmpty || !filters.isEmpty }

  /// Takes a new catalog, or news that favorites may have changed.
  func use(_ c: Catalog, personal: Bool) {
    let left = self.personal && !personal
    catalog = c
    self.personal = personal
    if c.browse == nil, !c.categories.contains(where: { $0.id == filters }) { filters = "" }
    if left { listing = false }
    let waiting = choosing
    load(again: listing && !stale && problem == nil)
    choosing = waiting && busy
  }

  func choose(_ choice: Choice) {
    guard !choosing, Browse.validFilters(choice.to) else { return }
    if choice.fresh == true { clearText() }
    filters = choice.to
    shown = shown.marking(choice)
    load()
    choosing = busy
  }

  /// Shows the list a page of the site linked to. False when that page isn't a list.
  @discardableResult
  func follow(_ path: String) -> Bool {
    guard let f = catalog?.browse?.filters(inPath: path) else { return false }
    open(f)
    return true
  }

  func open(_ filters: String) {
    guard catalog?.browse != nil else { return }
    clearText()
    self.filters = filters
    listing = false
    opened += 1
    load()
  }

  func reset() {
    clearText()
    filters = ""
    load()
  }

  func retry() {
    // What shows now may be marked with a choice that never arrived.
    listing = false
    load()
  }

  private func clearText() {
    quiet = true
    text = ""
    quiet = false
  }

  private func stop() {
    task?.cancel()
    task = nil
    turn += 1
    busy = false
    stale = false
    choosing = false
    problem = nil
  }

  /// `again` asks for the same list once more, keeping what shows meanwhile and on failure.
  private func load(after wait: UInt64 = 0, again: Bool = false) {
    guard let c = catalog else { return }
    stop()
    guard let f = c.browse else {
      shown = .local(c, text: typed, category: filters)
      listing = active
      return
    }
    if !active && !personal {
      shown = f.start
      listing = false
      return
    }
    // The catalog's own answer fills in until this player's arrives.
    if shown.games.isEmpty && shown.tabs.isEmpty && !listing { shown = f.start }
    let mine = turn
    let address = f.address(typed, filters)
    let wanted = active
    busy = true
    stale = !again
    task = Task { [weak self, ask] in
      do {
        if wait > 0 && wanted { try await Task.sleep(nanoseconds: wait * 1_000_000) }
        let got = try await ask(address)
        guard let self, self.turn == mine else { return }
        self.shown = got
        self.filters = Browse.validFilters(got.filters) ? got.filters : ""
        self.listing = wanted && self.active
        self.busy = false
        self.stale = false
        self.choosing = false
      } catch {
        guard let self, self.turn == mine else { return }
        self.busy = false
        self.stale = false
        self.choosing = false
        if wanted {
          if again { return }
          self.listing = false
          self.problem = error.localizedDescription
        } else if !self.shown.filters.isEmpty || self.listing {
          self.shown = f.start
          self.listing = false
        }
      }
    }
  }
}
