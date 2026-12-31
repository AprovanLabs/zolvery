// Generates shelves for Oven Hours. Each line holds five cards, a shuffle
// number, and the score a careful player reaches. Shelves are kept when
// weighing the turns left beats buying points at once and beats a fixed
// switching turn, several cards get used, and the shuffle matters little.
import type { Random, Strength } from 'zolvery';
import { eager, finish, plan, quick, steady } from '../../games/oven-hours/bot';
import { ITEMS, KIND } from '../../games/oven-hours/cards';
import { type Bakery, copy, open, over, see, step, writeDay } from '../../games/oven-hours/rules';
import { fill } from './bank';

const all = ITEMS.map((_, i) => i);
const of = (kind: number, lo = 0, hi = 99) =>
  all.filter((c) => KIND[c] === kind && ITEMS[c].cost >= lo && ITEMS[c].cost <= hi);
const special = (c: number) => !!ITEMS[c].about;

/** Tools, helpers, and recipes on a shelf. */
const SHAPES: Record<Strength, number[][]> = {
  easy: [[2, 1, 2]],
  medium: [
    [2, 1, 2],
    [2, 1, 2],
    [1, 1, 3],
    [1, 2, 2],
    [2, 0, 3],
  ],
  hard: [
    [2, 1, 2],
    [1, 1, 3],
    [1, 2, 2],
    [2, 0, 3],
  ],
};
const SPECIALS: Record<Strength, [number, number]> = { easy: [1, 2], medium: [2, 4], hard: [3, 5] };
/** How far the careful player must lead the best fixed switching turn. */
const LEAD: Record<Strength, number> = { easy: 1.05, medium: 1.1, hard: 1.15 };

function stock(level: Strength, r: Random): number[] | null {
  const [tools, helpers, recipes] = r.pick(SHAPES[level]);
  const s = [r.pick(of(1, 0, 4))];
  if (tools > 1) s.push(r.pick(r.next() < 0.75 ? of(1, 5) : of(1)));
  s.push(...r.shuffle(of(2)).slice(0, helpers));
  s.push(r.pick(of(3, 0, 5)), r.pick(of(3, 6)));
  if (recipes > 2) s.push(r.pick(of(3)));
  if (new Set(s).size < 5) return null;
  const n = s.filter(special).length;
  const [lo, hi] = SPECIALS[level];
  if (n < lo || n > hi) return null;
  if (s.some((c) => ITEMS[c].crowd) && !s.some((c) => (ITEMS[c].draw ?? 0) >= 2)) return null;
  // Cards that count tools need more than one kind to count.
  if (tools < 2 && s.some((c) => ['ladle', 'pretzel'].includes(ITEMS[c].id))) return null;
  return s.sort((a, b) => a - b);
}

const SWITCHES = [2, 3, 4, 5, 6, 7, 8, 9];
const fixed = (b: Bakery) => Math.max(...SWITCHES.map((n) => finish(copy(b), steady(n))));

/** A careful player who sees only what a person sees. */
const careful = (b: Bakery) => plan(see({ ...b, par: 0, path: null }), 2);

/** How often each card is stocked, so that no card crowds out the rest. */
const stocked = new Map<number, number>();
let made = 0;

await fill('oven-hours', {
  same: (p) => p.split(' ')[0],
  make(level, r) {
    const shelf = stock(level, r);
    if (!shelf) return null;
    if (shelf.some((c) => (stocked.get(c) ?? 0) > 12 + made * 0.32)) return null;

    // The same plan should score about the same whatever the shuffle.
    const tries = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => finish(open(shelf, 9000 + k), quick));
    const mean = tries.reduce((a, b) => a + b) / tries.length;
    const sd = Math.sqrt(tries.reduce((a, b) => a + (b - mean) ** 2, 0) / tries.length);
    if (sd / mean > 0.09 || mean < 80) return null;

    const seed = r.int(1, 999_999);
    const b = open(shelf, seed);
    // A day whose shuffle is unusually kind or harsh is left out.
    const q = finish(copy(b), quick);
    if (Math.abs(q - mean) > mean * 0.1) return null;
    const naive = finish(copy(b), eager);
    const plain = fixed(b);
    if (plain < naive * 1.15 || q < naive * 1.15) return null;

    const run = copy(b);
    const bought = new Set<number>();
    let passes = 0;
    while (!over(run)) {
      const p = careful(run);
      if (p < 0) passes++;
      else bought.add(p);
      step(run, p);
    }
    if (passes > 3 || bought.size < (level === 'easy' ? 3 : 4)) return null;
    if (run.score < naive * 1.35 || run.score < plain * LEAD[level]) return null;
    made++;
    for (const c of shelf) stocked.set(c, (stocked.get(c) ?? 0) + 1);
    return writeDay({ shelf, seed, par: Math.round((q + run.score) / 2) });
  },
});
