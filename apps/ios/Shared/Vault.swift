import Foundation
import Security
import os

/// Small items the app and its extensions share through one keychain group.
struct Vault {
  let site: Site
  var group: String? = Bundle.main.object(forInfoDictionaryKey: "ZolveryKeychain") as? String

  /// The one group the widget can read. The session never goes here.
  var forWidget: Vault {
    Vault(site: site, group: Bundle.main.object(forInfoDictionaryKey: "ZolveryWidgetKeychain") as? String)
  }

  private func query(_ key: String, shared: Bool) -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "zolvery \(site.name)",
      kSecAttrAccount as String: key,
    ]
    if shared, let group, !group.isEmpty { q[kSecAttrAccessGroup as String] = group }
    return q
  }

  func read(_ key: String) -> Data? {
    var q = query(key, shared: false)
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var out: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess else { return nil }
    return out as? Data
  }

  @discardableResult
  func write(_ key: String, _ data: Data?) -> Bool {
    SecItemDelete(query(key, shared: false) as CFDictionary)
    guard let data else { return true }
    var q = query(key, shared: true)
    q[kSecValueData as String] = data
    q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    var status = SecItemAdd(q as CFDictionary, nil)
    if status == errSecMissingEntitlement {
      q[kSecAttrAccessGroup as String] = nil
      status = SecItemAdd(q as CFDictionary, nil)
    }
    return status == errSecSuccess
  }

  func load<T: Decodable>(_ type: T.Type, _ key: String) -> T? {
    read(key).flatMap { try? JSONDecoder().decode(type, from: $0) }
  }

  @discardableResult
  func save<T: Encodable>(_ value: T?, _ key: String) -> Bool {
    write(key, value.flatMap { try? JSONEncoder().encode($0) })
  }
}

/// The session cookie's value. Only native code handles it.
struct Credential: Codable, Equatable {
  var token: String
  var expires: Date

  static let key = "session"

  static func current(in vault: Vault) -> Credential? {
    guard let c = vault.load(Credential.self, key), c.expires > Date() else { return nil }
    return c
  }

  func cookie(for site: Site) -> HTTPCookie? {
    var p: [HTTPCookiePropertyKey: Any] = [
      .name: site.cookieName, .value: token, .domain: site.host, .path: "/",
      .expires: expires, .sameSitePolicy: HTTPCookieStringPolicy.sameSiteLax.rawValue,
      HTTPCookiePropertyKey("HttpOnly"): "TRUE",
    ]
    if site.secure { p[.secure] = "TRUE" }
    return HTTPCookie(properties: p)
  }
}

/// The value of `task`, or nil when it takes longer than `seconds`.
@MainActor
func soon<T>(_ seconds: Double, _ task: Task<T?, Never>) async -> T? {
  await withCheckedContinuation { c in
    var done = false
    let finish: @MainActor (T?) -> Void = { v in
      if done { return }
      done = true
      c.resume(returning: v)
    }
    Task { finish(await task.value) }
    Task {
      try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
      finish(nil)
    }
  }
}

/// Timings and errors for the device log. Holds no tokens and no names.
enum Journal {
  private static let log = Logger(subsystem: "app.aprovan.zolvery", category: "journal")
  private static let side: String = {
    let path = Bundle.main.bundlePath
    return path.hasSuffix("Widget.appex") ? "widget" : path.hasSuffix(".appex") ? "chat" : "app"
  }()

  static func note(_ text: String) {
    log.notice("[zolvery] \(side, privacy: .public): \(text, privacy: .public)")
  }
}
