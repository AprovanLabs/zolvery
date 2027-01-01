import Foundation
import StoreKit

/// Ties this install to the player, so the server hears when a parent withdraws consent.
/// Every install does this alike, so it says nothing about age.
@MainActor
final class Install {
  static let shared = Install()
  /// The app leaves its copy here in case the extension can't get one.
  nonisolated static let key = "install"

  private var held: String?
  private var fetching: Task<String?, Never>?
  private var linked: String?
  private var linking = false
  private var over = false
  private let fetch: () async -> String?

  init(fetch: (() async -> String?)? = nil) {
    self.fetch = fetch ?? Install.fromStore
  }

  private static func fromStore() async -> String? {
    #if DEBUG
      if !Site.current.secure { return made() }
    #endif
    // Never `refresh()`, which can ask the player to sign in.
    return try? await AppTransaction.shared.jwsRepresentation
  }

  #if DEBUG
    /// What a development server accepts in place of Apple's.
    static func made() -> String {
      let head = Data(#"{"alg":"ES256"}"#.utf8)
      let body = Data(
        #"{"bundleId":"app.aprovan.zolvery","appTransactionId":"sim-1","receiptType":"LocalTesting"}"#
          .utf8)
      return "\(base64url(head)).\(base64url(body)).dev"
    }
  #endif

  /// Apple's signed record of this install, or nil when there is none in time.
  func jws(_ api: API) async -> String? {
    if let held { return held }
    let fetch = fetch
    let task = fetching ?? Task { await fetch() }
    fetching = task
    let got = await soon(8, task)
    if fetching == task { fetching = nil }
    if let got, !got.isEmpty {
      held = got
      if api.surface == .app, api.vault.read(Install.key) != Data(got.utf8) {
        api.vault.write(Install.key, Data(got.utf8))
      }
      return got
    }
    guard api.surface == .chat, let d = api.vault.read(Install.key) else { return nil }
    return String(data: d, encoding: .utf8)
  }

  /// Whether an answer settles the matter for this launch.
  static func settles(_ status: Int) -> Bool {
    status != 0 && status != 401 && status != 408 && status != 429 && status < 500
  }

  /// Links once per session and launch. Failures stay quiet.
  func link(_ api: API) async {
    guard !over, !linking, let token = api.credential?.token, token != linked else { return }
    linking = true
    defer { linking = false }
    guard let jws = await jws(api) else { return }
    do {
      _ = try await api.data("/api/app/transaction", body: ["jws": jws])
      linked = token
    } catch let e as APIError {
      if Install.settles(e.status) { over = true }
    } catch {}
  }
}

/// Base64 for addresses, without padding.
func base64url(_ d: Data) -> String {
  d.base64EncodedString().replacingOccurrences(of: "+", with: "-")
    .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}
