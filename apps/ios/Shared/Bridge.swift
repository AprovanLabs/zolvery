import Foundation

enum Surface: String { case app, chat }

enum Reason: String, Decodable { case invite, move, over, rematch, start }
enum Trouble: String, Decodable { case closed, barred, removed, notInApp, offline }
enum Feel: String, Decodable { case tap, success, warning }
enum Outcome: String { case sent, staged, needsTap, cancelled, failed }
enum PushState: String { case on, off, blocked, none }

struct Sharing: Equatable {
  var url: URL
  var title: String
  var text: String?
  var table: String?
}

/// A call from the page over bridge v2. See `packages/kit/src/platform/bridge.ts`.
enum Call: Equatable {
  case hello(versions: [Int])
  case route(path: String, title: String, canGoBack: Bool)
  case ready(path: String)
  case session(Actor)
  case share(Sharing)
  case table(ChatTable)
  case turnDone(Reason, ChatTable)
  case unavailable(Trouble, message: String)
  case expand
  case close
  case openApp(String)
  case openOutside(URL)
  case pushState, enablePush, disablePush
  case badge(Int)
  case seen(String)
  case haptic(Feel)
  case orientation(turns: Bool)
  case appTransaction
  case listen(on: Bool, hints: [String])
  case refreshed
}

enum BridgeError: String, Error { case unsupported, invalid, failed }

enum Bridge {
  static let version = 2
  static let handler = "zolveryBridge"
  static let limit = 32_768

  /// `root` is the web view at the root of the Games tab, which shows no games.
  static func capabilities(_ s: Surface, root: Bool = false) -> [String] {
    let both = [
      "hello", "route", "ready", "sessionChanged", "share", "unavailable", "close", "openApp",
      "openOutside", "haptic", "appTransaction",
    ]
    let app = both + ["pushState", "enablePush", "disablePush", "badge", "seen"]
    switch s {
    case .chat: return both + ["table", "turnDone", "expand"]
    case .app: return app + (root ? ["refreshed"] : ["orientation", "listen"])
    }
  }

  static func setup(_ site: Site, _ s: Surface, root: Bool = false) -> String {
    var host: [String: Any] = ["v": version, "origin": site.name, "surface": s.rawValue,
      "platform": "ios", "build": Build.label]
    if root && s == .app { host["root"] = true }
    return "window.__zolveryHost = " + json(host) + ";"
  }

  private struct Head: Decodable {
    var v: Int
    var call: String
  }
  private struct Body<A: Decodable>: Decodable { var args: A }

  private struct Args: Decodable {
    var versions: [Int]?
    var path: String?
    var title: String?
    var canGoBack: Bool?
    var id: String?
    var name: String?
    var guest: Bool?
    var url: String?
    var text: String?
    var table: String?
    var reason: String?
    var message: String?
    var count: Int?
    var kind: String?
    var turns: Bool?
  }
  private struct ListenArgs: Decodable {
    var on: Bool
    var hints: [String]
    enum CodingKeys: String, CodingKey { case on, hints }
    private struct Hint: Decodable {
      var text: String?
      init(from d: Decoder) { text = try? d.singleValueContainer().decode(String.self) }
    }
    init(from d: Decoder) throws {
      let c = try d.container(keyedBy: CodingKeys.self)
      on = try c.decode(Bool.self, forKey: .on)
      // Hints only help, so unusable ones are skipped.
      let all = (try? c.decode([Hint].self, forKey: .hints)) ?? []
      let usable = all.compactMap { $0.text?.trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { !$0.isEmpty && $0.utf16.count <= 80 }
      hints = on ? Array(usable.prefix(40)) : []
    }
  }
  private struct TableArgs: Decodable {
    var table: ChatTable
    var reason: Reason?
  }

  static func parse(_ text: String, site: Site, surface: Surface, root: Bool = false) -> Result<Call, BridgeError> {
    guard text.utf8.count <= limit else { return .failure(.invalid) }
    let data = Data(text.utf8)
    let d = JSONDecoder()
    guard let head = try? d.decode(Head.self, from: data) else { return .failure(.invalid) }
    guard head.v == version, capabilities(surface, root: root).contains(head.call) else {
      return .failure(.unsupported)
    }
    do {
      return .success(try read(head.call, data, site))
    } catch {
      return .failure(.invalid)
    }
  }

