// The page and the race of Inkwander, apart from its word list.
import { crossword, generate, type Random } from 'zolvery';

export const SIZE = 8;
export const page = crossword(SIZE, SIZE);
const g = page.grid;

/** Steps a second. */
export const RATE = 10;
export const SHORTEST = 3;
export const LONGEST = 7;
/** Most letters one player may hold. */
export const MOST = 16;
/** Letters a player may leave unused and still finish. */
export const SPARE = 1;
/** Seconds a swap holds a player. */
export const PAUSE = 5;

/** How many of each letter a bag holds. */
export const MIX: Record<string, number> = {
  a: 10,
  b: 3,
  c: 4,
  d: 5,
  e: 13,
  f: 2,
  g: 4,
  h: 4,
  i: 9,
  k: 2,
  l: 6,
  m: 4,
  n: 8,
  o: 8,
  p: 4,
  r: 9,
  s: 8,
  t: 9,
  u: 4,
  w: 2,
  y: 2,
};
export const LETTERS = Object.keys(MIX).join('');

export interface Course {
  blots: number;
  /** Letters each player starts with. */
  hand: number;
  /** Fewest and most letters a short route through every blot takes. */
  span: [number, number];
  seconds: number;
}

export const COURSES: Record<string, Course> = {
  '3': { blots: 3, hand: 8, span: [9, 11], seconds: 180 },
  '4': { blots: 4, hand: 10, span: [11, 13], seconds: 240 },
  '5': { blots: 5, hand: 12, span: [12, 14], seconds: 300 },
};
export const courseOf = (v: unknown): Course => COURSES[String(v)] ?? COURSES['4'];
export const LONGEST_RACE = 300;

const rows = (a: number, b: number) => Math.abs(g.row(a) - g.row(b));
const cols = (a: number, b: number) => Math.abs(g.col(a) - g.col(b));

/** About how many letters it takes to reach cell `b` from cell `a`. */
export function far(a: number, b: number): number {
  const r = rows(a, b);
  const c = cols(a, b);
  if (!r || !c) return r + c;
  // Turning a corner takes a spare letter, and stepping one aside takes more.
  return r + c + (r === 1 || c === 1 ? 2 : 1);
}

/** About how many letters it takes to reach every one of `left`, each `near` away. */
export function reach(left: readonly number[], near: readonly number[]): number {
  const d = near.slice();
  let total = 0;
  for (let k = 0; k < left.length; k++) {
    let best = -1;
    for (let j = 0; j < left.length; j++) if (d[j] >= 0 && (best < 0 || d[j] < d[best])) best = j;
    total += d[best];
    d[best] = -1;
    for (let j = 0; j < left.length; j++)
      if (d[j] > 0) d[j] = Math.min(d[j], far(left[best], left[j]));
  }
  return total;
}

export const nearest = (left: readonly number[], cells: readonly number[]) =>
  left.map((b) => {
    let d = 99;
    for (const c of cells) d = Math.min(d, far(c, b));
    return d;
  });

/** About how many letters it takes to join every blot from `cells`. */
export function spanOf(blots: readonly number[], cells: readonly number[] = []): number {
  if (!cells.length) {
    const rest = blots.slice(1);
    return 1 + reach(rest, nearest(rest, [blots[0]]));
  }
  const left = blots.filter((b) => !cells.includes(b));
  return reach(left, nearest(left, cells));
}

const FALLBACK = [g.at(1, 2), g.at(1, 5), g.at(4, 5), g.at(5, 2), g.at(3, 1)];
const inner = (n: number) => n >= 1 && n < SIZE - 1;

/** Lays blots along a wandering route, each a word or two from another. */
function wander(count: number, random: Random): number[] | null {
  const out = [g.at(random.int(1, SIZE - 2), random.int(1, SIZE - 2))];
  for (let tries = 0; out.length < count && tries < 40; tries++) {
    const from = random.pick(out);
    const a = random.int(2, 4);
    const b = random.next() < 0.5 ? 0 : random.int(2, 3);
    const sa = random.next() < 0.5 ? -a : a;
    const sb = random.next() < 0.5 ? -b : b;
    const down = random.next() < 0.5;
    const r = g.row(from) + (down ? sa : sb);
    const c = g.col(from) + (down ? sb : sa);
    if (!inner(r) || !inner(c)) continue;
    const i = g.at(r, c);
    if (out.some((o) => rows(o, i) + cols(o, i) < 3 && rows(o, i) && cols(o, i))) continue;
    if (out.some((o) => rows(o, i) + cols(o, i) < 2)) continue;
    out.push(i);
  }
  return out.length === count ? out : null;
}

/** Where the blots lie. */
export function makeBlots(course: Course, random: Random): number[] {
  return generate(random, {
    tries: 40,
    make: (r) => wander(course.blots, r),
    playable: (b) => {
      const n = spanOf(b);
      return n >= course.span[0] && n <= course.span[1];
    },
    fallback: () => FALLBACK.slice(0, course.blots),
  }).sort((a, b) => a - b);
}

/** The letters laid on a page. */
export const laidOn = (board: string) => board.replace(/\./g, '');

/** A page without its trailing empty cells, short enough to send. */
export const pack = (board: string) => board.replace(/\.+$/, '');

export interface Racer {
  /** Every letter held, laid or not. */
  hand: string;
  /** Letters to come. The first is in sight. */
  next: string;
  board: string;
  /** Blots joined by good words. */
  got: number;
  /** Letters in good words. */
  used: number;
  /** Number of the last draw or swap taken. */
  n: number;
  /** Step until which a swap holds this player. */
  wait: number;
  /** Step at which a computer player acts next. */
  due: number;
  /** What a computer player remembers, and the words it means to lay. */
  mind: string;
  plan: string;
}

export interface State {
  t: number;
  /** Step at which time runs out. */
  end: number;
  blots: number[];
  bag: string;
  p: Racer[];
  /** Seats that finished, once any has. */
  won: number[];
}

/**
 * What a seat holds: its page, the number of its latest draw or swap, and
 * which that was. Computer players add when to act next and what to remember.
 */
export type Input = [board: string, n: number, act: string, mind?: string];
/** In place of a page, keeps the page and remembers the third part as a plan. */
export const PLAN = '!';
export const DRAW = '+';
