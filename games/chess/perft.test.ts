import { describe, expect, it } from 'vitest';
import { Position, perft, START } from './chess';

// Published node counts for the standard perft positions. Depths stay small
// enough for these tests to run inside the sandbox.
const CASES: [string, string, number[]][] = [
  ['the opening', START, [20, 400, 8902]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039]],
  ['pins and en passant', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812]],
  [
    'promotions',
    'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
    [6, 264, 9467],
  ],
  [
    'mirrored promotions',
    'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1',
    [6, 264, 9467],
  ],
  ['a sharp opening', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486]],
  [
    'a middlegame',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    [46, 2079],
  ],
];

const totals = (p: Position) => [p.hash, p.hash2, p.mid, p.end, p.phase, p.count.join()];

describe('perft', () => {
  for (const [name, fen, counts] of CASES) {
    it(`counts every legal line from ${name}`, () => {
      const pos = new Position(fen);
      const before = totals(pos);
      counts.forEach((n, i) => {
        expect(perft(pos, i + 1)).toBe(n);
      });
      expect(pos.fen()).toBe(fen);
      expect(totals(pos)).toEqual(before);
    });
  }

  it('keeps its running totals right', () => {
    for (const [, fen] of CASES) {
      const pos = new Position(fen);
      for (const m of pos.legal()) {
        pos.make(m);
        expect(totals(pos)).toEqual(totals(new Position(pos.fen())));
        pos.unmake();
      }
    }
  });
});