  private static func read(_ call: String, _ data: Data, _ site: Site) throws -> Call {
    let d = JSONDecoder()
    func need<T>(_ v: T?) throws -> T {
      guard let v else { throw BridgeError.invalid }
      return v
    }
    func page(_ p: String?) throws -> String { try need(p.flatMap { Site.validPage($0) ? $0 : nil }) }
    func id(_ s: String?) throws -> String { try need(s.flatMap { Site.validID($0) ? $0 : nil }) }
    func link(_ s: String?) throws -> URL {
      try need(s.flatMap { $0.count <= 2000 ? (Site.validPage($0) ? site.url($0) : URL(string: $0)) : nil })
    }

    switch call {
    case "expand": return .expand
    case "appTransaction": return .appTransaction
    case "close": return .close
    case "refreshed": return .refreshed
    case "pushState": return .pushState
    case "enablePush": return .enablePush
    case "disablePush": return .disablePush
    case "ready":
      return .ready(path: trim((try? d.decode(Body<Args>.self, from: data))?.args.path, 2000))
    case "listen":
      let l = try d.decode(Body<ListenArgs>.self, from: data).args
      return .listen(on: l.on, hints: l.hints)
    case "table": return .table(try d.decode(Body<TableArgs>.self, from: data).args.table)
    case "turnDone":
      let t = try d.decode(Body<TableArgs>.self, from: data).args
      return .turnDone(try need(t.reason), t.table)
    default: break
    }
    let a = try d.decode(Body<Args>.self, from: data).args
    switch call {
    case "hello":
      let v = try need(a.versions)
      guard v.count <= 20 else { throw BridgeError.invalid }
      return .hello(versions: v)
    case "route":
      // A page may pass through the sign-in routes under /api/auth.
      let p = try need(a.path)
      guard p.hasPrefix("/"), !p.hasPrefix("//"), p.count <= 2000 else { throw BridgeError.invalid }
      return .route(path: p, title: trim(a.title, 80), canGoBack: a.canGoBack ?? false)
    case "sessionChanged":
      if let i = a.id, i.isEmpty || i.count > 200 { throw BridgeError.invalid }
      return .session(Actor(id: a.id, name: trim(a.name, 80), guest: a.guest ?? false))
    case "share":
      let url = try link(a.url)
      guard site.owns(url) else { throw BridgeError.invalid }
      let text = trim(a.text, 1000)
      return .share(
        Sharing(
          url: url, title: trim(a.title, 120), text: text.isEmpty ? nil : text,
          table: try a.table.map { try id($0) }))
    case "unavailable":
      let why = try need(a.reason.flatMap(Trouble.init))
      return .unavailable(why, message: trim(a.message, 300))
    case "openApp": return .openApp(try page(a.path))
    case "openOutside":
      let url = try link(a.url)
      guard Site.isOutside(url) else { throw BridgeError.invalid }
      return .openOutside(url)
    case "badge":
      let n = try need(a.count)
      guard (0...9999).contains(n) else { throw BridgeError.invalid }
      return .badge(n)
    case "seen": return .seen(try id(a.table))
    case "haptic": return .haptic(try need(a.kind.flatMap(Feel.init)))
    case "orientation": return .orientation(turns: try need(a.turns))
    default: throw BridgeError.unsupported
    }
  }

  static func json(_ o: [String: Any]) -> String {
    let d = (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys, .withoutEscapingSlashes]))
    return String(decoding: d ?? Data("{}".utf8), as: UTF8.self)
  }

  static func reply(_ r: Result<[String: Any], BridgeError>) -> String {
    switch r {
    case .success(let result): return json(["ok": true, "result": result])
    case .failure(let e): return json(["ok": false, "error": e.rawValue])
    }
  }

  static func event(_ name: String, _ data: [String: Any] = [:]) -> String {
    json(["v": version, "event": name, "data": data])
  }
}
