import Foundation
import XCTest

/// A player on the local development server, driven over HTTP.
final class Player: NSObject, URLSessionTaskDelegate {
  static let origin = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"] ?? "http://127.0.0.1:3799"
  let name: String
  private var jar: [String: String] = [:]
  private lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)

  var token: String { jar["zolvery_session"] ?? "" }

  init(_ name: String) {
    self.name = name
    super.init()
  }

  static func signedIn(_ name: String) async throws -> Player {
    let p = Player(name)
    let (_, start) = try await p.call("/api/auth/signin")
    let to = start.value(forHTTPHeaderField: "Location") ?? ""
    let state =
      URLComponents(string: to)?.queryItems?.first { $0.name == "state" }?.value ?? ""
    _ = try await p.call("/api/auth/callback?state=\(state)&code=\(name.lowercased())")
    let terms = ProcessInfo.processInfo.environment["ZOLVERY_TERMS"].flatMap { Int($0) } ?? 3
    _ = try await p.post("/api/account/terms", ["version": terms])
    _ = try await p.post("/api/account/name", ["name": name])
    return p
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func call(_ path: String, _ body: [String: Any]? = nil) async throws -> (Data, HTTPURLResponse) {
    var r = URLRequest(url: URL(string: Player.origin + path)!)
    r.httpShouldHandleCookies = false
    r.setValue(jar.map { "\($0.key)=\($0.value)" }.joined(separator: "; "), forHTTPHeaderField: "Cookie")
    if let body {
      r.httpMethod = "POST"
      r.setValue("application/json", forHTTPHeaderField: "Content-Type")
      r.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    let (data, response) = try await session.data(for: r)
    let http = response as! HTTPURLResponse
    var fields: [String: String] = [:]
    for (k, v) in http.allHeaderFields { fields["\(k)"] = "\(v)" }
    for c in HTTPCookie.cookies(withResponseHeaderFields: fields, for: r.url!) {
      jar[c.name] = c.value.isEmpty ? nil : c.value
    }
    if http.statusCode >= 400 {
      throw NSError(
        domain: "server", code: http.statusCode,
        userInfo: [NSLocalizedDescriptionKey: "\(path): \(String(decoding: data, as: UTF8.self))"])
    }
    return (data, http)
  }

  @discardableResult
  func post(_ path: String, _ body: [String: Any] = [:]) async throws -> [String: Any] {
    let (data, _) = try await call(path, body)
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
  }

  func get(_ path: String) async throws -> Any {
    let (data, _) = try await call(path)
    return try JSONSerialization.jsonObject(with: data)
  }

  /// Opens a table with the game's chat preset.
  func open(_ game: String = "four-in-a-row") async throws -> String {
    let t = try await post("/api/tables", ["game": game, "preset": "chat"])
    return t["id"] as! String
  }

  /// A Four in a Row table where `other` moved first and this player is up.
  func awaiting(from other: Player, moves: [Int] = [3]) async throws -> String {
    let id = try await other.open()
    try await post("/api/tables/\(id)/join")
    for (i, col) in moves.enumerated() { try await (i % 2 == 0 ? other : self).drop(id, col) }
    return id
  }

  func favorite(_ game: String) async throws {
    let s = try await get("/api/session") as! [String: Any]
    let id = (s["actor"] as! [String: Any])["id"] as! String
    try await post("/api/favorites/\(game)", ["account": id, "on": true])
  }

  static func catalog() async throws -> [String: Any] {
    try await Player("").get("/api/app/catalog") as! [String: Any]
  }

  func tables() async throws -> [[String: Any]] {
    try await get("/api/tables") as? [[String: Any]] ?? []
  }

  func match(_ table: String) async throws -> (id: String, seq: Int, me: Int, turn: [Int]) {
    let t = try await get("/api/tables/\(table)") as! [String: Any]
    let m = t["match"] as! [String: Any]
    let o = m["observation"] as! [String: Any]
    return (m["id"] as! String, o["seq"] as! Int, o["me"] as? Int ?? -1, o["turn"] as! [Int])
  }

  func drop(_ table: String, _ col: Int) async throws {
    let m = try await match(table)
    let move: [Any] = ["drop", col]
    try await post("/api/matches/\(m.id)/moves", ["move": move, "seq": m.seq])
  }
}
