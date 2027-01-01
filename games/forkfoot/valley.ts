// The rules of the climb up a valley of forks.
import type { Random } from 'zolvery';
import { type Course, courseOf, type Fork, forkCourse, walks } from './forks';

export const START = 0;
export const TRAVELERS = 2;
export const FORKS = 3;
/** After this many moves the travelers farthest up win. */
export const LIMIT = 300;

export const ROAD = 0;
export const INN = 1;
export const MUD = 2;

export interface Walk {
  to: number;
  /** The stops passed and reached. */
  path: number[];
  /** The way taken at the first fork passed: 1 long, 2 short, or 0 for none. */
  way: number;
}

export interface Valley extends Course {
  forks: Fork[];
  kind: number[];
  /** `walks[from][roll]` lists where a roll can lead, mud included. */
  walks: Walk[][][];
  /** Turns a lone traveler needs on average to reach the top from each stop. */
  cost: number[];
}

/** Where each traveler of each seat stands. */
export type Sides = number[][];

function walkOf(c: Course, from: number, path: number[]): Walk {
  let way = 0;
  let prev = from;
  for (const s of path) {
    if (c.next[prev].length > 1) {
      way = c.way[s];
      break;
    }
    prev = s;
  }
  return { to: path[path.length - 1], path, way };
}

/** Turns still needed after a lone traveler at `from` walks to `to`. */
export const costAfter = (v: Valley, from: number, to: number) =>
  v.kind[to] === MUD ? 1 + v.cost[from] : (v.kind[to] === INN ? 0 : 1) + v.cost[to];

export function valleyOf(forks: Fork[]): Valley {
  const c = courseOf(forks);
  const v: Valley = {
    ...c,
    forks,
    kind: c.marked.map((m, i) => (!m ? ROAD : c.way[i] === 1 ? INN : MUD)),
    walks: [],
    cost: c.next.map(() => 0),
  };
  for (let i = c.end; i >= 0; i--) {
    const row: Walk[][] = [[]];
    let sum = 0;
    let stuck = 0;
    for (let roll = 1; roll <= 6; roll++) {
      const all = walks(c, i, roll).map((p) => walkOf(c, i, p));
      row.push(all);
      let best = Infinity;
      for (const w of all) if (v.kind[w.to] !== MUD) best = Math.min(best, costAfter(v, i, w.to));
      if (best === Infinity) stuck++;
      else sum += best;
    }
    v.walks[i] = row;
    if (i < c.end) v.cost[i] = (sum + stuck) / (6 - stuck);
  }
  return v;
}

let kept: { key: string; v: Valley } | null = null;
/** The valley of a course, worked out once while the same course is in play. */
export function readValley(forks: Fork[]): Valley {
  const key = JSON.stringify(forks);
  if (kept?.key !== key) kept = { key, v: valleyOf(forks) };
  return kept.v;
}

/**
 * How the two ways of the first fork of `v` compare for a lone traveler at
 * its junction. `edge` is the turns the short way saves on average, and
 * `wins` counts the rolls for which it is the better way.
 */
export function balance(v: Valley): { edge: number; wins: number } {
  const [long, short] = v.next[START];
  const along = (first: number, roll: number) => {
    let at = first;
    for (let i = 1; i < roll; i++) {
      if (v.next[at].length > 1) {
        let best = Infinity;
        for (const w of v.walks[at][roll - i]) best = Math.min(best, costAfter(v, at, w.to));
        return best;
      }
      at = v.next[at][0] ?? at;
    }
    return costAfter(v, START, at);
  };
  let edge = 0;
  let wins = 0;
  for (let roll = 1; roll <= 6; roll++) {
    const a = along(long, roll);
    const b = along(short, roll);
    edge += (a - b) / 6;
    if (b < a) wins++;
  }
  return { edge, wins };
}

/** Lengths of long and short ways that two inns and two mud stops can balance. */
const LENGTHS = [
  [7, 4],
  [8, 5],
  [9, 6],
] as const;

const KNOWN: Fork = {
  long: { length: 8, marks: [1, 5] },
  short: { length: 5, marks: [1, 3] },
  shape: [50, 50, 50, 50],
};

export function makeValley(random: Random, count = FORKS): Fork[] {
  return forkCourse(random, {
    count,
    lengths: LENGTHS,
    marks: [2, 2],
    most: count * 8,
    tries: 8,
    fallback: KNOWN,
    // The next fork is all a traveler here can see ahead.
    score: (fork, after) => {
      const { edge, wins } = balance(valleyOf([fork, ...after.slice(0, 1)]));
      return -Math.abs(edge) - Math.max(0, Math.abs(wins - 3) - 1) * 0.2;
    },
  });
}

export const opening = (seats: number): Sides =>
  Array.from({ length: seats }, () => Array<number>(TRAVELERS).fill(START));

/** The seat with a traveler on stop `at`, or -1. Nobody holds the start or the top. */
export function holder(v: Valley, sides: Sides, at: number): number {
  if (at === START || at === v.end) return -1;
  for (let s = 0; s < sides.length; s++) if (sides[s].includes(at)) return s;
  return -1;
}

export interface Choice extends Walk {
  /** Which of the seat's travelers moves. */
  who: number;
  from: number;
}

/** Every move `seat` has with `roll`. Travelers together at the start count once. */
export function choices(v: Valley, sides: Sides, seat: number, roll: number): Choice[] {
  const out: Choice[] = [];
  const mine = sides[seat];
  for (let who = 0; who < mine.length; who++) {
    const from = mine[who];
    if (from === v.end || mine.indexOf(from) < who) continue;
    for (const w of v.walks[from][roll] ?? []) {
      if (v.kind[w.to] === MUD || (w.to !== v.end && mine.includes(w.to))) continue;
      out.push({ ...w, who, from });
    }
  }
  return out;
}

/** Plays a move in place. Returns the seat sent back to the start, or -1. */
export function advance(v: Valley, sides: Sides, seat: number, m: Choice): number {
  const hit = holder(v, sides, m.to);
  if (hit >= 0) sides[hit][sides[hit].indexOf(m.to)] = START;
  sides[seat][m.who] = m.to;
  return hit;
}

export const arrived = (v: Valley, side: number[]) => side.filter((at) => at === v.end).length;
export const winnerOf = (v: Valley, sides: Sides) =>
  sides.findIndex((side) => arrived(v, side) === side.length);
/** Turns a seat's travelers still need. */
export const remaining = (v: Valley, side: number[]) =>
  side.reduce((sum, at) => sum + v.cost[at], 0);
