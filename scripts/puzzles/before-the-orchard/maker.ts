// Makes Before the Orchard puzzles and measures how hard each is to reason out.
import { generate, growPatch, makeBarrier, type Random, type Strength } from 'zolvery';
import {
  AFTER,
  GRASS,
  g,
  type Happening,
  happen,
  history,
  KINDS,
  type Kind,
  meadow,
  moved,
} from '../../../games/before-the-orchard/valley';

const patch = (random: Random, from: number, size: number, toward: (i: number) => number) =>
  growPatch(random, g, from, size, { toward }).sort((a, b) => a - b);

export interface Made {
  events: Happening[];
  answer: number[];
}

function orders(n: number): number[][] {
  const out: number[][] = [];
  const go = (o: number[]) => {
    if (o.length === n) out.push(o.slice());
    for (let k = 0; k < n; k++)
      if (!o.includes(k)) {
        o.push(k);
        go(o);
        o.pop();
      }
  };
  go([]);
  return out;
}
const ORDERS: Record<number, number[][]> = { 4: orders(4), 5: orders(5) };

const gap = (a: readonly number[], b: readonly number[]) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
};

export interface Reading {
  /** Squares changed by the event that changes least. */
  least: number;
  /** Fewest squares that change when two neighboring events swap. */
  swap: number;
  /** Orders left once every pair is judged on the squares only those two share. */
  open: number;
  /** Orders left once every square's own possible orders are combined, pair by pair. */
  left: number;
  /** Kinds of land in today's valley. */
  kinds: number;
  /** Squares left as grass. */
  grass: number;
}

const SUBSETS: Record<number, number[][]> = { 1: orders(1), 2: orders(2), 3: orders(3), ...ORDERS };

/** What a player can read off today's valley. */
export function reading(events: readonly Happening[], answer: readonly number[]): Reading {
  const n = events.length;
  const today = history(events, answer);
  let least = Infinity;
  let now = meadow();
  for (const k of answer) {
    const next = happen(now, events[k]);
    least = Math.min(least, gap(now, next));
    now = next;
  }
  let swap = Infinity;
  for (let k = 0; k + 1 < n; k++)
    swap = Math.min(swap, gap(today, history(events, moved(answer, k, k + 1))));

  const cover = g.fill<number[]>(() => []);
  events.forEach((e, k) => {
    for (const i of e.cells) cover[i].push(k);
  });
  const direct: [number, number][] = [];
  const every: [number, number][] = [];
  const groups = new Set<string>();
  for (const i of g.cells) {
    const here = cover[i];
    const key = here.join();
    if (here.length < 2 || groups.has(key)) continue;
    groups.add(key);
    const fits = SUBSETS[here.length]
      .map((o) => o.map((k) => here[k]))
      .filter((o) => o.reduce((v, k) => AFTER[events[k].kind][v], GRASS) === today[i]);
    for (const a of here)
      for (const b of here)
        if (a !== b && fits.every((o) => o.indexOf(a) < o.indexOf(b))) {
          every.push([a, b]);
          if (here.length === 2) direct.push([a, b]);
        }
  }
  const left = (must: [number, number][]) =>
    ORDERS[n].filter((o) => must.every(([a, b]) => o.indexOf(a) < o.indexOf(b))).length;
  return {
    least,
    swap,
    open: left(direct),
    left: left(every),
    kinds: new Set(today).size,
    grass: today.filter((v) => v === GRASS).length,
  };
}

interface Level {
  count: number;
  /** Sizes of woods, orchard, and woodcutters. */
  sizes: [number, number][];
  /** Pull of patches toward other events. */
  pull: number;
  fits(r: Reading): boolean;
  score(r: Reading): number;
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    count: 4,
    sizes: [
      [17, 21],
      [12, 12],
      [10, 12],
    ],
    pull: 0.2,
    fits: (r) => r.least >= 3 && r.left === 1 && r.open <= 6 && r.grass <= 24 && r.kinds >= 4,
    score: (r) => -r.open * 0.4 + Math.min(r.swap, 3) * 0.5 - r.grass * 0.05,
  },
  medium: {
    count: 5,
    sizes: [
      [16, 20],
      [12, 12],
      [9, 12],
    ],
    pull: 0.3,
    fits: (r) => r.least >= 3 && r.left <= 2 && r.open <= 20 && r.grass <= 24 && r.kinds >= 5,
    score: (r) => -r.left + Math.min(r.swap, 3) * 0.5 + Math.min(r.least, 5) * 0.2 - r.grass * 0.05,
  },
  hard: {
    count: 5,
    sizes: [
      [16, 20],
      [9, 12],
      [10, 13],
    ],
    pull: 0.7,
    fits: (r) =>
      r.least >= 2 &&
      (r.left >= 3 || (r.left >= 2 && r.open >= 15) || r.open >= 30) &&
      r.grass <= 25 &&
      r.kinds >= 5,
    score: (r) => Math.min(r.left, 6) * 0.4 + Math.min(r.open, 40) / 20 - r.grass * 0.05,
  },
};

/** A road across the grid, straight or with one jog. */
function roadway(random: Random, down: boolean): number[] {
  const at = (along: number, across: number) => (down ? g.at(along, across) : g.at(across, along));
  let c = random.int(1, 5);
  const jog = random.next() < 0.5 ? random.int(2, 4) : -1;
  const by = random.pick([-2, -1, 1, 2]);
  const out: number[] = [];
  for (let k = 0; k < 7; k++) {
    out.push(at(k, c));
    if (k !== jog) continue;
    const to = Math.max(1, Math.min(5, c + by));
    while (c !== to) {
      c += Math.sign(to - c);
      out.push(at(k, c));
    }
  }
  return out;
}

