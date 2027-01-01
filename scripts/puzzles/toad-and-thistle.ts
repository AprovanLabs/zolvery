// Deals gardens for Toad and Thistle. A deal is kept when looking a turn
// ahead beats grabbing points at once and every creature finds a use.
import type { Random, Strength } from 'zolvery';
import { judge, plan, quick } from '../../games/toad-and-thistle/bot';
import {
  after,
  creatureOf,
  type Garden,
  g,
  groundOf,
  NEAR,
  NONE,
  OFFERS,
  offersAt,
  TURNS,
  type Turn,
  tally,
  writeDeal,
} from '../../games/toad-and-thistle/garden';
import { fill } from './bank';

/** How far looking ahead must lead grabbing points. */
const LEAD: Record<Strength, [number, number]> = {
  easy: [1.05, 1.2],
  medium: [1.12, 1.4],
  hard: [1.25, 9],
};

const ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8];

function stock(r: Random): number[] | null {
  const deck: number[] = [];
  while (deck.length < TURNS * OFFERS) deck.push(...r.shuffle(ALL));
  for (let t = 0; t < TURNS; t++) {
    const o = offersAt(deck, t);
    if (new Set(o).size < OFFERS) return null;
    if (new Set(o.map(groundOf)).size < 2 || new Set(o.map(creatureOf)).size < 2) return null;
  }
  return deck;
}

function play(start: number[], deck: number[], pick: (now: Garden, t: number) => Turn) {
  let now: Garden = { ground: start, life: g.fill(NONE) };
  for (let t = 0; t < TURNS; t++) {
    const [k, lay, put] = pick(now, t);
    now = after(now, deck[t * OFFERS + k], lay, put);
  }
  return now;
}
const score = (x: Garden) => judge(x.ground, x.life);

await fill('toad-and-thistle', {
  same: (p) => p.split(' ')[1],
  make(level, r) {
    const deck = stock(r);
    if (!deck) return null;
    const start = g.fill(NONE);
    const cells = r.shuffle(g.cells).slice(0, g.size - TURNS);
    const extra = r.int(0, 2);
    cells.forEach((i, k) => {
      start[i] = k < 3 ? k : extra;
    });
    // The two squares of one ground start apart.
    if (NEAR[cells[extra]].includes(cells[3])) return null;
    const greedy = score(play(start, deck, (now, t) => quick(now, offersAt(deck, t), t, false)));
    const fair = score(play(start, deck, (now, t) => quick(now, offersAt(deck, t), t)));
    const ahead = play(start, deck, (now, t) => plan(now, deck, t, 2, 6, 8)[0]);
    const good = score(ahead);
    const [lo, hi] = LEAD[level];
    if (good < greedy * lo || good > greedy * hi) return null;
    if (good < 70 || good > 100) return null;
    if (tally(ahead).life.some((v) => v < 10)) return null;
    // A reachable target: a little under what the two careful bots average.
    return writeDeal({ start, deck, par: Math.round(((fair + good) / 2) * 0.9) });
  },
});
