import SwiftUI
import UIKit
import WebKit

/// Keeps one web store's session cookie in step with the shared keychain.
@MainActor
final class SessionSync: NSObject, WKHTTPCookieStoreObserver {
  let site: Site
  let vault: Vault
  let store: WKHTTPCookieStore
  /// The token both sides last agreed on.
  private var known: String?
  private var started = false
  private var queue: Task<Bool, Never>?
  var changed: (() -> Void)?

  init(site: Site, store: WKHTTPCookieStore) {
    self.site = site
    vault = Vault(site: site)
    self.store = store
    super.init()
    store.add(self)
  }

  func stop() { store.remove(self) }

  nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
    Task { @MainActor in _ = await self.sync() }
  }

  /// Returns true when the web store took a different session from the keychain.
  @discardableResult
  func sync() async -> Bool {
    let before = queue
    let next = Task { @MainActor () -> Bool in
      _ = await before?.value
      return await self.step()
    }
    queue = next
    return await next.value
  }

  private func step() async -> Bool {
    let all = await store.allCookies()
    let mine = all.first { $0.name == site.cookieName && $0.domain == site.host && !$0.value.isEmpty }
    let shared = Credential.current(in: vault)
    if started, mine?.value != known {
      // This web view signed in or out.
      let now = mine.map {
        Credential(token: $0.value, expires: $0.expiresDate ?? Date().addingTimeInterval(7 * 86400))
      }
      if vault.save(now, Credential.key) {
        known = now?.token
        Journal.note(now == nil ? "session cleared" : "session saved")
        changed?()
      }
      return false
    }
    let first = !started
    started = true
    known = shared?.token
    if mine?.value == shared?.token { return false }
    if let mine { await store.deleteCookie(mine) }
    if let c = shared?.cookie(for: site) {
      await store.setCookie(c)
      Journal.note("session restored")
    }
    return !first
  }
}

/// A web view of the site that reports what happens in it.
@MainActor
final class WebHost: NSObject, ObservableObject, WKNavigationDelegate, WKScriptMessageHandler
{
  let site: Site
  let chat: Bool
  let view: WKWebView
  let session: SessionSync
  var onEvent: ((BridgeEvent) -> Void)?
  /// Called with a path when the page heads somewhere this host doesn't show.
  var onLeave: ((String) -> Void)?
  var onOutside: ((URL) -> Void)?
  /// Called when the page starts or stops allowing the phone to be held sideways.
  var onTurns: ((Bool) -> Void)?
  var allows: (String) -> Bool = { _ in true }

  @Published var failed = false
  @Published var loading = true
  private(set) var path = "/"
  /// True once the page moved itself somewhere this host doesn't show.
  private(set) var wandered = false
  private var opened = Date()
  private var timed = false
  private var crashes = 0

  init(site: Site = .current, chat: Bool, store: WKWebsiteDataStore? = nil) {
    self.site = site
    self.chat = chat
    let config = WKWebViewConfiguration()
    let data = store ?? .default()
    config.websiteDataStore = data
    config.allowsInlineMediaPlayback = true
    config.applicationNameForUserAgent = "Mobile/15E148 ZolveryApp/1"
    let host = "{\"origin\":\"\(site.name)\",\"chat\":\(chat)}"
    let file = Bundle.main.url(forResource: "bridge", withExtension: "js")
    let bridge = file.flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
    config.userContentController.addUserScript(
      WKUserScript(
        source: "window.__zolveryHost = \(host);\n\(bridge)", injectionTime: .atDocumentStart,
        forMainFrameOnly: true))
    view = WKWebView(frame: .zero, configuration: config)
    session = SessionSync(site: site, store: data.httpCookieStore)
    super.init()
    config.userContentController.add(WeakHandler(self), name: "zolvery")
    view.navigationDelegate = self
    view.allowsBackForwardNavigationGestures = !chat
    view.allowsLinkPreview = false
    view.backgroundColor = .white
    view.scrollView.backgroundColor = .white
    if chat {
      view.scrollView.bounces = false
      view.scrollView.contentInsetAdjustmentBehavior = .never
    }
    #if DEBUG
      view.isInspectable = true
    #endif
  }

  func load(_ path: String) {
    self.path = path
    wandered = false
    failed = false
    loading = true
    opened = Date()
    timed = false
    Task {
      await session.sync()
      view.load(URLRequest(url: site.url(path)))
    }
  }

