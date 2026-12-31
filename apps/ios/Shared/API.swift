import Foundation

struct APIError: LocalizedError {
  var status: Int
  var message: String
  var code: String?
  var errorDescription: String? { message }
  var offline: Bool { status == 0 || status == 502 || status == 503 || status == 504 }
  /// The site can sort this out: signing in, joining as a guest, or accepting terms.
  var needsSite: Bool { status == 401 || status == 403 }
}

/// Calls the server with the shared session.
final class API {
  let site: Site
  let vault: Vault
  private let session: URLSession

  init(site: Site = .current) {
    self.site = site
    vault = Vault(site: site)
    let c = URLSessionConfiguration.ephemeral
    c.httpCookieStorage = nil
    c.httpShouldSetCookies = false
    c.timeoutIntervalForRequest = 15
    session = URLSession(configuration: c)
  }

  var credential: Credential? { Credential.current(in: vault) }

  func data(_ path: String, body: [String: Any]? = nil, signed: Bool = true) async throws -> Data {
    var r = URLRequest(url: site.url(path))
    if signed, let c = credential {
      r.setValue("\(site.cookieName)=\(c.token)", forHTTPHeaderField: "Cookie")
    }
    if let body {
      r.httpMethod = "POST"
      r.setValue("application/json", forHTTPHeaderField: "Content-Type")
      r.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    let data: Data
    let response: URLResponse
    do {
      let got = try await session.data(for: r)
      data = got.0
      response = got.1
    } catch {
      throw APIError(status: 0, message: "Can't reach Zolvery. Check your connection.")
    }
    let http = response as? HTTPURLResponse
    let status = http?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
      throw APIError(
        status: status, message: o?["error"] as? String ?? "Something went wrong. Try again.",
        code: o?["code"] as? String)
    }
    return data
  }

  func get<T: Decodable>(_ type: T.Type, _ path: String, body: [String: Any]? = nil) async throws
    -> T
  {
    let d = try await data(path, body: body)
    do { return try JSONDecoder().decode(type, from: d) } catch {
      Journal.note("unreadable answer from \(path.split(separator: "/").prefix(2).joined(separator: "/"))")
      throw APIError(status: 500, message: "This version of the app can't read Zolvery's answer.")
    }
  }

  func actor() async throws -> Actor {
    struct S: Decodable { var actor: Actor }
    return try await get(S.self, "/api/session").actor
  }

  func tables() async throws -> [TableSummary] {
    if credential == nil { return [] }
    return try await get([TableSummary].self, "/api/tables")
  }

  func table(_ id: String) async throws -> TableState {
    try await get(ServerTable.self, "/api/tables/\(id)").state
  }

  /// Opens an invitation for two. Where the game allows, the host moves before sending it.
  func open(_ game: String) async throws -> TableState {
    let body: [String: Any] = [
      "game": game, "casual": true, "direct": false, "pace": "unhurried", "players": 2,
    ]
    return try await get(ServerTable.self, "/api/tables", body: body).state
  }

  @discardableResult
  func act(_ id: String, _ action: String, _ body: [String: Any] = [:]) async throws -> TableState {
    try await get(ServerTable.self, "/api/tables/\(id)/\(action)", body: body).state
  }

  /// The picture the server draws for a shared link, from what a spectator sees.
  /// Nil when the server has none.
  func preview(_ path: String) async -> Data? {
    struct P: Decodable {
      struct Image: Decodable { var url: String }
      var kind: String
      var image: Image
    }
    guard let d = try? await data(Site.query("/api/preview", "path", path), signed: false),
      let p = try? JSONDecoder().decode(P.self, from: d), p.kind != "site",
      let u = URL(string: p.image.url), u.path.hasPrefix("/preview/")
    else { return nil }
    return try? await data(u.path, signed: false)
  }
}
