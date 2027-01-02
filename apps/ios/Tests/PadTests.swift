import UIKit
import WebKit
import XCTest

@testable import Zolvery

final class PadTests: XCTestCase {
  func testNarrowWindowsKeepThePhoneLayout() {
    for width: CGFloat in [0, 320, 507, 600] {
      let room = Room(width: width)
      XCTAssertFalse(room.wide)
      XCTAssertEqual(room.edge, 16)
      XCTAssertEqual(room.tiles, 4)
      XCTAssertEqual(room.icon, 72)
      XCTAssertEqual(room.rows, 1)
      XCTAssertEqual(room.sides(Room.column), 0)
      XCTAssertEqual(room.feature(360, gap: 16), 320)
    }
  }

  func testWideWindowsAddColumns() {
    // An iPad mini upright and a 13-inch iPad on its side.
    let mini = Room(width: 744)
    let large = Room(width: 1376)
    XCTAssertEqual(mini.tiles, 5)
    XCTAssertEqual(mini.rows, 2)
    XCTAssertEqual(mini.features, 2)
    XCTAssertEqual(large.tiles, 8)
    XCTAssertEqual(large.rows, 3)
    XCTAssertEqual(large.features, 3)
    XCTAssertEqual(large.inner, 1184)
    XCTAssertEqual(large.sides(Room.column), 368)
    for width in stride(from: CGFloat(601), through: 1400, by: 37) {
      let room = Room(width: width)
      let tile = (room.inner + 8 - 16 * CGFloat(room.tiles - 1)) / CGFloat(room.tiles)
      XCTAssertGreaterThan(tile, room.icon)
      let card = room.feature(room.inner, gap: 16)
      XCTAssertGreaterThan(card, 240)
    }
  }

  func testIPadsTurnFreely() {
    XCTAssertEqual(Delegate.orientations(pad: true, turns: false), .all)
    XCTAssertEqual(Delegate.orientations(pad: true, turns: true), .all)
    XCTAssertEqual(Delegate.orientations(pad: false, turns: false), .portrait)
    XCTAssertEqual(Delegate.orientations(pad: false, turns: true), .allButUpsideDown)
  }

  @MainActor
  func testPagesFollowTheWindow() {
    let host = WebHost(surface: .app)
    XCTAssertEqual(
      host.view.configuration.defaultWebpagePreferences.preferredContentMode,
      Room.pad ? .mobile : .recommended)
  }
}
