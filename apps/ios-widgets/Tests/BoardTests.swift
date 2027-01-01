import XCTest

@testable import WidgetDemo

final class BoardTests: XCTestCase {
  private let fixture = Data(
    ##"""
    {"v":1,"game":{"slug":"chess","name":"Chess","icon":"/preview/icon/d68d1064964f39d0d00475c2791e7eed-ff70c80496c8c3ab.png","path":"/play/chess"},"image":"iVBORw0KGgo=","rows":8,"cols":8,"taps":[48,49,50,51,52,53,54,55,57,62],"holding":false,"labels":["a8, black rook","b8, black knight","c8, black bishop","d8, black queen","e8, black king","f8, black bishop","g8, black knight","h8, black rook","a7, black pawn","b7, black pawn","c7, black pawn","d7, black pawn","e7, black pawn","f7, black pawn","g7, black pawn","h7, black pawn","a6","b6","c6","d6","e6","f6","g6","h6","a5","b5","c5","d5","e5","f5","g5","h5","a4","b4","c4","d4","e4","f4","g4","h4","a3","b3","c3","d3","e3","f3","g3","h3","a2, white pawn","b2, white pawn","c2, white pawn","d2, white pawn","e2, white pawn","f2, white pawn","g2, white pawn","h2, white pawn","a1, white rook","b1, white knight","c1, white bishop","d1, white queen","e1, white king","f1, white bishop","g1, white knight","h1, white rook"],"status":"Your turn","over":false,"won":false,"token":"hiZvGTiGL07ZjGFoAwBuCHpMplKZX3QQa40hLexzvhKtOMLjj_R9hd4DGRVdoMAszNYqC-4cg3zOUa8wLjeOs-ntgrKgA9mKwjyB9qLJGsTWjhiKS4s6NR-sGVnjxOYrnnPAsx7HfkNSpgpY6A-rXUn2lsJRkzypSMU9HNh2cMFSKFlCsDqz5CERtDp6fSY_Dzt0pXMLb-OvMOykcC-LrpOWIBKCGuTX9d_OGkE9jsANY_wiLZvlB0eimA6AJ1PRBccUx4dbw9wc3jbbEzD7NWSFRj8TCPyyaoAxd0J-GMGZB_8xC_sxUpwPYTgK-Jr4ezcf_5c1CKHk-u97VV1JJo21O-t1Kp9axhPu0T49bugRz4tSu3jw7OC2F1QiB8NEOvaSqfzAO-yLibxKKx7poiqW5BoVDKcbZ3d0ZcPIVJ8WHklw22J66r6epQseg4KXHNcTxoOYE2wZzSNvz3j3DMg8hZ1y6d_vrIe8puiUgWs4edGp2g","before":{"image":"iVBORw0KGgo=","rows":8,"cols":8,"taps":[48,49,50,51,52,53,54,55,57,62],"holding":false,"labels":["a8, black rook","b8, black knight","c8, black bishop","d8, black queen","e8, black king","f8, black bishop","g8, black knight","h8, black rook","a7, black pawn","b7, black pawn","c7, black pawn","d7, black pawn","e7, black pawn","f7, black pawn","g7, black pawn","h7, black pawn","a6","b6","c6","d6","e6","f6","g6","h6","a5","b5","c5","d5","e5","f5","g5","h5","a4","b4","c4","d4","e4","f4","g4","h4","a3","b3","c3","d3","e3","f3","g3","h3","a2, white pawn","b2, white pawn","c2, white pawn","d2, white pawn","e2, white pawn","f2, white pawn","g2, white pawn","h2, white pawn","a1, white rook","b1, white knight","c1, white bishop","d1, white queen","e1, white king","f1, white bishop","g1, white knight","h1, white rook"],"status":"Your turn","over":false,"won":false},"wait":900}
    """##.utf8)

  func testReadsTheServersAnswer() throws {
    let s = try JSONDecoder().decode(GameState.self, from: fixture)
    XCTAssertEqual(s.game.slug, "chess")
    XCTAssertEqual(s.picture.rows, 8)
    XCTAssertEqual(s.picture.image.prefix(4), Data([0x89, 0x50, 0x4e, 0x47]))
    XCTAssertTrue(s.picture.takes(52))
    XCTAssertFalse(s.picture.takes(0))
    XCTAssertEqual(s.picture.label(52), "e2, white pawn")
    XCTAssertEqual(s.before, s.picture)
    XCTAssertEqual(s.wait, 900)
  }

  func testKeepsGames() throws {
    let shelf = Shelf(
      dir: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: shelf.dir) }
    XCTAssertNil(shelf.read("chess"))
    let s = try JSONDecoder().decode(GameState.self, from: fixture)
    shelf.write("chess", Shelf.Kept(state: s, turn: 3))
    shelf.first = "chess"
    XCTAssertEqual(shelf.read("chess")?.state, s)
    XCTAssertEqual(shelf.read("chess")?.turn, 3)
    XCTAssertEqual(shelf.first, "chess")
  }

  /// Runs against the server `scripts/run.sh` starts.
  func testPlaysARealGame() async throws {
    guard let given = ProcessInfo.processInfo.environment["ZOLVERY_ORIGIN"],
      let origin = URL(string: given)
    else { throw XCTSkip("No server") }
    let shelf = Shelf(
      dir: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: shelf.dir) }
    let table = Table(api: BoardAPI(origin: origin), shelf: shelf)
    let start = try await table.show(nil)
    let slug = start.state.game.slug
    await table.act(slug, turn: start.turn, cell: try XCTUnwrap(start.state.picture.taps.first))
    let next = try await table.show(slug)
    XCTAssertEqual(next.turn, 1)
    // A tap meant for the earlier board does nothing.
    await table.act(slug, turn: start.turn, cell: nil)
    let same = try await table.show(slug)
    XCTAssertEqual(same.turn, 1)
    // A game the server no longer offers gives way to the first one.
    let gone = try await table.show("no-such-game")
    XCTAssertEqual(gone.state.game.slug, slug)
  }
}
