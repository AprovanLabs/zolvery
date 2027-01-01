// Sharing an island among three animals. The score is the lowest total.
import { type FloodBoard, flood, type Point } from 'zolvery';

export const LANDS = ['Pond', 'Woods', 'Hill'] as const;
export const LOVE = 3;
export const LIKE = 1;
export const NOBODY = -1;

export interface Animal {
  name: string;
  loves: number;
  likes: number;
}

export const ANIMALS: readonly Animal[] = [
  { name: 'Duck', loves: 0, likes: 1 },
  { name: 'Turtle', loves: 0, likes: 2 },
  { name: 'Bear', loves: 1, likes: 0 },
  { name: 'Fox', loves: 1, likes: 2 },
  { name: 'Goat', loves: 2, likes: 1 },
  { name: 'Rabbit', loves: 2, likes: 0 },
];

export interface Island {
  /** One point per parcel, for `regionMap`. */
  points: Point[];
  near: number[][];
  land: number[];
  /** The three animals, as indexes into `ANIMALS`. */
  cast: number[];
  /** The home parcel of each. */
  homes: number[];
}

export const worth = (animal: number, land: number) =>
  ANIMALS[animal].loves === land ? LOVE : ANIMALS[animal].likes === land ? LIKE : 0;

/** What parcel `i` is worth to the `who`th animal of the island. */
export const value = (s: Island, who: number, i: number) => worth(s.cast[who], s.land[i]);

const board = (s: Island): FloodBoard => ({ size: s.land.length, neighbors: (i) => s.near[i] });

export function start(s: Island): number[] {
  const own = s.land.map(() => NOBODY);
  s.homes.forEach((h, who) => {
    own[h] = who;
  });
  return own;
}

export function totals(s: Island, own: readonly number[]): number[] {
  const t = [0, 0, 0];
  for (let i = 0; i < own.length; i++) if (own[i] >= 0) t[own[i]] += value(s, own[i], i);
  return t;
}

export const score = (s: Island, own: readonly number[]) => Math.min(...totals(s, own));

export const left = (own: readonly number[]) => own.filter((o) => o === NOBODY).length;

/** Whether `who` may take parcel `i` or give it back. */
export function reaches(s: Island, own: readonly number[], who: number, i: number): boolean {
  if (s.homes.includes(i)) return false;
  return own[i] === who || s.near[i].some((j) => own[j] === who);
}

/**
 * Gives parcel `i` to `who`, or frees it when `who` holds it. Land cut off
 * from its home is freed too. Returns why it can't be done instead.
 */
export function give(s: Island, own: readonly number[], who: number, i: number): number[] | string {
  if (!Number.isInteger(who) || who < 0 || who > 2) return 'Pick an animal';
  if (!Number.isInteger(i) || i < 0 || i >= own.length) return 'Pick a parcel';
  if (s.homes.includes(i)) return 'Homes stay where they are';
  if (!reaches(s, own, who, i))
    return `Pick land next to the ${ANIMALS[s.cast[who]].name.toLowerCase()}'s`;
  const next = own.slice();
  const was = own[i];
  next[i] = was === who ? NOBODY : who;
  if (was !== NOBODY) {
    const joined = new Set([
      s.homes[was],
      ...flood(board(s), s.homes[was], (j) => next[j] === was),
    ]);
    for (let j = 0; j < next.length; j++) if (next[j] === was && !joined.has(j)) next[j] = NOBODY;
  }
  return next;
}

/** The best free parcel beside `who`'s share, or -1. */
function pick(s: Island, own: readonly number[], who: number, least = 0): number {
  let best = -1;
  let top = least - 1;
  for (let i = 0; i < own.length; i++) {
    if (own[i] !== NOBODY || !s.near[i].some((j) => own[j] === who)) continue;
    const v = value(s, who, i);
    if (v > top) [best, top] = [i, v];
  }
  return best;
}

/** Hands out what is left, always to the least pleased animal that can take more. */
export function balance(s: Island, from: readonly number[] = start(s)): number[] {
  const own = from.slice();
  for (;;) {
    const t = totals(s, own);
    const order = [0, 1, 2].sort((a, b) => t[a] - t[b] || a - b);
    let moved = false;
    for (const who of order) {
      const i = pick(s, own, who);
      if (i < 0) continue;
      own[i] = who;
      moved = true;
      break;
    }
    if (!moved) return own;
  }
}

/** Each animal grabs every favorite parcel it can reach, then the rest is shared out. */
export function favorites(s: Island): number[] {
  const own = start(s);
  for (let moved = true; moved; ) {
    moved = false;
    for (let who = 0; who < 3; who++) {
      const i = pick(s, own, who, LOVE);
      if (i < 0) continue;
      own[i] = who;
      moved = true;
    }
  }
  return balance(s, own);
}

// Stored as `points land near cast homes best`, one character per number.
const DIGITS =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_{}~"\'`';
const pack = (list: readonly number[]) => list.map((v) => DIGITS[v]).join('');
const unpack = (text: string) => [...text].map((c) => DIGITS.indexOf(c));

export function write(s: Island, best: readonly number[]): string {
  const links = s.near.map((list, i) => pack(list.filter((j) => j > i))).join('|');
  return [pack(s.points.flat()), pack(s.land), links, pack(s.cast), pack(s.homes), pack(best)].join(
    ' ',
  );
}

export function read(text: string): Island & { best: number[] } {
  const [pts, land, links, cast, homes, best] = text.split(' ');
  const flat = unpack(pts);
  const points: Point[] = [];
  for (let k = 0; k < flat.length; k += 2) points.push([flat[k], flat[k + 1]]);
  const near: number[][] = points.map(() => []);
  links.split('|').forEach((list, i) => {
    for (const j of unpack(list)) {
      near[i].push(j);
      near[j].push(i);
    }
  });
  return {
    points,
    near,
    land: unpack(land),
    cast: unpack(cast),
    homes: unpack(homes),
    best: unpack(best),
  };
}
