// Finds Pyramid Solitaire deals that can be cleared. A solver that sees every
// card proves it and records the way, and a player who sees only what people
// see grades it. Each line holds a seed and that winning line.
import type { Random, Strength } from 'zolvery';
import {
  advise,
  canDraw,
  DRAW,
  draw,
  lay,
  left,
  lettersFor,
  play,
  removals,
  SIZE,
  type Step,
  seeded,
  start,
  step,
} from '../../games/pyramid-solitaire/rules';
import { solve } from '../../games/pyramid-solitaire/search';
import { fill } from './bank';

/** Plays the solution through the game's own rules and writes it down. */
function replay(d: number[], path: Step[]): string | null {
  const s = start(d, null);
  let plan = '';
  let draws = 0;
  for (const m of path) {
    if (m[0] === DRAW) {
      draw(s);
      draws++;
      continue;
    }
    const l = lettersFor(s, draws, m);
    if (!l) return null;
    plan += l;
    draws = 0;
    play(s, m);
  }
  if (left(s)) throw new Error('The solution fails');
  return plan;
}

/** Cards left by a player who sometimes picks carelessly or holds back. */
function casual(d: number[], random: Random | null): number {
  const t = lay(d);
  while (left(t)) {
    let m = advise(t);
    if (m && random && m.length === 2) {
      const r = random.next();
      if (r < 0.25) m = random.pick(removals(t));
      else if (r < 0.4 && t.passes > 0 && canDraw(t)) m = null;
    }
    if (m) step(t, m);
    else if (canDraw(t)) step(t, [DRAW]);
    else break;
  }
  return left(t);
}

const RUNS = 12;
const BANDS: Record<Strength, [number, number]> = {
  easy: [9, 12],
  medium: [5, 8],
  hard: [2, 4],
};

function make(level: Strength, random: Random): string | null {
  const seed = random.int(1000, 9_999_999).toString(36);
  const d = seeded(seed);
  // Every deal opens with something to remove.
  if (!removals(lay(d)).some((m) => m[0] < SIZE)) return null;
  const careful = casual(d, null);
  if (level === 'easy' && careful > 0) return null;
  if (level === 'medium' && careful > 4) return null;
  if (level === 'hard' && (careful === 0 || careful > 8)) return null;
  const [lo, hi] = BANDS[level];
  let wins = 0;
  for (let i = 0; i < RUNS; i++) {
    if (!casual(d, random)) wins++;
    if (wins > hi || wins + RUNS - i - 1 < lo) return null;
  }
  const path = solve(lay(d), 50_000);
  if (!path) return null;
  const plan = replay(d, path);
  return plan && `${seed} ${plan}`;
}

await fill('pyramid-solitaire', { make, same: (p) => p.split(' ')[0] });
