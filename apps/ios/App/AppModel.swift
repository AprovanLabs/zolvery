import LinkPresentation
import Network
import SwiftUI
import UIKit
import WebKit
import WidgetKit

enum Tab: Hashable { case games, turns, you }

/// A page of the site pushed over a tab.
struct Page: Identifiable, Hashable {
  let id = UUID()
  let host: WebHost
  /// Closes by itself once sign-in is done.
  let signingIn: Bool
  let start: String

  static func == (a: Page, b: Page) -> Bool { a.id == b.id }
  func hash(into h: inout Hasher) { h.combine(id) }
}

@MainActor
final class AppModel: ObservableObject {
  static let shared = AppModel()

  let api = API()
  let push: Push
  let browser: Browser
  let age: AgeGate
  let listener = Listener(ears: SpeechEars())
  @Published var tab: Tab = .games { didSet { listener.look() } }
  @Published var catalog: Catalog?
  @Published var actor: Actor?
  @Published var tables: [TableSummary] = []
  @Published var invites: [TableInvite] = []
  @Published var offline = false
  @Published var loaded = false
  @Published var pages: [Tab: [Page]] = [:] { didSet { listener.look() } }
  @Published var recent: [String] = UserDefaults.standard.stringArray(forKey: "recent") ?? []
  @Published var help = false
  @Published var turns = false

  private let network = NWPathMonitor()
  private var catalogAt = Date.distantPast
  /// Whose favorites the browser last asked with. Nil asks again.
  private var browsedFor: String?
  /// Where a link or notification wanted to go before the age check was over.
  private var held: (() -> Void)?

  private init() {
    push = Push(api: api)
    let client = api
    browser = Browser { try await client.get(Browse.self, $0) }
    age = AgeGate(.app, vault: api.vault)
    catalog = api.cachedCatalog
    if let catalog { browser.use(catalog, personal: false) }
    push.changed = { [weak self] s in
      guard let self else { return }
      objectWillChange.send()
      for p in pages.values.flatMap({ $0 }) {
        Task { await p.host.send("push", ["state": s.rawValue]) }
      }
    }
    listener.place = { [weak self] host in
      guard let self, pages.values.contains(where: { $0.contains { $0.host === host } }) else {
        return .gone
      }
      let shown = top?.host === host && !host.failed && host.problem == nil
      return shown && UIApplication.shared.applicationState != .background ? .shown : .hidden
    }
    network.pathUpdateHandler = { [weak self] path in
      guard path.status == .satisfied else { return }
      Task { @MainActor in
        guard let self else { return }
        if self.browser.problem != nil { self.browser.retry() }
        guard self.offline || self.top?.host.failed == true else { return }
        if let h = self.top?.host, h.failed { h.reload() }
        await self.refresh()
      }
    }
    network.start(queue: .main)
    age.host = {
      UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?
        .keyWindow?.rootViewController
    }
    age.awaited = {
      let asked = Task<Bool?, Never> {
        await withCheckedContinuation { c in
          WidgetCenter.shared.getCurrentConfigurations { c.resume(returning: !((try? $0.get()) ?? []).isEmpty) }
        }
      }
      return await soon(3, asked) ?? false
    }
    age.changed = { WidgetCenter.shared.reloadAllTimelines() }
    age.passed = { [weak self] in
      let go = self?.held
      self?.held = nil
      go?()
    }
  }

  var info: Pages { catalog?.pages ?? Pages() }
  var waiting: Int { tables.filter(\.myTurn).count + invites.count }
  var top: Page? { pages[tab]?.last }

  func stack(_ t: Tab) -> Binding<[Page]> {
    Binding(get: { self.pages[t] ?? [] }, set: { self.set(t, $0) })
  }

  private func set(_ t: Tab, _ next: [Page]) {
    let gone = (pages[t] ?? []).filter { !next.contains($0) }
    pages[t] = next
    guard !gone.isEmpty else { return }
    allowTurning(false)
    Task {
      for p in gone {
        await p.host.session.sync()
        p.host.close()
      }
      // Favorites change inside pages.
      if actor?.hasAccount == true { browsedFor = nil }
      await refresh()
    }
  }

  // MARK: Data

