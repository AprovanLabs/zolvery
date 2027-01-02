import SwiftUI
import UIKit
import WebKit

/// The site's home page at the root of the Games tab. One web view lasts the whole
/// launch, so the catalog keeps its place while a game is open over it.
@MainActor
final class Home: NSObject {
  let host: WebHost
  /// Opens a page outside the catalog.
  var leave: (String) -> Void = { _ in }
  /// How long a pull waits for the page.
  var patience: Double = 12
  var start = "/"

  private let spinner = UIRefreshControl()
  private var started = false
  /// Where to go once the page has greeted.
  private var waiting: String?
  private var pull: Task<Void, Never>?
  private(set) var refreshing = false

  init(site: Site, store: WKWebsiteDataStore? = nil, detour: Detour? = nil) {
    host = WebHost(site: site, surface: .app, store: store, detour: detour, root: true)
    super.init()
    host.allows = Site.isCatalog
    host.onLeave = { [weak self] path in
      guard let self else { return }
      if host.wandered { restart(start) }
      if Site.validPage(path) { leave(path) }
    }
    host.onHello = { [weak self] in
      guard let self, let path = waiting else { return }
      waiting = nil
      Task { await self.host.send("navigate", ["path": path]) }
    }
    host.onGone = { [weak self] in self?.settle() }
    spinner.addTarget(self, action: #selector(pulled), for: .valueChanged)
    host.view.scrollView.refreshControl = spinner
    host.view.scrollView.alwaysBounceVertical = true
    host.view.accessibilityIdentifier = "home"
  }

  func open() {
    guard !started else { return }
    restart(start)
  }

  private func restart(_ path: String) {
    started = true
    settle()
    host.load(path)
  }

  /// Shows a page of the catalog.
  func show(_ path: String) {
    guard Site.isCatalog(path) else { return }
    let next = path == start ? nil : path
    guard started, !host.failed else {
      waiting = next
      return restart(start)
    }
    guard host.greeted else { return waiting = next }
    waiting = nil
    Task {
      if await host.send("navigate", ["path": path]) { return }
      waiting = next
      restart(start)
    }
  }

  func back() {
    guard host.canGoBack else { return }
    Task { await host.send("back") }
  }

  func search() { Task { await host.send("search") } }

  /// The catalog is in view again.
  func resume() {
    guard started else { return }
    if host.failed { host.reload() } else { host.resume() }
  }

  @objc private func pulled() { refresh() }

  func refresh() {
    guard !refreshing else { return }
    refreshing = true
    let limit = patience
    pull = Task { [weak self] in
      try? await Task.sleep(nanoseconds: UInt64(limit * 1e9))
      if !Task.isCancelled { self?.settle() }
    }
    Task {
      if await host.send("refresh") { return }
      settle()
      host.reload()
    }
  }

  /// Ends a pull to refresh.
  func settle() {
    pull?.cancel()
    pull = nil
    refreshing = false
    if spinner.isRefreshing { spinner.endRefreshing() }
  }
}

/// What a pushed page does on reaching another path.
enum Arrival: Equatable {
  case stay, close
  /// Leaves for a page of the catalog.
  case catalog(String)

  init(start: String, path: String, actor: Actor?, turns: String) {
    self = .stay
    // The player still has a step to take there.
    if Site.isUnfinished(path) { return }
    let parts = Site.parts(path)
    let listed = Site.isCatalog(path)
    if Site.isSignIn(start) {
      guard actor?.hasAccount == true, !Site.isSignIn(path) else { return }
      // Sign-in that leads to a game or table carries on there.
      if listed || parts == ["account"] || path == turns { self = .close }
    } else if Site.parts(start).first == "account" {
      // Signing out and deleting end at the plain home page.
      if listed && path != "/" && (actor == nil || actor?.id != nil) {
        self = .catalog(path)
      } else if listed || (actor != nil && actor?.id == nil) {
        self = .close
      }
    } else if listed {
      self = .catalog(path)
    } else if path == turns {
      self = .close
    }
  }
}

/// Where a link out of the catalog leads.
enum Exit: Equatable {
  case catalog(String), turns
  case push(Tab, String)

  init(_ path: String, turns: String) {
    if Site.isCatalog(path) {
      self = .catalog(path)
    } else if path == turns {
      self = .turns
    } else if Site.parts(path).first == "account" {
      self = .push(.you, path)
    } else {
      self = .push(.games, path)
    }
  }
}

struct HomeView: View {
  let home: Home
  @ObservedObject var host: WebHost

  var body: some View {
    // The page draws its own top bar and assumes no insets.
    WebSurface(host: host)
      .ignoresSafeArea(.keyboard)
      .background(Color.white)
      .background {
        // Shortcuts need a control to hang on. The page draws the visible ones.
        if Room.pad {
          ZStack {
            Button("") { home.search() }.keyboardShortcut("f", modifiers: .command)
            Button("") { home.back() }.keyboardShortcut("[", modifiers: .command)
          }
          .frame(width: 0, height: 0).opacity(0).accessibilityHidden(true)
        }
      }
      .toolbar(.hidden, for: .navigationBar)
      .overlay(alignment: .leading) {
        if host.canGoBack { EdgeSwipe { home.back() } }
      }
  }
}
