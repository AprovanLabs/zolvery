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
  /// Whose catalog this client reads.
  let surface: Surface
  private let session: URLSession

  init(site: Site = .current, surface: Surface = .app) {
    self.site = site
    self.surface = surface
    vault = Vault(site: site)
    let c = URLSessionConfiguration.ephemeral
    c.httpCookieStorage = nil
    c.httpShouldSetCookies = false
    c.timeoutIntervalForRequest = 15
    c.httpAdditionalHeaders = ["User-Agent": "Zolvery/\(Build.version) ZolveryApp/\(Bridge.version)"]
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
    return try await get([TableSummary].self, "/api/tables").filter { Site.validID($0.id) }
  }

  func invites() async throws -> [TableInvite] {
    if credential == nil { return [] }
    return try await get([TableInvite].self, "/api/table-invites")
  }

  func decline(_ table: String) async throws {
    _ = try await data("/api/table-invites/\(table)/decline", body: [:])
  }

  func leave(_ table: String) async throws {
    _ = try await data("/api/tables/\(table)/leave", body: [:])
  }

  /// Opens a table with the game's chat preset and returns its id.
  func open(_ game: String, players: Int) async throws -> String {
    struct T: Decodable { var id: String }
    let body: [String: Any] = ["game": game, "preset": "chat", "players": players]
    let id = try await get(T.self, "/api/tables", body: body).id
    guard Site.validID(id) else { throw APIError(status: 500, message: "Something went wrong. Try again.") }
    return id
  }

  /// Fetches the catalog and keeps it for the next launch.
  func catalog() async throws -> Catalog {
    let d = try await data("/api/app/catalog?for=\(surface.rawValue)", signed: false)
    guard let c = try? JSONDecoder().decode(Catalog.self, from: d) else {
      Journal.note("unreadable catalog")
      throw APIError(status: 500, message: "This version of the app can't read Zolvery's games.")
    }
    try? d.write(to: cacheFile, options: .atomic)
    return c
  }

  var cachedCatalog: Catalog? {
    (try? Data(contentsOf: cacheFile)).flatMap { try? JSONDecoder().decode(Catalog.self, from: $0) }
  }

  private var cacheFile: URL {
    let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("catalog-\(surface.rawValue)-\(site.host)-\(site.port).json")
  }

  func push() async throws -> PushSettings { try await get(PushSettings.self, "/api/notifications") }

  func pushOn(token: String, environment: String) async throws -> PushSettings {
    try await get(
      PushSettings.self, "/api/notifications",
      body: ["transport": "apns", "endpoint": token, "environment": environment])
  }

  func pushOff() async throws { _ = try await data("/api/notifications/off", body: [:]) }

  /// A picture the server draws, such as a game's icon.
  func picture(_ path: String) async -> Data? {
    guard Site.validPicture(path) else { return nil }
    return try? await data(path, signed: false)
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
      let u = URL(string: p.image.url)
    else { return nil }
    return await picture(u.path)
  }
}