  func refresh() async {
    WidgetKeys.shared.check(api.vault)
    guard age.open else { return }
    do {
      if catalog == nil || Date().timeIntervalSince(catalogAt) > 600 {
        catalog = try await api.catalog()
        catalogAt = Date()
        browsedFor = nil
      }
      let a = try await api.actor()
      actor = a
      let who = a.hasAccount ? a.id ?? "" : ""
      if let catalog, browsedFor != who {
        browsedFor = who
        browser.use(catalog, personal: a.hasAccount)
      }
      if a.id == nil {
        tables = []
        invites = []
      } else {
        async let t = api.tables()
        async let i = api.invites()
        let (all, asked) = try await (t, (try? i) ?? [])
        tables = all.filter { catalog?.game($0.game) != nil }
        invites = asked.filter { catalog?.game($0.game) != nil && Site.validID($0.table) }
      }
      offline = false
      loaded = true
      Task { await Install.shared.link(api) }
      keyWidgets()
      await push.refresh(player: a.id != nil)
      push.badge(tables.filter(\.myTurn).count)
    } catch let e as APIError {
      offline = e.offline || catalog == nil
    } catch {}
  }

  /// Only a catalog fetched in this launch says whether widgets get a key.
  private func keyWidgets() {
    WidgetKeys.shared.check(api.vault)
    #if ZOLVERY_WATCH
      WatchLink.shared.tell()
    #endif
    guard age.open, catalogAt != .distantPast, let catalog else { return }
    Task {
      await WidgetKeys.shared.sync(api, catalog)
      #if ZOLVERY_WATCH
        WatchLink.shared.tell()
      #endif
    }
  }

  /// The player may have moved in a page, so widgets look again.
  func away() {
    listener.halt()
    WidgetKeys.shared.nudge(api.vault)
    #if ZOLVERY_WATCH
      WatchLink.shared.tell()
    #endif
  }

  func reload() async {
    catalogAt = .distantPast
    await refresh()
  }

  func resume() {
    age.answerWaiting()
    // A widget that couldn't load its game tries again.
    WidgetCenter.shared.reloadAllTimelines()
    for p in pages.values.flatMap({ $0 }) { p.host.resume() }
    Task { await refresh() }
  }

  func decline(_ i: TableInvite) {
    invites.removeAll { $0 == i }
    Task {
      try? await api.decline(i.table)
      await refresh()
    }
  }

  func leave(_ t: TableSummary) {
    tables.removeAll { $0 == t }
    Task {
      try? await api.leave(t.id)
      await refresh()
    }
  }

  private func played(_ slug: String) {
    guard recent.first != slug else { return }
    recent = Array(([slug] + recent.filter { $0 != slug }).prefix(8))
    UserDefaults.standard.set(recent, forKey: "recent")
  }

  // MARK: Navigation

  /// Opens a path from a link, a notification, or the extension.
  func open(_ path: String) {
    guard Site.validPage(path) else { return }
    guard age.open else { return held = { [weak self] in self?.open(path) } }
    help = false
    let parts = Site.parts(path)
    if browser.follow(path) || parts.isEmpty {
      show(.games)
    } else if path == info.turns {
      show(.turns)
    } else if Site.table(inPath: path) != nil {
      show(.turns)
      enter(.turns, path)
    } else if Site.isSignIn(path) || parts.first == "account" {
      show(.you)
      enter(.you, path)
    } else {
      show(.games)
      enter(.games, path)
    }
  }

  func open(link url: URL) {
    guard age.open else { return held = { [weak self] in self?.open(link: url) } }
    if let p = Site.path(fromAppLink: url) {
      open(p)
    } else if let out = Site.outside(fromAppLink: url) {
      outside(out)
    } else if let p = api.site.path(of: url) {
      open(p)
    }
  }

  private func show(_ t: Tab) {
    set(t, [])
    tab = t
    allowTurning(false)
  }

  func open(_ game: Game, _ path: String? = nil) {
    played(game.slug)
    enter(tab, path ?? game.path)
  }

  /// Pushes a page over the current tab.
  func visit(_ path: String) { enter(tab, path) }

  private func enter(_ t: Tab, _ path: String) {
    let h = WebHost(site: api.site, surface: .app, detour: HandoffSheet(site: api.site))
    let page = Page(host: h, signingIn: Site.isSignIn(path), start: path)
    h.onOutside = { [weak self] in self?.outside($0) }
    h.session.changed = { [weak self] in self?.keyWidgets() }
    h.onGone = { [weak self, weak h] in if let h { self?.listener.drop(h) } }
    h.onCall = { [weak self] call in await self?.answer(call, page, t) ?? .failure(.failed) }
    pages[t, default: []].append(page)
    h.load(path)
  }

  func pop(_ page: Page, _ t: Tab) {
    set(t, (pages[t] ?? []).filter { $0 != page })
  }

  func back(_ page: Page, _ t: Tab) {
    // The page closes an open dialog first, even where it has no earlier step.
    guard page.host.greeted, !page.host.failed, page.host.problem == nil else {
      return pop(page, t)
    }
    Task {
      if !(await page.host.send("back")) { pop(page, t) }
    }
  }

