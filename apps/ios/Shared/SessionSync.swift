import Foundation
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
        WidgetKeys.forgetOthers(vault)
        Journal.note(now == nil ? "session cleared" : "session saved")
        changed?()
      }
      return false
    }
    // A renewed session keeps its token and moves its expiry.
    if started, let mine, let shared, mine.value == shared.token, let until = mine.expiresDate,
      until.timeIntervalSince(shared.expires) > 60
    {
      vault.save(Credential(token: shared.token, expires: until), Credential.key)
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
