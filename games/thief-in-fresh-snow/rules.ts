import { ORTHO, type Random, type Result, refuse, type Seat } from 'zolvery';
import { g, makeField, SNOW, walk } from './terrain';

/** Most squares a fox moves in a turn. */
export const REACH = 3;
/** Turns each fox gets. */
export const ROUNDS = 15;
/** How far a robbed fox bolts, beyond reach of an instant revenge. */
export const BOLT = 5;
/** Turns a fox's prints last before fresh snow covers them. */
export const LASTS = 2;

/** `NEAR[i][d]` is the neighbor in direction `d` of `ORTHO`, or -1. */
export const NEAR = g.cells.map((i) => ORTHO.map((d) => g.step(i, d)));
export const steps = (a: number, b: number) => walk(g, a, b);
export const hides = (ground: readonly number[], i: number) => ground[i] !== SNOW;

/** A print packs its cell and the direction the fox stepped in. */
export const printAt = (p: number) => p >> 2;
export const printDir = (p: number) => p & 3;

export interface Trail {
  /** The move that left it. */
  n: number;
  prints: number[];
}

export interface News {
  by: Seat;
  kind: 'move' | 'egg' | 'steal';
  /** Where the fox was seen, or -1. */
  at: number;
  /** How many prints the move left. */
  prints: number;
}

export interface State {
  ground: number[];
  stream: number[];
  eggs: number[];
  at: number[];
  held: number[];
  /** Moves made so far. */
  n: number;
  trails: Trail[][];
  /** Where each fox could be, going only by what both players have seen. */
  guess: number[][];
  news: News | null;
  /** The latest path each fox walked, start included. */
  walked: number[][];
}

export function start(random: Random): State {
  const f = makeField(random);
  return {
    ground: f.ground,
    stream: f.stream,
    eggs: f.prizes,
    at: f.homes.map((h) => random.pick(h)),
    held: [0, 0],
    n: 0,
    trails: [[], []],
    guess: f.homes,
    news: null,
    walked: [[], []],
  };
}

export const turnOf = (s: { n: number }) => s.n % 2;

export function printsOf(ground: readonly number[], from: number, path: readonly number[]) {
  const out: number[] = [];
  let at = from;
  for (const i of path) {
    if (!hides(ground, i)) out.push(i * 4 + NEAR[at].indexOf(i));
    at = i;
  }
  return out;
}

/**
 * Every cell a fox could have reached from one of `from` in one unseen move
 * that left exactly `prints`. Stopping on an egg would have shown it.
 */
export function deduce(
  ground: readonly number[],
  from: readonly number[],
  prints: readonly number[],
  eggs: readonly number[],
): number[] {
  const seen = new Uint8Array(g.size);
  const m = prints.length;
  const stop = (i: number) => {
    seen[i] = 1;
  };
  const go = (i: number, prev: number, used: number, k: number) => {
    if (k === m) stop(i);
    if (used + (m - k) > REACH || used === REACH) return;
    const near = NEAR[i];
    for (let d = 0; d < 4; d++) {
      const j = near[d];
      if (j < 0 || j === prev) continue;
      if (ground[j] !== SNOW) go(j, i, used + 1, k);
      else if (k < m && prints[k] === j * 4 + d) go(j, i, used + 1, k + 1);
    }
  };
  const first = m ? printAt(prints[0]) : -1;
  for (const i of from) if (!m || steps(i, first) <= REACH - m + 1) go(i, -1, 0, 0);
  for (const e of eggs) seen[e] = 0;
  const out: number[] = [];
  for (let i = 0; i < g.size; i++) if (seen[i]) out.push(i);
  return out;
}

export const boltSpots = (at: number, eggs: readonly number[]) =>
  g.cells.filter((i) => steps(i, at) === BOLT && !eggs.includes(i));

function checkPath(from: number, path: unknown): number[] {
  if (!Array.isArray(path)) refuse('Choose where to go');
  if (path.length > REACH) refuse(`Move at most ${REACH} squares`);
  let at = from;
  for (let k = 0; k < path.length; k++) {
    const i = path[k];
    if (!g.isCell(i) || steps(at, i) !== 1) refuse('Step one square at a time');
    if (i === from || path.indexOf(i) < k) refuse("Don't double back in one turn");
    at = i;
  }
  return path.slice();
}