  private func outside(_ url: URL) {
    guard !Site.isProvider(url) else { return }
    UIApplication.shared.open(url)
  }

  private func allowTurning(_ on: Bool) {
    turns = on
    Delegate.allow(on)
  }

  // MARK: Bridge

  private func answer(_ call: Call, _ page: Page, _ t: Tab) async -> Reply {
    let state = { (s: PushState) -> Reply in .success(["state": s.rawValue]) }
    switch call {
    case .route(let p, _, _):
      if let slug = Site.game(inPath: p) { played(slug) }
      if let id = Site.table(inPath: p) { Task { await push.seen(id) } }
      guard !page.host.following else { break }
      // Tags, similar games, and favorites link to lists, which this app draws itself.
      if !page.signingIn, pages[t]?.contains(page) == true, browser.follow(p) {
        Task {
          if t != .games { pop(page, t) }
          show(.games)
        }
      } else if arrived(page, at: p) {
        Task { pop(page, t) }
      }
    case .session(let a):
      if a != actor {
        actor = a
        Task {
          await refresh()
          // The page being left may notice a deleted account before the next one loads.
          if !page.host.following, arrived(page, at: page.host.path) { pop(page, t) }
        }
      }
    case .share(let s):
      return .success(["outcome": (await share(s)).rawValue])
    case .close:
      Task { set(t, []) }
    case .openApp(let p):
      page.host.go(p)
    case .pushState:
      return state(await push.refresh(player: actor?.id != nil))
    case .enablePush:
      return state(await push.enable())
    case .disablePush:
      return state(await push.disable())
    case .badge(let n):
      push.badge(n)
      Task { if let all = try? await api.tables() { tables = all.filter { catalog?.game($0.game) != nil } } }
    case .seen(let id):
      await push.seen(id)
    case .unavailable:
      listener.look()
    case .listen(let on, let hints):
      return .success(["state": (await listener.listen(page.host, on, hints)).rawValue])
    case .orientation(let on):
      if top == page { allowTurning(on) }
    default: break
    }
    return .success([:])
  }

  /// Whether a page has done its job and should give way to the native screen.
  private func arrived(_ page: Page, at path: String) -> Bool {
    let parts = Site.parts(path)
    // The player still has a step to take there.
    if Site.isUnfinished(path) { return false }
    if page.signingIn {
      guard actor?.hasAccount == true, !Site.isSignIn(path) else { return false }
      // Sign-in that leads to a game or table carries on there.
      return parts.isEmpty || parts == ["account"] || path == info.turns
    }
    if Site.parts(page.start).first == "account" {
      return parts.isEmpty || (actor != nil && actor?.id == nil)
    }
    return parts.isEmpty || path == info.turns
  }

  // MARK: Sharing

  func share(_ game: Game) {
    Task { _ = await share(Sharing(url: api.site.url(game.path), title: game.name)) }
  }

  func share(table: TableSummary) {
    let name = catalog?.name(table.game) ?? "Zolvery"
    Task { _ = await share(Sharing(url: api.site.url("/t/\(table.id)"), title: name, table: table.id)) }
  }

  private func share(_ s: Sharing) async -> Outcome {
    let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
    guard var from = scene?.keyWindow?.rootViewController else { return .failed }
    while let next = from.presentedViewController { from = next }
    var items: [Any] = [Link(url: s.url, title: s.title)]
    if let text = s.text { items.insert(text, at: 0) }
    let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
    // An iPad shows the sheet as a popover, which needs a place to stand.
    if Room.pad, let pop = sheet.popoverPresentationController {
      pop.sourceView = from.view
      pop.sourceRect = CGRect(x: from.view.bounds.midX, y: from.view.bounds.midY, width: 0, height: 0)
      pop.permittedArrowDirections = []
    }
    return await withCheckedContinuation { c in
      var done = false
      sheet.completionWithItemsHandler = { _, completed, _, _ in
        guard !done else { return }
        done = true
        c.resume(returning: completed ? .sent : .cancelled)
      }
      from.present(sheet, animated: true)
    }
  }
}

private final class Link: NSObject, UIActivityItemSource {
  let url: URL
  let title: String
  init(url: URL, title: String) {
    self.url = url
    self.title = title
  }
  func activityViewControllerPlaceholderItem(_ c: UIActivityViewController) -> Any { url }
  func activityViewController(
    _ c: UIActivityViewController, itemForActivityType type: UIActivity.ActivityType?
  ) -> Any? { url }
  func activityViewControllerLinkMetadata(_ c: UIActivityViewController) -> LPLinkMetadata? {
    let m = LPLinkMetadata()
    m.originalURL = url
    m.url = url
    if !title.isEmpty { m.title = title }
    return m
  }
}