function layout(random: Random, o: Level, drop: Kind | null): Happening[] | null {
  const kinds = KINDS.filter((k) => k !== drop);
  const has = (k: Kind) => kinds.includes(k);
  const size = (i: number) => random.int(o.sizes[i][0], o.sizes[i][1]);
  const down = random.next() < 0.5;
  const made = new Map<Kind, number[]>();

  const road = has('road') ? roadway(random, !down) : [];
  const river = has('river')
    ? (makeBarrier(random, g, { lay: down ? 'down' : 'across', wander: 0.8 })?.line ?? [])
    : [];
  if (has('river') && !river.length) return null;
  // A road crosses a river once, squarely.
  const cross = river.filter((i) => road.includes(i));
  if (cross.length > 1) return null;
  if (cross.length) {
    const k = river.indexOf(cross[0]);
    const j = road.indexOf(cross[0]);
    const straight = (l: number[], i: number) =>
      i > 0 && i < l.length - 1 && l[i - 1] + l[i + 1] === 2 * l[i];
    if (!straight(river, k) || !straight(road, j)) return null;
  }
  made.set('river', river);
  made.set('road', road);

  const lines = [...river, ...road];
  const taken = new Set(lines);
  const toward = (i: number) => (taken.has(i) ? o.pull : 0);
  // Each later area starts on the rim of an earlier one, so they overlap in part.
  const rim = (of: number[]) => {
    const set = new Set(of);
    const edge = of.filter((i) => g.neighbors(i).some((j) => !set.has(j)));
    return random.pick(edge.length ? edge : of);
  };
  const woods = patch(random, random.pick(lines), size(0), toward);
  for (const i of woods) taken.add(i);
  made.set('woods', woods);
  if (has('orchard')) {
    // Of a few plots, takes one that shares some squares with the woods.
    const share = 0.25 + o.pull / 2;
    let orchard: number[] = [];
    let off = Infinity;
    for (let t = 0; t < 8; t++) {
      const p = growPatch(random, g, random.pick(g.cells), size(1), { square: true });
      const d = Math.abs(p.filter((i) => woods.includes(i)).length / p.length - share);
      if (d < off) [orchard, off] = [p, d];
    }
    for (const i of orchard) taken.add(i);
    made.set('orchard', orchard);
  }
  if (has('cutters')) {
    const orchard = made.get('orchard') ?? [];
    const trees = new Set([...woods, ...orchard]);
    const from = rim(random.pick(orchard.length ? [woods, orchard] : [woods]));
    made.set(
      'cutters',
      patch(random, from, size(2), (i) => (trees.has(i) ? 0.4 : 0) + toward(i)),
    );
  }
  return kinds.map((kind) => ({ kind, cells: made.get(kind)! }));
}

/** Every order of `events` with the valley it leads to. */
export function outcomes(events: readonly Happening[]): { order: number[]; land: number[] }[] {
  return ORDERS[events.length].map((order) => ({ order, land: history(events, order) }));
}

type Found = Made & { r: Reading };

/** The kinds of event in the order they happened. */
export const story = ({ events, answer }: Made) => answer.map((k) => events[k].kind).join(' ');

function candidates(random: Random, o: Level, drop: Kind | null, want: (story: string) => boolean) {
  const events = layout(random, o, drop);
  if (!events) return [];
  const all = outcomes(events);
  const seen = new Map<string, number>();
  const keys = all.map((x) => x.land.join(''));
  for (const k of keys) seen.set(k, (seen.get(k) ?? 0) + 1);
  const fit: Found[] = [];
  all.forEach(({ order }, i) => {
    if (seen.get(keys[i]) !== 1 || !want(story({ events, answer: order }))) return;
    const r = reading(events, order);
    if (o.fits(r)) fit.push({ events, answer: order, r });
  });
  return fit;
}

const DROPS: (Kind | null)[] = ['orchard', 'cutters', 'road', 'river'];
const known = new Map<Strength, string[]>();

/** The stories that turn up often enough at `level`. */
function stories(level: Strength, random: Random): string[] {
  const had = known.get(level);
  if (had) return had;
  const o = LEVELS[level];
  const count = new Map<string, number>();
  for (let t = 0; t < 1500; t++)
    for (const m of candidates(random, o, o.count === 4 ? DROPS[t % 4] : null, () => true))
      count.set(story(m), (count.get(story(m)) ?? 0) + 1);
  const list = [...count]
    .filter(([, n]) => n >= 8)
    .map(([k]) => k)
    .sort();
  known.set(level, list);
  return list;
}

/**
 * One puzzle for `level`, or null when none of a few layouts suits. Each
 * call aims for one story, so that a bank mixes them evenly.
 */
export function makeValley(level: Strength, random: Random): Made | null {
  const o = LEVELS[level];
  const aim = random.pick(stories(level, random));
  const drop = KINDS.find((k) => !aim.split(' ').includes(k)) ?? null;
  const made = generate<Found | null>(random, {
    make(r) {
      for (let t = 0; t < 100; t++) {
        const [m] = candidates(r, o, drop, (k) => k === aim);
        if (m) return m;
      }
      return null;
    },
    score: (m) => o.score(m!.r),
    tries: 3,
    fallback: null,
  });
  if (!made) return null;
  // Shows the events in an order far from the truth.
  const today = history(made.events, made.answer);
  const far = outcomes(made.events).filter(
    ({ order, land: l }) => order.every((k, i) => k !== made.answer[i]) && gap(l, today) >= 4,
  );
  if (!far.length) return null;
  const shown = random.pick(far).order;
  return {
    events: shown.map((k) => made.events[k]),
    answer: made.answer.map((k) => shown.indexOf(k)),
  };
}
