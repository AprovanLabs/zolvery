import Foundation
import Security
import os

/// Small items the app and its Messages extension share through one keychain group.
struct Vault {
  let site: Site
  var group: String? = Bundle.main.object(forInfoDictionaryKey: "ZolveryKeychain") as? String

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

/// Notes for testers, who have no debugger. Holds no tokens and no names.
enum Journal {
  private static let vault = Vault(site: .current)
  private static let limit = 150
  private static let log = Logger(subsystem: "app.aprovan.zolvery", category: "journal")
  private static let side = Bundle.main.bundlePath.hasSuffix(".appex") ? "chat" : "app"
  private static let clock: DateFormatter = {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "MM-dd HH:mm:ss"
    return f
  }()

  static func lines() -> [String] { vault.load([String].self, "journal") ?? [] }

  static func note(_ text: String) {
    let line = "\(clock.string(from: Date())) \(side): \(text)"
    log.notice("[zolvery] \(line, privacy: .public)")
    vault.save(Array((lines() + [line]).suffix(limit)), "journal")
  }

  static func clear() { vault.write("journal", nil) }
}