  func reload() { load(path) }
  func settle() { if wandered { reload() } }

  /// Picks up a session the other side changed.
  func resume() {
    Task {
      if await session.sync() { reload() }
    }
  }

  func close() {
    onEvent = nil
    onTurns = nil
    session.stop()
    view.stopLoading()
    view.configuration.userContentController.removeAllScriptMessageHandlers()
    view.loadHTMLString("", baseURL: nil)
    view.removeFromSuperview()
  }

  /// A picture of the game frame, for games with nothing hidden.
  func snapshot() async -> UIImage? {
    let js = """
      (() => { const f = document.querySelector('.game-frame[data-ready]'); if (!f) return null;
      const r = f.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()
      """
    guard let r = (try? await view.evaluateJavaScript(js)) as? [Double], r.count == 4 else {
      return nil
    }
    let rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3]).intersection(view.bounds)
    guard rect.width > 50, rect.height > 50 else { return nil }
    let c = WKSnapshotConfiguration()
    c.rect = rect
    c.snapshotWidth = 320
    return try? await view.takeSnapshot(configuration: c)
  }

  // MARK: Bridge

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    let o = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame, site.owns(scheme: o.protocol, host: o.host, port: o.port),
      let text = message.body as? String, let event = BridgeEvent(text)
    else { return }
    switch event {
    case .route(let p):
      if !allows(p) {
        wandered = true
        onLeave?(p)
        return
      }
      path = p
    case .table(let t, _):
      // Waiting for players or to accept an invitation isn't loading time.
      if t.match == nil || (t.isAhead && t.match?.me == nil) { timed = true }
    case .ready:
      if !timed {
        timed = true
        Journal.note(String(format: "board ready in %.2fs", Date().timeIntervalSince(opened)))
      }
      crashes = 0
    case .orientation(let turns):
      onTurns?(turns)
      return
    case .auth, .session:
      Task {
        await session.sync()
        onEvent?(event)
      }
      return
    default: break
    }
    onEvent?(event)
  }

  // MARK: Navigation

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async
    -> WKNavigationActionPolicy
  {
    guard let url = action.request.url else { return .cancel }
    // Game frames have their own sandbox.
    if let frame = action.targetFrame, !frame.isMainFrame { return .allow }
    if url.scheme == "about" { return .allow }
    if site.owns(url) {
      let p = (url.path.isEmpty ? "/" : url.path) + (url.query.map { "?\($0)" } ?? "")
      if !allows(p) {
        onLeave?(p)
        return .cancel
      }
      if action.targetFrame == nil {
        if chat { onLeave?(p) } else { webView.load(action.request) }
        return .cancel
      }
      return .allow
    }
    if !chat && Site.isIssuer(url) { return .allow }
    if ["http", "https", "mailto"].contains(url.scheme ?? "") { onOutside?(url) }
    return .cancel
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    // A new page says for itself whether it turns.
    onTurns?(false)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    loading = false
    Task { await session.sync() }
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    fail(error)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    fail(error)
  }

  private func fail(_ error: Error) {
    let e = error as NSError
    // Cancelled, or stopped by the policy above.
    if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
    Journal.note("page failed: \(e.domain) \(e.code)")
    onTurns?(false)
    loading = false
    failed = true
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    crashes += 1
    onTurns?(false)
    Journal.note("web content process ended (\(crashes))")
    if crashes <= 1 { reload() } else { failed = true }
  }
}

/// The content controller holds its handler strongly.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
  weak var target: WebHost?
  init(_ target: WebHost) { self.target = target }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    target?.userContentController(controller, didReceive: message)
  }
}

struct WebSurface: View {
  @ObservedObject var host: WebHost

  var body: some View {
    ZStack {
      Embedded(view: host.view)
      if host.failed {
        Notice(
          icon: "wifi.slash", title: "Can't reach Zolvery",
          text: "Check your connection and try again.", action: "Try again"
        ) { host.reload() }
        .background(Color.white)
      } else if host.loading {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.white)
      }
    }
  }
}

private struct Embedded: UIViewRepresentable {
  let view: WKWebView
  func makeUIView(context: Context) -> UIView {
    let box = UIView()
    view.frame = box.bounds
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    box.addSubview(view)
    return box
  }
  func updateUIView(_ box: UIView, context: Context) {}
}
