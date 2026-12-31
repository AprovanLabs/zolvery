// Finds Three Peaks deals that can be cleared. A solver that sees every card
// proves it, and a player who sees only the open cards grades it.
import type { Random, Strength } from 'zolvery';
import {
  advise,
  COVERS,
  draw,
  GONE,
  left,
  near,
  play,
  playable,
  rank,
  SIZE,
  see,
  seeded,
  start,
} from '../../games/three-peaks/rules';
import { fill } from './bank';

const MASK = COVERS.map((c) => c.reduce((m, j) => m | (1 << j), 0));
const ALL = (1 << SIZE) - 1;

/** A winning line of steps, or null. */
function solve(d: number[], limit: number): number[] | null {
  const stock = [d[SIZE], ...d.slice(SIZE + 1).reverse()];
  const seen = new Set<number>();
  const path: number[] = [];
  let nodes = 0;
  const walk = (mask: number, used: number, on: number): boolean => {
    if (!mask) return true;
    const key = (mask * 32 + used) * 16 + on;
    if (seen.has(key) || ++nodes > limit) return false;
    seen.add(key);
    for (let i = 0; i < SIZE; i++) {
      if (!(mask & (1 << i)) || mask & MASK[i] || !near(d[i], on)) continue;
      path.push(i);
      if (walk(mask & ~(1 << i), used, rank(d[i]))) return true;
      path.pop();
    }
    if (used + 1 < stock.length) {
      path.push(-1);
      if (walk(mask, used + 1, rank(stock[used + 1]))) return true;
      path.pop();
    }
    return false;
  };
  return walk(ALL, 0, rank(stock[0])) ? path : null;
}

function replay(d: number[], path: number[]) {
  const s = start(d, null, true);
  for (const i of path) {
    if (i < 0) draw(s);
    else play(s, i);
  }
  if (s.cards.some((c) => c !== GONE)) throw new Error('The solution fails');
}

/** Cards left by a player who sometimes picks carelessly. */
function casual(d: number[], random: Random | null): number {
  const s = start(d, null, false);
  while (left(s)) {
    const v = see(s);
    const all = playable(v);
    if (all.length) play(s, random && random.next() < 0.4 ? random.pick(all) : advise(v)!);
    else if (s.stock.length) draw(s);
    else break;
  }
  return left(s);
}

function make(level: Strength, random: Random): string | null {
  const seed = random.int(1000, 9_999_999).toString(36);
  const d = seeded(seed);
  // Every deal opens with a card to play.
  if (!d.slice(18, SIZE).some((c) => near(c, d[SIZE]))) return null;
  const careful = casual(d, null);
  if (level === 'easy' && careful > 0) return null;
  if (level === 'medium' && careful > 3) return null;
  if (level === 'hard' && (careful === 0 || careful > 6)) return null;
  let wins = 0;
  let rest = 0;
  for (let i = 0; i < 12; i++) {
    const n = casual(d, random);
    if (!n) wins++;
    rest += n;
  }
  const ok =
    level === 'easy'
      ? wins >= 9
      : level === 'medium'
        ? wins >= 4 && wins <= 7
        : wins >= 1 && wins <= 3 && rest <= 60;
  if (!ok) return null;
  const path = solve(d, 200_000);
  if (!path) return null;
  replay(d, path);
  return seed;
}

await fill('three-peaks', { make, same: (p) => p });
