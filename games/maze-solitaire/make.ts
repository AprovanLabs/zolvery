// Deals for Maze Solitaire. A solver proves each one can be won, and a
// careless player who looks only a little ahead grades it.
import { type Random, type Strength, SUITS } from 'zolvery';
import { type Deal, links, moves, search, spell, spellWay } from './maze';

interface Level {
  ranks: number;
  gaps: number;
  cols: number;
  /** How many lines the careless player follows. */
  width: number;
  /** How many of the careless player's tries may win. */
  wins: [number, number];
  /** Longest solution kept. */
  most: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { ranks: 4, gaps: 4, cols: 5, width: 1, wins: [5, 8], most: 18 },
  medium: { ranks: 5, gaps: 4, cols: 6, width: 2, wins: [3, 6], most: 30 },
  hard: { ranks: 6, gaps: 6, cols: 6, width: 4, wins: [1, 4], most: 42 },
};
const TRIES = 8;

/** One try at a deal with its solution, or null when this shuffle doesn't suit the level. */
function attempt(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const count = o.ranks * 4;
  const cells = random.shuffle([
    ...Array.from({ length: count }, (_, i) => i),
    ...Array<number>(o.gaps).fill(-1),
  ]);
  const d: Deal = { cols: o.cols, ranks: o.ranks, suits: [...SUITS], cells };
  if (links(d, cells) > 3 || moves(d, cells).length < 4) return null;
  const [lo, hi] = o.wins;
  let wins = 0;
  for (let k = 0; k < TRIES; k++) {
    if (search(d, cells, { width: o.width, nodes: 300 * o.width, noise: 8, random })) wins++;
    if (wins > hi || wins + TRIES - k - 1 < lo) return null;
  }
  const way = search(d, cells, { width: 60, nodes: 12000 });
  return way && way.length <= o.most ? `${spell(d)}=${spellWay(way)}` : null;
}

/** A winnable deal for this level. The same `random` gives the same deal. */
export function generateDeal(level: Strength, random: Random): string | null {
  for (let k = 0; k < 40; k++) {
    const deal = attempt(level, random);
    if (deal) return deal;
  }
  return null;
}
