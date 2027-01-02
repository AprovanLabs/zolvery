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
  let start: String

  static func == (a: Page, b: Page) -> Bool { a.id == b.id }
  func hash(into h: inout Hasher) { h.combine(id) }
}

@MainActor
final class AppModel: ObservableObject {
  static let shared = AppModel()

  let api = API()
  let push: Push
  let home: Home
  let age: AgeGate
  let listener = Listener(ears: SpeechEars())
  @Published var tab: Tab = .games {
    didSet {
      listener.look()
      uncover()
    }
  }
  @Published var catalog: Catalog?
  @Published var actor: Actor?
  @Published var tables: [TableSummary] = []
  @Published var invites: [TableInvite] = []
  @Published var offline = false
  @Published var loaded = false
  @Published var pages: [Tab: [Page]] = [:] {
    didSet {
      listener.look()
      uncover()
    }
  }
  @Published var help = false
  @Published var turns = false

  private let network = NWPathMonitor()
  private var catalogAt = Date.distantPast
  private var covered = false
  /// Where a link or notification wanted to go before the age check was over.
  private var held: (() -> Void)?

  private init() {
    push = Push(api: api)
    home = Home(site: api.site, detour: HandoffSheet(site: api.site))
    age = AgeGate(.app, vault: api.vault)
    catalog = api.cachedCatalog
    if Site.isCatalog(info.home) { home.start = info.home }
    home.leave = { [weak self] in self?.exit($0) }
    home.host.onOutside = { [weak self] in self?.outside($0) }
    home.host.session.changed = { [weak self] in self?.keyWidgets() }
    home.host.onCall = { [weak self] call in await self?.answerAtHome(call) ?? .failure(.failed) }
    push.changed = { [weak self] s in
      guard let self else { return }
      objectWillChange.send()
      for h in hosts { Task { await h.send("push", ["state": s.rawValue]) } }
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
        let failed = [self.home.host, self.top?.host].compactMap { $0 }.filter(\.failed)
        guard self.offline || !failed.isEmpty else { return }
        for h in failed { h.reload() }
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
  var homeShown: Bool { tab == .games && top == nil }
  private var hosts: [WebHost] { [home.host] + pages.values.flatMap { $0.map(\.host) } }

  /// Tells the catalog when it comes back into view.
  private func uncover() {
    let was = covered
    covered = !homeShown
    if was && !covered { home.resume() }
  }

  /// A tap on the tab bar. Tapping Games again returns to the top of home.
  var chosen: Binding<Tab> {
    Binding(
      get: { self.tab },
      set: { t in
        if t == .games && self.homeShown { self.home.show(self.home.start) }
        self.tab = t
      })
  }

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
      }
      let a = try await api.actor()
      actor = a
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
    if homeShown { home.resume() }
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

  // MARK: Navigation

  /// Opens a path from a link, a notification, or the extension.
  func open(_ path: String) {
    guard Site.validPage(path) else { return }
    guard age.open else { return held = { [weak self] in self?.open(path) } }
    help = false
    let parts = Site.parts(path)
    if Site.isCatalog(path) {
      browse(path)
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

  private func browse(_ path: String) {
    show(.games)
    home.show(path)
  }

  /// Follows a link out of the catalog, once however often it is tapped.
  private func exit(_ path: String) {
    guard homeShown else { return }
    switch Exit(path, turns: info.turns) {
    case .catalog(let p): home.show(p)
    case .turns: show(.turns)
    case .push(let t, let p):
      show(t)
      enter(t, p)
    }
  }

  /// Pushes a page over the current tab.
  func visit(_ path: String) { enter(tab, path) }

  private func enter(_ t: Tab, _ path: String) {
    let h = WebHost(site: api.site, surface: .app, detour: HandoffSheet(site: api.site))
    let page = Page(host: h, start: path)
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
    switch call {
    case .route(let p, _, _):
      if let id = Site.table(inPath: p) { Task { await push.seen(id) } }
      guard !page.host.following, pages[t]?.contains(page) == true else { break }
      switch arrival(page, at: p) {
      case .stay: break
      case .close: Task { pop(page, t) }
      case .catalog(let to):
        // Tags, similar games, and favorites link into the catalog.
        Task {
          set(t, [])
          browse(to)
        }
      }
    case .session(let a):
      if a != actor {
        actor = a
        Task {
          await refresh()
          // The page being left may notice a deleted account before the next one loads.
          if !page.host.following, arrival(page, at: page.host.path) == .close { pop(page, t) }
        }
      }
    case .close:
      Task { set(t, []) }
    case .openApp(let p):
      page.host.go(p)
    case .unavailable:
      listener.look()
    case .listen(let on, let hints):
      return .success(["state": (await listener.listen(page.host, on, hints)).rawValue])
    case .orientation(let on):
      if top == page { allowTurning(on) }
    default:
      return await shared(call)
    }
    return .success([:])
  }

  private func answerAtHome(_ call: Call) async -> Reply {
    switch call {
    case .openApp(let p): exit(p)
    case .close: home.show(home.start)
    case .refreshed: home.settle()
    case .session(let a):
      if a != actor {
        actor = a
        Task { await refresh() }
      }
    default: return await shared(call)
    }
    return .success([:])
  }

  /// Calls every page of the app makes alike.
  private func shared(_ call: Call) async -> Reply {
    let state = { (s: PushState) -> Reply in .success(["state": s.rawValue]) }
    switch call {
    case .share(let s):
      return .success(["outcome": (await share(s)).rawValue])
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
    default: break
    }
    return .success([:])
  }

  private func arrival(_ page: Page, at path: String) -> Arrival {
    Arrival(start: page.start, path: path, actor: actor, turns: info.turns)
  }

  // MARK: Sharing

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
