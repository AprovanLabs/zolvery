// Finds winnable Klondike deals. A solver that sees every card proves each
// deal can be won, and a player who sees only what people see grades it.
import type { Random, Strength } from 'zolvery';
import {
  advise,
  apply,
  built,
  complete,
  DRAW,
  draw,
  fits,
  HOME,
  ready,
  type State,
  type Step,
  seeded,
  start,
  top,
  WASTE,
} from '../../games/klondike-solitaire/rules';
import { solve } from '../../games/klondike-solitaire/search';
import { fill } from './bank';

/** Plays the solution through the game's own rules. */
function replay(d: number[], path: Step[]) {
  const s = start(d, null);
  for (const [from, to, n] of path) {
    if (from === WASTE) {
      for (let i = 0; top(s.waste) !== n; i++) {
        if (i > 60) throw new Error('Lost a card');
        draw(s);
      }
      apply(s, [WASTE, to, 1]);
    } else apply(s, [from, to, n]);
  }
  if (built(s) !== 52) throw new Error('The solution fails');
}

/** A casual player: mostly sensible, sometimes careless. */
function casual(d: number[], random: Random): boolean {
  const s: State = start(d, null);
  for (let i = 0; i < 600; i++) {
    if (built(s) === 52) return true;
    if (s.down.every((n) => !n) && ready(s)) {
      complete(s);
      return true;
    }
    const m = advise(s) ?? DRAW;
    const talon = s.stock.length + s.waste.length;
    if (m === DRAW) {
      if (s.idle > talon + 1 || !talon) return false;
      draw(s);
    } else if (talon && s.idle < talon && random.next() < 0.12) draw(s);
    else if (m[1] < HOME && m[0] < WASTE && random.next() < 0.3) {
      const c = s.cols[m[0]][s.cols[m[0]].length - m[2]];
      const all = [0, 1, 2, 3, 4, 5, 6].filter(
        (t) => t !== m[0] && s.cols[t].length && fits(c, top(s.cols[t])),
      );
      apply(s, [m[0], all.length ? random.pick(all) : m[1], m[2]]);
    } else apply(s, m);
  }
  return false;
}

const RUNS = 16;
const BANDS: Record<Strength, [number, number]> = {
  easy: [12, 16],
  medium: [6, 10],
  hard: [2, 4],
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
  const path = solve(start(d, null), 4000);
  if (!path) return null;
  replay(d, path);
  return seed;
}

await fill('klondike-solitaire', { make, same: (p) => p });
