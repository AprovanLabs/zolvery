// Places flags on a landscape and chooses the daylight for Back for Supper.
import {
  distanceToPath,
  generate,
  type Point,
  type Random,
  randomPoint,
  reachFrom,
  type Strength,
  scatter,
} from 'zolvery';
import {
  across,
  type Ground,
  groundOf,
  inBog,
  minutes,
  SIZE,
  toRiver,
} from '../../games/back-for-supper/land';
import { between, type Day, FLAGS, walk } from '../../games/back-for-supper/walk';
import { makeLandscape } from './back-for-supper-land';
import { HABITS, ranked, type Tour, tours } from './back-for-supper-solve';

interface Level {
  twoBridges: number;
  bogs: [number, number];
  bog: number;
  worth: number[];
  /** Most that the best-rate habit may score, as a share of the best. */
  rate: number;
  /** The share aimed for. */
  aim: number;
  /** Most that the other habits may score. */
  other: number;
  /** Most that trying every first flag and then hurrying may score. */
  tried: number;
  /** How many other sets of flags may come within two points of the best. */
  near: [number, number];
  /** Most sets of flags that reach the best score. */
  ties: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    twoBridges: 0.7,
    bogs: [2, 2],
    bog: 50,
    worth: [1, 2, 2, 3, 3, 4, 4, 5],
    rate: 0.8,
    aim: 0.8,
    other: 0.95,
    tried: 1,
    near: [5, 99],
    ties: 3,
  },
  medium: {
    twoBridges: 0.5,
    bogs: [2, 3],
    bog: 52,
    worth: [1, 2, 2, 3, 3, 4, 5, 5],
    rate: 0.8,
    aim: 0.72,
    other: 0.85,
    tried: 1,
    near: [2, 8],
    ties: 1,
  },
  hard: {
    twoBridges: 0.4,
    bogs: [3, 3],
    bog: 54,
    worth: [1, 2, 3, 3, 4, 4, 5, 5],
    rate: 0.75,
    aim: 0.6,
    other: 0.8,
    tried: 0.94,
    near: [0, 6],
    ties: 1,
  },
};

export interface Made {
  day: Day;
  best: Tour;
}

const snap = ([x, y]: Point): Point => [Math.round(x / 5) * 5, Math.round(y / 5) * 5];

function place(r: Random, g: Ground): Point[] | null {
  const clear = (p: Point) =>
    toRiver(g, p) > 44 && g.bridges.every((b) => Math.hypot(b.at[0] - p[0], b.at[1] - p[1]) > 68);
  // The map may be turned any way, so every edge keeps the same margin.
  const draw = (q: Random) => snap(randomPoint(q, [40, 40, SIZE - 40, SIZE - 40]));
  const [home] = scatter(r, 1, {
    from: (q) => snap(randomPoint(q, [45, 45, SIZE - 45, SIZE - 45])),
    gap: 0,
    fits: (p) => clear(p) && !inBog(g, p),
  });
  if (!home) return null;
  const flags = scatter(r, FLAGS, {
    from: draw,
    gap: 84,
    taken: [home],
    tries: 600,
    fits: (p, chosen) => clear(p) && (!inBog(g, p) || chosen.filter((c) => inBog(g, c)).length < 2),
  });
  if (flags.length < FLAGS) return null;
  const far = flags.filter((f) => across(g, home, f)).length;
  if (far < 3 || far > 6) return null;
  return [home, ...flags];
}