export function sneak(s: State, seat: Seat, arg: unknown, random: Random) {
  const from = s.at[seat];
  const path = checkPath(from, arg);
  const to = path.length ? path[path.length - 1] : from;
  const foe = 1 - seat;
  const prints = printsOf(s.ground, from, path);
  s.at[seat] = to;
  s.walked[seat] = [from, ...path];
  s.trails[seat] = [...s.trails[seat], { n: s.n, prints }].filter((t) => s.n - t.n < LASTS * 2);

  let kind: News['kind'] = 'move';
  if (path.length && to === s.at[foe] && s.held[foe] > 0) {
    kind = 'steal';
    s.held[foe]--;
    s.held[seat]++;
    const spots = boltSpots(to, s.eggs);
    s.at[foe] = random.pick(spots);
    s.guess[foe] = spots;
    s.walked[foe] = [];
  } else if (s.eggs.includes(to)) {
    kind = 'egg';
    s.eggs = s.eggs.filter((e) => e !== to);
    s.held[seat]++;
  }
  s.guess[seat] = kind === 'move' ? deduce(s.ground, s.guess[seat], prints, s.eggs) : [to];
  s.news = { by: seat, kind, at: kind === 'move' ? -1 : to, prints: prints.length };
  s.n++;
}

/**
 * After the last egg, the other fox gets one more turn when stealing a
 * single egg would turn the result.
 */
export function lastChance(s: Pick<State, 'eggs' | 'held' | 'n' | 'news'>) {
  if (s.eggs.length || s.news?.kind !== 'egg' || s.n >= ROUNDS * 2) return false;
  const by = s.news.by;
  return s.held[by] - s.held[1 - by] === 1;
}

export function outcome(s: State): Result | null {
  const done = !s.eggs.length && !lastChance(s);
  if (!done && s.n < ROUNDS * 2) return null;
  const [a, b] = s.held;
  if (a === b) return { winners: [], label: `Tied with ${a} ${a === 1 ? 'egg' : 'eggs'} each` };
  return { winners: [a > b ? 0 : 1], label: `${Math.max(a, b)}–${Math.min(a, b)} in eggs` };
}

export interface View extends Omit<State, 'walked'> {
  me: number;
  walked: number[];
  over: boolean;
}

export function look(s: State, seat: Seat | null): View {
  const over = !!outcome(s);
  const me = seat ?? -1;
  return {
    ...s,
    me,
    at: s.at.map((i, k) => (over || k === me ? i : -1)),
    walked: me >= 0 ? s.walked[me] : [],
    over,
  };
}

/** The quietest way to every cell in reach: fewest prints, then fewest steps. */
export function ways(ground: readonly number[], from: number): Map<number, number[]> {
  const best = new Map<number, number[]>();
  const cost = new Map<number, number>();
  const path: number[] = [];
  const go = (i: number, prints: number) => {
    if (path.length === REACH) return;
    for (const j of NEAR[i]) {
      if (j < 0 || j === from || path.includes(j)) continue;
      const p = prints + (hides(ground, j) ? 0 : 1);
      path.push(j);
      const c = p * 10 + path.length;
      if (c < (cost.get(j) ?? 99)) {
        cost.set(j, c);
        best.set(j, path.slice());
      }
      go(j, p);
      path.pop();
    }
  };
  go(from, 0);
  return best;
}

/**
 * The route a player plans after pressing `i`. Pressing a step of the route
 * cuts it there, and pressing beside its end adds a step. Anything else in
 * reach takes the quietest way.
 */
export function replan(
  from: number,
  plan: readonly number[],
  i: number,
  reach: Map<number, number[]>,
): number[] {
  if (i === from) return [];
  const k = plan.indexOf(i);
  if (k >= 0) return plan.slice(0, k + 1);
  const end = plan[plan.length - 1];
  if (plan.length && plan.length < REACH && steps(end, i) === 1) return [...plan, i];
  return reach.get(i) ?? plan.slice();
}
