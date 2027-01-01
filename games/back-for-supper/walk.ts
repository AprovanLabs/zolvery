// The rules of a walk. Stop 0 is home and stops 1 to 8 are flags.
import type { Point } from 'zolvery';
import { type Land, SIZE } from './land';

export const FLAGS = 8;
const STOPS = FLAGS + 1;

export interface Day {
  land: Land;
  /** Home, then the flags. */
  stops: Point[];
  /** Points for each stop. Home is worth 0. */
  worth: number[];
  /** Minutes between stops: `cost[a * 9 + b]`. */
  cost: number[];
  daylight: number;
}

export const between = (d: Day, a: number, b: number) => d.cost[a * STOPS + b];

export function walk(d: Day, steps: readonly number[]) {
  let at = 0;
  let spent = 0;
  let score = 0;
  for (const s of steps) {
    spent += between(d, at, s);
    score += d.worth[s];
    at = s;
  }
  return { at, spent, score, left: d.daylight - spent, home: between(d, at, 0) };
}

/** Why `stop` can't come next, or ''. */
export function problem(d: Day, steps: readonly number[], stop: unknown): string {
  if (typeof stop !== 'number' || !Number.isInteger(stop) || stop < 1 || stop > FLAGS)
    return 'Pick a flag';
  if (steps.includes(stop)) return 'You already visited that flag';
  const w = walk(d, steps);
  if (between(d, w.at, stop) + between(d, stop, 0) > w.left)
    return 'Too far to get home before dark';
  return '';
}

export function open(d: Day, steps: readonly number[]): number[] {
  const w = walk(d, steps);
  const out: number[] = [];
  for (let s = 1; s <= FLAGS; s++)
    if (!steps.includes(s) && between(d, w.at, s) + between(d, s, 0) <= w.left) out.push(s);
  return out;
}

/** Always takes the flag that `rate` likes best. */
export function habit(
  d: Day,
  rate: (worth: number, there: number, extra: number) => number,
  steps: readonly number[] = [],
): number[] {
  const out = steps.slice();
  for (;;) {
    const w = walk(d, out);
    let pick = 0;
    let top = -Infinity;
    for (const s of open(d, out)) {
      const there = between(d, w.at, s);
      const r = rate(d.worth[s], there, there + between(d, s, 0) - w.home);
      if (r > top) {
        top = r;
        pick = s;
      }
    }
    if (!pick) return out;
    out.push(pick);
  }
}

/** Takes the most points per minute of walking. */
export const greedy = (d: Day, steps: readonly number[] = []) =>
  habit(d, (worth, there) => worth / there, steps);

// Storage: one character for each number from 0 to 89. Places are in steps of 5.

const ABC = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  .filter((c) => !'"\\,;'.includes(c))
  .join('');
const ch = (n: number) => {
  if (!(n >= 0 && n < ABC.length && Number.isInteger(n))) throw new Error(`Can't store ${n}`);
  return ABC[n];
};
const num = (c: string) => {
  const n = ABC.indexOf(c);
  if (n < 0) throw new Error('Not a map');
  return n;
};
const packPoints = (ps: readonly Point[]) => ps.map(([x, y]) => ch(x / 5) + ch(y / 5)).join('');
const readPoints = (t: string): Point[] => {
  const out: Point[] = [];
  for (let i = 0; i + 1 < t.length; i += 2) out.push([num(t[i]) * 5, num(t[i + 1]) * 5]);
  return out;
};

export function write(d: Day, best: readonly number[]): string {
  let cost = '';
  for (let a = 0; a < STOPS; a++) for (let b = a + 1; b < STOPS; b++) cost += ch(between(d, a, b));
  return [
    packPoints(d.land.river),
    d.land.bridges.map(ch).join(''),
    d.land.bogs.map(packPoints).join(','),
    packPoints(d.stops),
    d.worth.slice(1).join(''),
    cost,
    String(d.daylight),
    best.join(''),
  ].join(';');
}

/** Reads a stored map, turned or mirrored as `way` says. */
export function read(text: string, way = 0): Day & { best: number[] } {
  const parts = typeof text === 'string' ? text.split(';') : [];
  if (parts.length !== 8) throw new Error('Not a map');
  const [river, bridges, bogs, stops, worth, costs, light, best] = parts;
  const pts = (t: string) =>
    readPoints(t).map(([x, y]): Point => {
      const a = way & 2 ? SIZE - x : x;
      const b = way & 1 ? SIZE - y : y;
      return way & 4 ? [b, a] : [a, b];
    });
  const cost = Array<number>(STOPS * STOPS).fill(0);
  let k = 0;
  for (let a = 0; a < STOPS; a++)
    for (let b = a + 1; b < STOPS; b++) cost[a * STOPS + b] = cost[b * STOPS + a] = num(costs[k++]);
  return {
    land: {
      river: pts(river),
      bridges: [...bridges].map(num),
      bogs: bogs ? bogs.split(',').map(pts) : [],
    },
    stops: pts(stops),
    worth: [0, ...[...worth].map(Number)],
    cost,
    daylight: Number(light),
    best: [...best].map(Number),
  };
}
