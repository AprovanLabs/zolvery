import { describe, expect, it } from 'vitest';
import { parse, perft, write } from './board';

// Published node counts for the standard xiangqi perft positions. Depths stay
// small enough for these tests to run inside the sandbox.
const CASES: [string, number[]][] = [
  ['rheakaehr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RHEAKAEHR w', [44, 1920]],
  ['r1ea1a3/4kh3/2h1e4/pHp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2EAKAE2 w', [38, 1128]],
  ['1ceak4/9/h2a5/2p1p3p/5cp2/2h2H3/6PCP/3AE4/2C6/3A1K1H1 w', [7, 281]],
  ['5a3/3k5/3aR4/9/5r3/5h3/9/3A1A3/5K3/2EC2E2 w', [25, 424]],
  ['CRH1k1e2/3ca4/4ea3/9/2hr5/9/9/4E4/4A4/4KA3 w', [28, 516]],
  ['R1H1k1e2/9/3aea3/9/2hr5/2E6/9/4E4/4A4/4KA3 w', [21, 364]],
  ['C1hHk4/9/9/9/9/9/h1pp5/E3C4/9/3A1K3 w', [28, 222]],
  ['4ka3/4a4/9/9/4H4/p8/9/4C3c/7h1/2EK5 w', [23, 345]],
  ['2e1ka3/9/e3H4/4h4/9/9/9/4C4/2p6/2EK5 w', [21, 195]],
  ['1C2ka3/9/C1Hae1h2/p3p3p/6p2/9/P3P3P/3AE4/3p2c2/c1EAK4 w', [30, 830]],
  ['ChH1k1e2/c3a4/4ea3/9/2hr5/9/9/4C4/4A4/4KA3 w', [19, 583]],
];

describe('perft', () => {
  it.each(CASES)('counts every legal line from %s', (fen, counts) => {
    const { board, side } = parse(fen);
    counts.forEach((n, i) => {
      expect(perft(board, side, i + 1)).toBe(n);
    });
    expect(write(board, side)).toBe(fen);
  });
});
