import CoreGraphics
import Foundation

/// One area laid over a stage's picture. Level 3 of docs/widget-contract.md.
struct WidgetSpot: Codable, Equatable {
  enum Does: Equatable {
    case tap(WidgetTap)
    case open(URL)
    /// Only speaks its label.
    case nothing
  }

  /// x, y, width, and height in the stage's units.
  var r: [Double]
  var label: String
  var cell: Int?
  var open: String?
  var again: Bool?
  var action: String?
  var pick: Bool?
  var round: Bool?
  /// False keeps the Digital Crown from stopping here.
  var crown: Bool?
  /// The thing to do next, which a double tap on a watch plays.
  var main: Bool?

  private enum Keys: String, CodingKey {
    case r, label, cell, open, again, action, pick, round, crown, main
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    r = try c.decode([Double].self, forKey: .r)
    label = try c.decodeIfPresent(String.self, forKey: .label) ?? ""
    cell = try c.decodeIfPresent(Int.self, forKey: .cell)
    open = try c.decodeIfPresent(String.self, forKey: .open)
    again = try c.decodeIfPresent(Bool.self, forKey: .again)
    action = try c.decodeIfPresent(String.self, forKey: .action)
    pick = try c.decodeIfPresent(Bool.self, forKey: .pick)
    round = try? c.decodeIfPresent(Bool.self, forKey: .round)
    crown = try? c.decodeIfPresent(Bool.self, forKey: .crown)
    main = try? c.decodeIfPresent(Bool.self, forKey: .main)
    guard r.count == 4, r.allSatisfy(\.isFinite), r[2] > 0, r[3] > 0,
      cell.map(WidgetStage.valid) ?? true
    else { throw DecodingError.dataCorruptedError(forKey: .r, in: c, debugDescription: "invalid") }
  }

  var does: Does {
    if let cell { return .tap(.cell(cell)) }
    if let open { return Site.validPage(open) ? .open(Site.appLink(open)) : .nothing }
    if again == true { return .tap(.again) }
    if let action { return WidgetAction.valid(action) ? .tap(.action(action)) : .nothing }
    if pick == true { return .tap(.pick(.open)) }
    return .nothing
  }
}

/// Room in a stage's own bar that may be covered to point out an entry.
struct WidgetSpare: Codable, Equatable {
  var r: [Double]
  /// The game's own words stand here.
  var later: Bool?

  private enum Keys: String, CodingKey { case r, later }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    r = try c.decode([Double].self, forKey: .r)
    later = try? c.decodeIfPresent(Bool.self, forKey: .later)
    guard r.count == 4, r.allSatisfy(\.isFinite), r[2] > 0, r[3] > 0 else {
      throw DecodingError.dataCorruptedError(forKey: .r, in: c, debugDescription: "invalid")
    }
  }
}

/// Freely placed areas over a picture of any shape, in place of the grid.
struct WidgetStage: Codable, Equatable {
  static let side = 10000.0
  static let ratio = 4.0
  static let most = 100
  static let pixels = 960

  var w: Double
  var h: Double
  var spots: [WidgetSpot]
  var idle: Int?
  var bare: Bool?
  var hideBar: Bool?
  var `private`: Bool?
  var spare: WidgetSpare?

  private enum Keys: String, CodingKey { case w, h, spots, idle, bare, hideBar, `private`, spare }
  private struct Maybe: Decodable {
    let spot: WidgetSpot?
    init(from decoder: Decoder) throws { spot = try? WidgetSpot(from: decoder) }
  }

  static func valid(_ cell: Int) -> Bool { (0...9999).contains(cell) }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    w = try c.decode(Double.self, forKey: .w)
    h = try c.decode(Double.self, forKey: .h)
    guard w > 0, h > 0, w <= Self.side, h <= Self.side, max(w / h, h / w) <= Self.ratio else {
      throw DecodingError.dataCorruptedError(forKey: .w, in: c, debugDescription: "invalid")
    }
    spots = try c.decode([Maybe].self, forKey: .spots).prefix(Self.most).compactMap(\.spot)
    idle = (try? c.decodeIfPresent(Int.self, forKey: .idle)).flatMap { Self.valid($0) ? $0 : nil }
    bare = try? c.decodeIfPresent(Bool.self, forKey: .bare)
    hideBar = try? c.decodeIfPresent(Bool.self, forKey: .hideBar)
    `private` = try? c.decodeIfPresent(Bool.self, forKey: .private)
    spare = try? c.decodeIfPresent(WidgetSpare.self, forKey: .spare)
  }

  var aspect: CGFloat { w / h }

  /// Where a spot lies on a stage shown `width` wide, cut to its edges. Nil when outside.
  func frame(_ spot: WidgetSpot, width: CGFloat) -> CGRect? { frame(spot.r, width: width) }

  func frame(_ r: [Double], width: CGFloat) -> CGRect? {
    let cut = CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
      .intersection(CGRect(x: 0, y: 0, width: w, height: h))
    guard !cut.isNull, cut.width > 0, cut.height > 0 else { return nil }
    let k = width / w
    return CGRect(x: cut.minX * k, y: cut.minY * k, width: cut.width * k, height: cut.height * k)
  }
}

/// The margins around a widget's board.
enum WidgetRoom {
  static let margin: CGFloat = 10
  static let bottom: CGFloat = 4

  /// Whole points inside the margins of a widget of this size.
  static func inside(_ size: CGSize) -> [Int]? {
    let w = Int(size.width - 2 * margin)
    let h = Int(size.height - margin - bottom)
    return w > 0 && h > 0 ? [w, h] : nil
  }
}