function judge(L: Level, d: Day, all: Tour[], far: boolean[], count: number): Made | null {
  // Daylight that lets the best walk visit four or five flags.
  const options = all.filter((t) => t.count === count);
  let found: Made | null = null;
  let quality = -Infinity;
  for (const t of options) {
    if (t.time < 40 || t.time > 80) continue;
    // A little to spare, so the best walk isn't always an exact fit.
    const daylight = t.time + ((t.set * 7) % 4);
    let ties = 0;
    let near = 0;
    let beaten = false;
    for (const x of all) {
      if (x.time > daylight) continue;
      if (x.score > t.score || (x.score === t.score && x.time < t.time)) {
        beaten = true;
        break;
      }
      if (x.score === t.score) ties++;
      else if (x.score >= t.score - 2) near++;
    }
    if (beaten || ties > L.ties) continue;
    const best = t;
    if (near < L.near[0] || near > L.near[1]) continue;
    if (!best.steps.some((s) => far[s])) continue;
    const day = { ...d, daylight };
    // Every flag can be reached from home on its own.
    if (d.stops.some((_, s) => between(day, 0, s) * 2 > daylight)) continue;
    const share = (h: (d: Day) => number[]) => walk(day, h(day)).score / best.score;
    const hurried = HABITS.rate(day);
    if (hurried.length < 3) continue;
    const rate = walk(day, hurried).score / best.score;
    if (rate > L.rate || rate < 0.55) continue;
    const detour = share(HABITS.detour);
    if (detour > L.rate) continue;
    const other = Math.max(share(HABITS.richest), share(HABITS.nearest));
    if (other > L.other) continue;
    // Enough slack that a hurried player still gets a proper walk.
    if (HABITS.nearest(day).length < count - 1) continue;
    if (L.tried < 1 && share(HABITS.tried) > L.tried) continue;
    const q = -Math.abs(rate - L.aim) - Math.abs(detour - L.aim) / 2;
    const score = L.aim >= 0.8 ? q + (ties - 1) * 0.02 : q - other / 4;
    if (score > quality) {
      quality = score;
      found = { day, best };
    }
  }
  return found;
}

const MEADOW = {
  ...groundOf({
    river: [
      [0, 0],
      [SIZE, 0],
    ],
    bridges: [],
    bogs: [],
  }).reach,
  walls: [],
};

export function makeDay(level: Strength, r: Random): Made | null {
  const L = LEVELS[level];
  const land = makeLandscape(r, {
    size: SIZE,
    step: 5,
    bridges: r.next() < L.twoBridges ? 2 : 1,
    bogs: r.int(L.bogs[0], L.bogs[1]),
    bog: L.bog,
    swing: 45,
  });
  if (!land) return null;
  const g = groundOf(land);
  const stops = place(r, g);
  if (!stops) return null;
  const cost = Array<number>(81).fill(0);
  const ways: Point[][] = [];
  for (let a = 0; a < 9; a++) {
    if (a === 8) break;
    const got = reachFrom(g.reach, stops[a]);
    for (let b = a + 1; b < 9; b++) {
      const m = minutes(got, stops[b]);
      if (!(m < 90)) return null;
      cost[a * 9 + b] = cost[b * 9 + a] = m;
      ways[a * 9 + b] = ways[b * 9 + a] = got.route(stops[b]);
    }
  }
  // Rounding can make a detour look shorter than the direct way.
  for (let k = 0; k < 9; k++)
    for (let a = 0; a < 9; a++)
      for (let b = 0; b < 9; b++)
        cost[a * 9 + b] = Math.min(cost[a * 9 + b], cost[a * 9 + k] + cost[k * 9 + b]);
  const far = stops.map((p) => across(g, stops[0], p));
  // The same stops on open meadow, to check that the land changes the answer.
  const flat = Array<number>(81).fill(0);
  for (let a = 0; a < 8; a++) {
    const got = reachFrom(MEADOW, stops[a]);
    for (let b = a + 1; b < 9; b++) flat[a * 9 + b] = flat[b * 9 + a] = minutes(got, stops[b]);
  }
  let slowed = 0;
  for (let i = 0; i < 81; i++) if (cost[i] >= flat[i] + 3) slowed++;
  if (slowed < 16) return null;
  const count = r.next() < 0.5 ? 4 : 5;
  const made = generate<Made | null>(r, {
    tries: 16,
    fallback: null,
    make: (q) => {
      const d: Day = { land, stops, cost, worth: [0, ...q.shuffle(L.worth)], daylight: 0 };
      const found = judge(L, d, tours(d), far, count);
      if (!found) return null;
      // What the same daylight, scaled to open meadow, would buy there.
      const loop = [0, ...found.best.steps, 0];
      let open = 0;
      for (let i = 1; i < loop.length; i++) open += flat[loop[i - 1] * 9 + loop[i]];
      const plain = ranked(
        tours({ ...d, cost: flat }),
        open + found.day.daylight - found.best.time,
      );
      return plain[0]?.set === found.best.set ? null : found;
    },
  });
  if (!made) return null;
  // The best walk shouldn't stroll past a flag it leaves behind.
  const loop = [0, ...made.best.steps, 0];
  for (let i = 1; i < loop.length; i++) {
    const way = ways[loop[i - 1] * 9 + loop[i]];
    for (let s = 1; s <= FLAGS; s++)
      if (!made.best.steps.includes(s) && distanceToPath(stops[s], way, false) < 22) return null;
  }
  return made;
}
