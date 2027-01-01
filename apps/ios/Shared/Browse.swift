import Foundation

/// In the catalog: where to search and filter, and the answer before anything is asked.
struct Finder: Codable, Equatable {
  var path: String
  var start: Browse
  /// Prefixes of pages of the site that are lists too, such as `/browse/`.
  var links: [String]?

  private enum CodingKeys: String, CodingKey { case path, start, links }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    path = try c.decode(String.self, forKey: .path)
    start = try c.decode(Browse.self, forKey: .start)
    links = c.list(.links)
  }

  /// The filters for a page of the site that lists games, or nil for any other page.
  func filters(inPath page: String) -> String? {
    let page = String(page.prefix { $0 != "#" })
    if let f = Browse.filters(inPath: page) { return f }
    let known = (links ?? []).contains { under in
      under.count > 2 && under.hasPrefix("/") && under.hasSuffix("/") && page.hasPrefix(under)
        && !Site.parts(String(page.dropFirst(under.count - 1))).isEmpty
    }
    guard known else { return nil }
    let f = String(Site.query("", "page", page).dropFirst())
    return Browse.validFilters(f) ? f : nil
  }

  /// Only an address under `/api/` on this site, without a query of its own.
  var isValid: Bool {
    path.hasPrefix("/api/") && path.count <= 200
      && path.dropFirst().split(separator: "/", omittingEmptySubsequences: false)
        .allSatisfy { Site.validID(String($0)) }
  }

  /// The address that answers this search. `filters` goes back as the server sent it.
  func address(_ text: String, _ filters: String) -> String {
    var out = text.isEmpty ? path : Site.query(path, "q", String(text.prefix(80)))
    if !filters.isEmpty { out += (text.isEmpty ? "?" : "&") + filters }
    return out
  }
}

/// Something to tap. The app draws it and asks for `to`, without reading what that means.
struct Choice: Codable, Equatable, Identifiable {
  var id: String
  var label: String
  var on: Bool?
  var count: Int?
  var to: String
  var fresh: Bool?

  var isOn: Bool { on == true }
}

struct FilterGroup: Codable, Equatable, Identifiable {
  var id: String
  var title: String
  var kind: String
  var choices: [Choice]
  var shown: Int?
  var more: String?

  /// The choices in view while the group is folded.
  var folded: [Choice] {
    guard let shown, shown >= 0 else { return choices }
    return choices.enumerated().filter { $0.offset < shown || $0.element.isOn }.map(\.element)
  }
}

/// `GET /api/app/browse`: the games a search finds and the filters around them.
struct Browse: Codable, Equatable {
  struct Ways: Codable, Equatable {
    var title: String
    var choices: [Choice]
  }

  struct Empty: Codable, Equatable {
    var title: String
    var text: String
    var action: Choice?
    var ways: Ways?
  }

  struct Filter: Codable, Equatable {
    var title: String
    var count: Int
    var groups: [FilterGroup]
    var clear: Choice?
    var done: String

    private enum CodingKeys: String, CodingKey { case title, count, groups, clear, done }
    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      title = try c.decode(String.self, forKey: .title)
      count = (try? c.decode(Int.self, forKey: .count)) ?? 0
      groups = c.list(.groups)
      clear = try? c.decode(Choice.self, forKey: .clear)
      done = (try? c.decode(String.self, forKey: .done)) ?? "Done"
    }
  }

  var filters = ""
  var tabs: [Choice] = []
  var narrow: [Choice] = []
  var chosen: [Choice] = []
  var ideas: [Choice] = []
  var title = ""
  var about: String?
  var games: [String] = []
  var empty: Empty?
  var filter: Filter?

  init() {}

  private enum CodingKeys: String, CodingKey {
    case filters, tabs, narrow, chosen, ideas, title, about, games, empty, filter
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    filters = try c.decode(String.self, forKey: .filters)
    games = try c.decode([String].self, forKey: .games)
    tabs = c.list(.tabs)
    narrow = c.list(.narrow)
    chosen = c.list(.chosen)
    ideas = c.list(.ideas)
    title = (try? c.decode(String.self, forKey: .title)) ?? ""
    about = try? c.decode(String.self, forKey: .about)
    empty = try? c.decode(Empty.self, forKey: .empty)
    filter = try? c.decode(Filter.self, forKey: .filter)
  }

  /// The same answer with `choice` already marked, while the server works on the next.
  func marking(_ choice: Choice) -> Browse {
    var next = self
    func row(_ list: [Choice]) -> [Choice] {
      guard list.contains(choice) else { return list }
      return list.map { c in
        var c = c
        c.on = c.id == choice.id
        return c
      }
    }
    func flip(_ list: [Choice], one: Bool) -> [Choice] {
      guard list.contains(choice) else { return list }
      return list.map { c in
        var c = c
        if c.id == choice.id { c.on = !choice.isOn } else if one { c.on = false }
        return c
      }
    }
    next.tabs = row(tabs)
    next.narrow = row(narrow)
    next.chosen = chosen.filter { $0 != choice }
    if var f = filter {
      for i in f.groups.indices {
        let g = f.groups[i]
        f.groups[i].choices = g.kind == "order" ? row(g.choices) : flip(g.choices, one: g.kind == "one")
      }
      next.filter = f
    }
    return next
  }
}

extension Browse {
  /// Filters as they may go into an address: printable ASCII without spaces or fragments.
  static func validFilters(_ s: String) -> Bool {
    s.utf8.count <= 2000 && s.utf8.allSatisfy { $0 > 0x20 && $0 < 0x7f && $0 != 0x23 }
  }

  /// The filters a page of the site asked for, such as `like=chess` in `/?like=chess`.
  static func filters(inPath path: String) -> String? {
    guard path.hasPrefix("/?") else { return nil }
    let q = path.dropFirst(2).split(separator: "&").filter { !$0.hasPrefix("q=") }
      .joined(separator: "&")
    return !q.isEmpty && validFilters(q) ? q : nil
  }

  /// What the device can answer by itself, for a catalog from a server without search.
  static func local(_ c: Catalog, text: String, category: String) -> Browse {
    var b = Browse()
    b.filters = category
    b.tabs =
      [Choice(id: "all", label: "All", on: category.isEmpty, to: "")]
      + c.categories.map { Choice(id: $0.id, label: $0.name, on: $0.id == category, to: $0.id) }
    b.games = c.games
      .filter { (category.isEmpty || $0.category == category) && (text.isEmpty || $0.matches(text)) }
      .map(\.slug)
    b.title = b.games.count == 1 ? "1 game" : "\(b.games.count) games"
    if b.games.isEmpty {
      b.empty = Empty(
        title: "No games found", text: "Nothing matches “\(text)”.",
        action: Choice(id: "clear", label: "Clear search", to: "", fresh: true))
    }
    return b
  }
}
