// Finds winnable FreeCell deals. A solver proves each deal can be won, and a
// player who looks only a little ahead grades it.
import type { Random, Strength } from 'zolvery';
import { apply, built, lay, seeded, start } from '../../games/freecell/rules';
import {
  after,
  explore,
  keyOf,
  moves,
  type Pos,
  pathTo,
  rate,
  rootOf,
} from '../../games/freecell/search';
import { fill } from './bank';

/** Plays the solution through the game's own rules. */
function replay(d: number[], end: Pos) {
  const s = start(d, null);
  for (const m of pathTo(end)) apply(s, m);
  if (built(s) !== 52) throw new Error('The solution fails');
}

/** A casual player who follows a few lines at once, with some noise. */
function casual(d: number[], random: Random): boolean {
  let beam = [rootOf(lay(d))];
  const seen = new Set<string>();
  for (let i = 0; i < 120 && beam.length; i++) {
    const next: Pos[] = [];
    for (const p of beam)
      for (const m of moves(p)) {
        const q = after(p, m);
        if (built(q) === 52) return true;
        const k = keyOf(q);
        if (seen.has(k)) continue;
        seen.add(k);
        q.score = rate(q) + random.next() * 10;
        next.push(q);
      }
    next.sort((a, b) => b.score - a.score);
    beam = next.slice(0, 6);
  }
  return false;
}

const RUNS = 8;
const BANDS: Record<Strength, [number, number]> = {
  easy: [6, 8],
  medium: [3, 4],
  hard: [1, 2],
};

function make(level: Strength, random: Random): string | null {
  const seed = random.int(1000, 9_999_999).toString(36);
  const d = seeded(seed);
  const [lo, hi] = BANDS[level];
  let wins = 0;
  for (let i = 0; i < RUNS; i++) {
    if (casual(d, random)) wins++;
    if (wins > hi || wins + RUNS - i - 1 < lo) return null;
  }
  const found = explore(lay(d), 5000);
  if (!found.won) return null;
  replay(d, found.end);
  return seed;
}

await fill('freecell', { make, same: (p) => p });
