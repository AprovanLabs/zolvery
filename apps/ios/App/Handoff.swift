import AuthenticationServices
import CryptoKit
import Security
import UIKit

/// Sign-in through the system's browser sheet, which the server uses when it offers
/// sign-in with other accounts and when deleting an account may visit Apple.
enum Handoff {
  static let agent = "ZolveryHandoff/1"
  static let scheme = "app.aprovan.zolvery"
  static let failed = "/signin?error=failed"
  static let expired = "/signin?error=expired"

  static func verifier() -> String? {
    var b = [UInt8](repeating: 0, count: 32)
    return SecRandomCopyBytes(kSecRandomDefault, b.count, &b) == errSecSuccess
      ? base64url(Data(b)) : nil
  }

  static func challenge(_ verifier: String) -> String {
    base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
  }

  static func isStart(_ url: URL, site: Site) -> Bool {
    site.owns(url) && url.path == "/api/auth/handoff"
  }

  static func start(_ url: URL, verifier: String) -> URL? {
    guard var c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    let items = (c.percentEncodedQueryItems ?? []).filter { $0.name != "challenge" }
    c.percentEncodedQueryItems = items + [URLQueryItem(name: "challenge", value: challenge(verifier))]
    return c.url
  }

  private static func wellFormed(_ code: String) -> Bool {
    code.utf8.count == 43
      && code.utf8.allSatisfy {
        (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 45
          || $0 == 95
      }
  }

  /// The path to load in the web view after the sheet returns. Nil leaves the page alone.
  static func finish(_ callback: URL?, error: Error?, verifier: String) -> String? {
    if let error {
      let e = error as NSError
      let cancelled =
        e.domain == ASWebAuthenticationSessionErrorDomain
        && e.code == ASWebAuthenticationSessionError.canceledLogin.rawValue
      return cancelled ? nil : failed
    }
    guard let callback else { return failed }
    let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
    guard callback.scheme == scheme, callback.host == "signin",
      !items.contains(where: { $0.name == "error" }),
      let code = items.first(where: { $0.name == "code" })?.value, wellFormed(code)
    else { return expired }
    return "/api/auth/handoff/finish?code=\(code)&verifier=\(verifier)"
  }
}

/// One sign-in sheet at a time for a web view.
@MainActor
final class HandoffSheet: NSObject, Detour, ASWebAuthenticationPresentationContextProviding {
  private let site: Site
  private var session: ASWebAuthenticationSession?
  private var window: UIWindow?

  init(site: Site) { self.site = site }

  var agent: String { Handoff.agent }
  func takes(_ url: URL) -> Bool { Handoff.isStart(url, site: site) }

  /// `done` gets the path to load next, or nil when the player cancelled.
  func begin(_ url: URL, over window: UIWindow?, done: @escaping (String?) -> Void) {
    guard session == nil else { return }
    guard let verifier = Handoff.verifier(), let start = Handoff.start(url, verifier: verifier)
    else { return done(Handoff.failed) }
    self.window = window
    let s = ASWebAuthenticationSession(url: start, callback: .customScheme(Handoff.scheme)) {
      @Sendable [weak self] callback, error in
      let next = Handoff.finish(callback, error: error, verifier: verifier)
      Task { @MainActor in
        guard let self, self.session != nil else { return }
        self.session = nil
        done(next)
      }
    }
    // A private sheet skips the system's consent alert and keeps no sign-in.
    s.prefersEphemeralWebBrowserSession = true
    s.presentationContextProvider = self
    session = s
    if !s.start() {
      session = nil
      done(Handoff.failed)
    }
  }

  func cancel() {
    let s = session
    session = nil
    s?.cancel()
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    window
      ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
      ?? ASPresentationAnchor()
  }
}
