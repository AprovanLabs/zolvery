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

  /// The path and query of an address on this site.
  func path(of url: URL) -> String? {
    guard owns(url), let c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    let p = c.percentEncodedPath.isEmpty ? "/" : c.percentEncodedPath
    return p + (c.percentEncodedQuery.map { "?\($0)" } ?? "")
  }

  static func validID(_ id: String) -> Bool {
    !id.isEmpty && id.count <= 80
      && id.unicodeScalars.allSatisfy {
        $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_")
      }
  }

  /// Whether `path` names a page on this site.
  static func validPage(_ path: String) -> Bool {
    path.hasPrefix("/") && !path.hasPrefix("//") && path.count <= 2000 && !path.contains("\\")
      && !path.hasPrefix("/api/") && path != "/api"
      && !path.unicodeScalars.contains { CharacterSet.controlCharacters.contains($0) }
  }

  /// Whether `path` names a picture the server draws.
  static func validPicture(_ path: String) -> Bool {
    path.hasPrefix("/preview/") && path.count <= 500 && !path.contains("..")
  }

  static func parts(_ path: String) -> [String] {
    (path.split(separator: "?", maxSplits: 1).first ?? "").split(separator: "/").map(String.init)
  }

  /// The table a link on this site leads to.
  func table(in url: URL) -> String? {
    guard owns(url) else { return nil }
    return Site.table(inPath: url.path)
  }

  /// Reads `/table/:id` and the short forms `/t/:id` and `/t/:id/:turn`.
  static func table(inPath path: String) -> String? {
    let p = parts(path)
    let long = p.count == 2 && p[0] == "table"
    let short = (p.count == 2 || p.count == 3) && p[0] == "t"
    return (long || short) && validID(p[1]) ? p[1] : nil
  }

  /// Whether `path` is a page of the catalog, which stays at the root of the Games tab.
  static func isCatalog(_ path: String) -> Bool {
    guard validPage(path) else { return false }
    let p = parts(String(path.prefix { $0 != "#" }))
    return p.isEmpty || (p[0] == "browse" && p.count <= 2)
  }

  /// The same per-turn link the site uses: `/table/:id?turn=<match prefix>.<seq>`.
  static func path(table: String, match: ChatTable.Match? = nil) -> String {
    guard let m = match else { return "/table/\(table)" }
    return "/table/\(table)?turn=\(m.id.prefix(8)).\(m.seq)"
  }

  /// Where the sign-in flow may go besides this site.
  static func isIssuer(_ url: URL) -> Bool {
    guard url.scheme == "https", let host = url.host?.lowercased() else { return false }
    return host == "auth.zolvery.com" || host.hasSuffix(".amazoncognito.com")
  }

  /// Apple's and Google's sign-in pages. They belong in the sign-in sheet, since Safari
  /// lacks the flow's cookie and can't finish it.
  static func isProvider(_ url: URL) -> Bool {
    let host = url.host?.lowercased() ?? ""
    return host == "appleid.apple.com" || host.hasSuffix(".appleid.apple.com")
      || host == "accounts.google.com"
  }

  /// Where a deletion stopped before the sign-in service forgot the player.
  static func isUnfinished(_ path: String) -> Bool {
    parts(path) == ["signin"]
      && (URLComponents(string: path)?.queryItems ?? []).contains(
        URLQueryItem(name: "done", value: "partial"))
  }

  /// Pages that belong to signing in.
  static func isSignIn(_ path: String) -> Bool {
    let p = parts(path)
    return p.first == "signin" || p.first == "welcome" || p.starts(with: ["api", "auth"])
  }

  static func query(_ path: String, _ name: String, _ value: String) -> String {
    let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.~/")
    let join = path.contains("?") ? "&" : "?"
    return "\(path)\(join)\(name)=\(value.addingPercentEncoding(withAllowedCharacters: plain) ?? "")"
  }

  static func signIn(next: String) -> String {
    next == "/" ? "/signin" : query("/signin", "next", next)
  }

  /// `zolvery://open?path=/signin` opens a page of the site in the app.
  static func appLink(_ path: String) -> URL { link("open", "path", path) }
  /// `zolvery://outside?url=…` has the app open a page in Safari, which an extension can't.
  static func outsideLink(_ url: URL) -> URL { link("outside", "url", url.absoluteString) }

  private static func link(_ host: String, _ name: String, _ value: String) -> URL {
    var c = URLComponents()
    c.scheme = "zolvery"
    c.host = host
    c.queryItems = [URLQueryItem(name: name, value: value)]
    return c.url!
  }

  private static func item(_ url: URL, _ host: String, _ name: String) -> String? {
    guard url.scheme == "zolvery", url.host == host else { return nil }
    return URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
      .first { $0.name == name }?.value
  }

  static func path(fromAppLink url: URL) -> String? {
    item(url, "open", "path").flatMap { validPage($0) ? $0 : nil }
  }

  static func outside(fromAppLink url: URL) -> URL? {
    item(url, "outside", "url").flatMap { URL(string: $0) }.flatMap { isOutside($0) ? $0 : nil }
  }

  static func isOutside(_ url: URL) -> Bool {
    url.scheme?.lowercased() == "https" && !(url.host ?? "").isEmpty && !isProvider(url)
  }
}

enum Build {
  static var version: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
  }
  static var number: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
  }
  static var label: String { "\(version) (\(number))" }
  /// Only `scripts/release.sh --internal` writes this key, into the app's own Info.plist.
  static let channel = Bundle.main.object(forInfoDictionaryKey: "ZolveryChannel") as? String

  /// What an internal test build adds to its user agents, so release flags can reach it alone.
  static func mark(_ surface: Surface, channel: String? = Build.channel) -> String {
    surface == .app && channel == "internal" ? " ZolveryChannel/internal" : ""
  }
}
