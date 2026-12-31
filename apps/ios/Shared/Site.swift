import Foundation

/// The Zolvery server this build talks to, and the addresses it accepts.
struct Site {
  let origin: URL

  static let current: Site = {
    var raw = Bundle.main.object(forInfoDictionaryKey: "ZolveryOrigin") as? String ?? ""
    #if DEBUG
      if let given = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"] { raw = given }
    #endif
    return Site(origin: URL(string: raw).flatMap { $0.host == nil ? nil : $0 } ?? URL(string: "https://zolvery.com")!)
  }()

  var secure: Bool { origin.scheme == "https" }
  var host: String { origin.host ?? "" }
  var port: Int { origin.port ?? (secure ? 443 : 80) }
  var cookieName: String { secure ? "__Host-zolvery_session" : "zolvery_session" }

  /// The origin as `location.origin` spells it.
  var name: String {
    let scheme = origin.scheme ?? "https"
    return origin.port.map { "\(scheme)://\(host):\($0)" } ?? "\(scheme)://\(host)"
  }

  func owns(scheme: String?, host: String?, port: Int?) -> Bool {
    let scheme = scheme?.lowercased()
    let port = (port ?? 0) == 0 ? (scheme == "https" ? 443 : 80) : port!
    return scheme == origin.scheme && host?.lowercased() == self.host.lowercased() && port == self.port
  }

  func owns(_ url: URL) -> Bool { owns(scheme: url.scheme, host: url.host, port: url.port) }

  /// An address on this site for a path such as `/table/abc?turn=3`.
  func url(_ path: String) -> URL {
    guard path.hasPrefix("/"), !path.hasPrefix("//"), let u = URL(string: name + path), owns(u) else {
      return origin
    }
    return u
  }

  static func validID(_ id: String) -> Bool {
    !id.isEmpty && id.count <= 64
      && id.unicodeScalars.allSatisfy {
        $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_")
      }
  }

  /// The table a link on this site leads to.
  func table(in url: URL) -> String? {
    guard owns(url) else { return nil }
    return Site.table(inPath: url.path)
  }

  static func table(inPath path: String) -> String? {
    let parts = path.split(separator: "?", maxSplits: 1).first?.split(separator: "/") ?? []
    guard parts.count == 2, parts[0] == "table", validID(String(parts[1])) else { return nil }
    return String(parts[1])
  }

  /// The same per-turn link the site uses: `/table/:id?turn=<match prefix>.<seq>`.
  static func path(table: String, match: MatchState? = nil) -> String {
    guard let m = match else { return "/table/\(table)" }
    return "/table/\(table)?turn=\(m.id.prefix(8)).\(m.seq)"
  }

  /// Where the sign-in flow may go besides this site.
  static func isIssuer(_ url: URL) -> Bool {
    url.scheme == "https" && (url.host?.lowercased().hasSuffix(".amazoncognito.com") ?? false)
  }

  static func query(_ path: String, _ name: String, _ value: String) -> String {
    let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.~/")
    return "\(path)?\(name)=\(value.addingPercentEncoding(withAllowedCharacters: plain) ?? "")"
  }

  static func signIn(next: String) -> String {
    next == "/" ? "/signin" : query("/signin", "next", next)
  }

  /// `zolvery://open?path=/signin` opens a page of the site in the app.
  static func appLink(_ path: String) -> URL {
    var c = URLComponents()
    c.scheme = "zolvery"
    c.host = "open"
    c.queryItems = [URLQueryItem(name: "path", value: path)]
    return c.url!
  }

  static func path(fromAppLink url: URL) -> String? {
    guard url.scheme == "zolvery", url.host == "open",
      let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
        .first(where: { $0.name == "path" })?.value,
      path.hasPrefix("/"), !path.hasPrefix("//"), !path.hasPrefix("/api/")
    else { return nil }
    return path
  }
}
