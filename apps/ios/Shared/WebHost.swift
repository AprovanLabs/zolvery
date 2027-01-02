import SwiftUI
import UIKit
import WebKit

typealias Reply = Result<[String: Any], BridgeError>

/// Why a page can't be shown, from the page itself.
struct Problem: Equatable {
  var why: Trouble
  var message: String
}

/// Sign-in that leaves the web view for a sheet and comes back.
@MainActor
protocol Detour: AnyObject {
  var agent: String { get }
  func takes(_ url: URL) -> Bool
  /// `done` gets the path to load next, or nil to stay.
  func begin(_ url: URL, over window: UIWindow?, done: @escaping (String?) -> Void)
  func cancel()
}

/// A web view of the site that talks to the page over bridge v2.
@MainActor
final class WebHost: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
  let site: Site
  let surface: Surface
  let view: WKWebView
  let session: SessionSync
  /// Answers the calls this host doesn't answer itself.
  var onCall: ((Call) async -> Reply)?
  /// Called with a path when the page heads somewhere `allows` refuses.
  var onLeave: ((String) -> Void)?
  var onOutside: ((URL) -> Void)?
  /// Called when the document that made calls goes away.
  var onGone: (() -> Void)?
  /// Called once the page has greeted this host.
  var onHello: (() -> Void)?
  var allows: (String) -> Bool = { _ in true }
  var style = "expanded"

  @Published var failed = false
  @Published var loading = true
  @Published var problem: Problem?
  @Published private(set) var path = "/"
  @Published private(set) var canGoBack = false
  /// True once the page has greeted this host over the bridge.
  private(set) var greeted = false
  /// True once the page moved itself somewhere this host doesn't show.
  private(set) var wandered = false
  private var opened = Date()
  private var timed = false
  private var crashes = 0
  private var closed = false
  /// True from the end of a detour until the page it leads to has loaded.
  private(set) var following = false
  private let detour: Detour?
  /// Whether this is the web view at the root of the Games tab.
  let root: Bool

  init(site: Site = .current, surface: Surface, store: WKWebsiteDataStore? = nil, detour: Detour? = nil, root: Bool = false) {
    self.site = site
    self.root = root && surface == .app
    self.detour = detour
    self.surface = surface
    let config = WKWebViewConfiguration()
    let data = store ?? .default()
    config.websiteDataStore = data
    config.allowsInlineMediaPlayback = true
    // The site lays itself out by width. This keeps one CSS pixel to one point at
    // every window size, where an iPad's desktop mode may scale the page down.
    if Room.pad { config.defaultWebpagePreferences.preferredContentMode = .mobile }
    config.applicationNameForUserAgent = "Mobile/15E148 ZolveryApp/\(Bridge.version)" + Build.mark(surface) + (detour.map { " \($0.agent)" } ?? "")
    var script = Bridge.setup(site, surface, root: self.root)
    #if DEBUG
      // A reset also forgets what earlier tests left in web storage, once per launch.
      if ProcessInfo.processInfo.environment["ZOLVERY_RESET"] == "1" {
        script += "try { if (localStorage.getItem('zolvery.test') !== '\(TestHooks.launch)') { localStorage.clear(); localStorage.setItem('zolvery.test', '\(TestHooks.launch)') } } catch {}"
      }
      // UI tests start as a player who knows every game's rules.
      if ProcessInfo.processInfo.environment["ZOLVERY_KNOWN"] == "1" || TestHooks.known {
        script += "try { localStorage.setItem('zolvery.known', '\"all\"') } catch {}"
      }
    #endif
    config.userContentController.addUserScript(
      WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    view = WKWebView(frame: .zero, configuration: config)
    session = SessionSync(site: site, store: data.httpCookieStore)
    super.init()
    config.userContentController.addScriptMessageHandler(
      WeakHandler(self), contentWorld: .page, name: Bridge.handler)
    view.navigationDelegate = self
    view.uiDelegate = self
    view.allowsLinkPreview = false
    view.isOpaque = false
    view.backgroundColor = .white
    view.scrollView.backgroundColor = .white
    view.scrollView.contentInsetAdjustmentBehavior = .never
    if surface == .chat { view.scrollView.bounces = false }
    #if DEBUG
      view.isInspectable = true
    #endif
  }

  func load(_ path: String) {
    self.path = path
    wandered = false
    canGoBack = false
    failed = false
    problem = nil
    loading = true
    greeted = false
    opened = Date()
    timed = false
    Task {
      await session.sync()
      guard !closed else { return }
      view.load(URLRequest(url: site.url(path)))
    }
  }

  /// Follows a one-time address. A reload afterwards goes back to where the page was.
  private func follow(_ next: String) {
    let before = path
    load(next)
    following = true
    if !Site.validPage(next) { path = before }
  }

  func reload() { load(path) }
  func settle() { if wandered { reload() } }

  /// Goes to another page, inside the loaded one when it can.
  func go(_ path: String) {
    Task {
      if greeted, !failed, problem == nil, await send("navigate", ["path": path]) { return }
      load(path)
    }
  }

  /// Picks up a session the other side changed.
  func resume() {
    Task {
      if await session.sync() { reload() } else { await send("resume") }
    }
  }

  /// Tells the page something. False when the page didn't take it.
  @discardableResult
  func send(_ event: String, _ data: [String: Any] = [:]) async -> Bool {
    guard greeted, !closed else { return false }
    let r = try? await view.callAsyncJavaScript(
      "return window.__zolveryBridge?.receive(e) ?? false",
      arguments: ["e": Bridge.event(event, data)], in: nil, contentWorld: .page)
    return (r as? Bool) ?? false
  }

  func close() {
    closed = true
    onGone?()
    onGone = nil
    detour?.cancel()
    onCall = nil
    onHello = nil
    onLeave = nil
    onOutside = nil
    session.stop()
    view.stopLoading()
    view.configuration.userContentController.removeAllScriptMessageHandlers()
    view.loadHTMLString("", baseURL: nil)
    view.removeFromSuperview()
  }

  // MARK: Bridge

  fileprivate func hear(_ message: WKScriptMessage) async -> String {
    let o = message.frameInfo.securityOrigin
    guard !closed, message.frameInfo.isMainFrame,
      site.owns(scheme: o.protocol, host: o.host, port: o.port)
    else { return Bridge.reply(.failure(.unsupported)) }
    guard let text = message.body as? String else { return Bridge.reply(.failure(.invalid)) }
    switch Bridge.parse(text, site: site, surface: surface, root: root) {
    case .failure(let e):
      Journal.note("bridge call refused: \(e.rawValue)")
      return Bridge.reply(.failure(e))
    case .success(let call):
      return Bridge.reply(await answer(call))
    }
  }

  private func answer(_ call: Call) async -> Reply {
    let ok: Reply = .success([:])
    // A page that lost the server can find it again by itself.
    if problem?.why == .offline {
      switch call {
      case .ready, .table: problem = nil
      default: break
      }
    }
    switch call {
    case .hello(let versions):
      guard versions.contains(Bridge.version) else { return .failure(.unsupported) }
      greeted = true
      loading = false
      // After the page has its answer.
      if let onHello { Task { onHello() } }
      return .success([
        "v": Bridge.version, "capabilities": Bridge.capabilities(surface, root: root), "style": style,
      ])
    case .route(let p, _, let back):
      if !allows(p) {
        wandered = true
        onLeave?(p)
        return ok
      }
      wandered = false
      path = p
      canGoBack = back
      loading = false
    case .ready:
      if !timed {
        timed = true
        Journal.note(String(format: "board ready in %.2fs", Date().timeIntervalSince(opened)))
      }
      crashes = 0
      loading = false
    case .session:
      await session.sync()
    case .appTransaction:
      let jws = await Install.shared.jws(API(site: site, surface: surface))
      return .success(["jws": jws.map { $0 as Any } ?? NSNull()])
    case .haptic(let f):
      Haptics.play(f)
      return ok
    case .unavailable(let why, let message):
      Journal.note("unavailable: \(why.rawValue)")
      loading = false
      // The catalog explains its own trouble.
      if root { return ok }
      problem = Problem(why: why, message: message)
    case .openOutside(let url):
      onOutside?(url)
      return ok
    default: break
    }
    guard let onCall else { return .failure(.failed) }
    return await onCall(call)
  }

  // MARK: Navigation

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async
    -> WKNavigationActionPolicy
  {
    guard let url = action.request.url else { return .cancel }
    // Game frames have their own sandbox.
    if let frame = action.targetFrame, !frame.isMainFrame { return .allow }
    if url.scheme == "about" { return .allow }
    // The catalog signs in through a page pushed over it.
    if !root, let detour, detour.takes(url) {
      let blank = webView.url == nil || webView.backForwardList.currentItem == nil
      detour.begin(url, over: webView.window) { [weak self] next in
        guard let self, !closed else { return }
        if let next {
          follow(next)
        } else if blank {
          Task { _ = await self.onCall?(.close) }
        }
      }
      return .cancel
    }
    if let p = site.path(of: url) {
      if !allows(p) {
        onLeave?(root && !Site.validPage(p) && Site.isSignIn(p) ? "/signin" : p)
        return .cancel
      }
      if action.targetFrame == nil {
        webView.load(action.request)
        return .cancel
      }
      return .allow
    }
    if surface == .app && !root && Site.isIssuer(url) {
      if action.targetFrame == nil {
        webView.load(action.request)
        return .cancel
      }
      return .allow
    }
    if Site.isProvider(url) {
      Journal.note("kept a sign-in page out of Safari")
      if root {
        onLeave?("/signin?error=failed")
      } else if surface == .app {
        Task { load("/signin?error=failed") }
      }
      return .cancel
    }
    if ["http", "https", "mailto", "tel", "sms"].contains(url.scheme?.lowercased() ?? "") {
      onOutside?(url)
    }
    return .cancel
  }

  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = action.request.url {
      if site.owns(url) {
        webView.load(action.request)
      } else if !Site.isProvider(url) {
        onOutside?(url)
      }
    }
    return nil
  }

  /// The page asks the player before it requests motion, so only the site's own frame gets it.
  func webView(
    _ webView: WKWebView,
    requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo
  ) async -> WKPermissionDecision {
    surface == .app && frame.isMainFrame
      && site.owns(scheme: origin.protocol, host: origin.host, port: origin.port) ? .grant : .deny
  }

  /// Only the app itself listens, through the `listen` call.
  func webView(
    _ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
    initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType
  ) async -> WKPermissionDecision {
    type == .camera ? .prompt : .deny
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    guard !closed else { return }
    onGone?()
    greeted = false
    canGoBack = false
    // Known before the page reports its route, which can come after its session.
    following = false
    if surface == .app, let p = webView.url.flatMap(site.path(of:)), Site.validPage(p) { path = p }
    // A new page says for itself whether it turns.
    if surface == .app, let onCall { Task { _ = await onCall(.orientation(turns: false)) } }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    loading = false
    guard !closed else { return }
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
    if closed || e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) {
      return
    }
    Journal.note("page failed: \(e.domain) \(e.code)")
    onGone?()
    if surface == .app, let onCall { Task { _ = await onCall(.orientation(turns: false)) } }
    loading = false
    following = false
    failed = true
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    guard !closed else { return }
    crashes += 1
    onGone?()
    Journal.note("web content process ended (\(crashes))")
    if crashes <= 1 { reload() } else { failed = true }
  }
}

/// The content controller holds its handler strongly.
@MainActor
private final class WeakHandler: NSObject, WKScriptMessageHandlerWithReply {
  weak var target: WebHost?
  init(_ target: WebHost) { self.target = target }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) async -> (Any?, String?) {
    guard let target else { return (Bridge.reply(.failure(.failed)), nil) }
    return (await target.hear(message), nil)
  }
}

@MainActor
enum Haptics {
  static let key = "haptics"
  static var on: Bool { UserDefaults.standard.object(forKey: key) as? Bool ?? true }

  static func play(_ f: Feel) {
    guard on else { return }
    switch f {
    case .tap: UIImpactFeedbackGenerator(style: .light).impactOccurred()
    case .success: UINotificationFeedbackGenerator().notificationOccurred(.success)
    case .warning: UINotificationFeedbackGenerator().notificationOccurred(.warning)
    }
  }
}

#if DEBUG
  /// Lets UI tests reach the extension, which takes no launch environment.
  enum TestHooks {
    static let launch = UUID().uuidString
    static var known: Bool { Vault(site: .current).read("known") != nil }
  }
#endif

struct WebSurface: View {
  @ObservedObject var host: WebHost
  /// What the button on a problem screen says and does.
  var leave: (label: String, run: () -> Void)?

  var body: some View {
    ZStack {
      Embedded(view: host.view)
      if host.failed || host.problem?.why == .offline {
        Notice.offline { host.reload() }.background(Color.white)
      } else if let p = host.problem {
        ProblemView(problem: p, leave: leave).background(Color.white)
      } else if host.loading {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.white)
      }
    }
  }
}

struct ProblemView: View {
  let problem: Problem
  var leave: (label: String, run: () -> Void)?

  private var look: (icon: String, title: String, text: String) {
    switch problem.why {
    case .closed: ("clock", "This table has closed", "Tables close when everyone leaves or time runs out.")
    case .barred: ("hand.raised", "You can't join this table", "One of you may have blocked the other.")
    case .removed: ("xmark.circle", "This game was removed", "It isn't available anymore.")
    case .notInApp: ("square.dashed", "Not in the app", "This isn't available in the app.")
    case .offline: ("wifi.slash", "Can't reach Zolvery", "Check your connection and try again.")
    }
  }

  var body: some View {
    Notice(
      icon: look.icon, title: look.title,
      text: problem.message.isEmpty ? look.text : problem.message,
      action: leave?.label, run: leave?.run ?? {})
  }
}

private struct Embedded: UIViewRepresentable {
  let view: WKWebView
  func makeUIView(context: Context) -> UIView {
    let box = UIView()
    place(in: box)
    return box
  }
  func updateUIView(_ box: UIView, context: Context) {
    if view.superview == nil { place(in: box) }
  }
  private func place(in box: UIView) {
    view.frame = box.bounds
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    box.addSubview(view)
  }
}
