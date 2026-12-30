import { grid, ORTHO, type Random, type Result, refuse, type Seat } from 'zolvery';

export const SIZE = 6;
export const g = grid(SIZE);
/** Moves each player gets. */
export const EACH = 6;
export const TURNS = EACH * 2;
export const ROCK = -1;
const ROCK_PAIRS = 2;
/** The value of every fish in the sea. */
export const CATCH = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3];
export const HOMES = [g.at(SIZE - 1, 1), g.at(0, SIZE - 2)];

/** `NEXT[cell * 4 + dir]` is the neighbor in that direction, or -1. */
export const NEXT: number[] = [];
for (const i of g.cells) for (const d of ORTHO) NEXT.push(g.step(i, d));

/** What one move did. */
export interface Voyage {
  seat: Seat;
  /** The cells each seat's boat passed through, from start to end. */
  paths: number[][];
  /** What each seat caught. */
  caught: number[];
}

export interface State {
  /** The value of the fish in each cell, 0 for open water, or `ROCK`. */
  sea: number[];
  boats: number[];
  scores: number[];
  turn: Seat;
  /** Moves made so far. */
  made: number;
  last: Voyage | null;
}

export interface Course {
  /** Where the mover stops. */
  to: number;
  /** Where the other boat stops. */
  drift: number;
  dir: number;
  steps: number;
  /** What the mover catches. */
  gain: number;
  /** What the other boat catches. */
  gift: number;
}

type Sea = ArrayLike<number>;

/** Every course open to a boat at `a` while the other waits at `c`. */
export function courses(sea: Sea, a: number, c: number): Course[] {
  const out: Course[] = [];
  for (let dir = 0; dir < 4; dir++) {
    let at = a;
    let other = c;
    let drifting = true;
    let gain = 0;
    let gift = 0;
    // When following, the other boat clears the water ahead.
    let ahead = false;
    for (let steps = 1; ; steps++) {
      const next = NEXT[at * 4 + dir];
      if (next < 0 || sea[next] < 0) break;
      let there = other;
      if (drifting) {
        const n = NEXT[other * 4 + dir];
        if (n < 0 || sea[n] < 0) drifting = false;
        else there = n;
      }
      if (next === there) break;
      at = next;
      if (at === c) ahead = true;
      if (!ahead) gain += sea[at];
      if (drifting) {
        other = there;
        gift += sea[other];
      }
      out.push({ to: at, drift: other, dir, steps, gain, gift });
    }
  }
  return out;
}

export const remaining = (sea: readonly number[]) => sea.reduce((n, v) => n + Math.max(v, 0), 0);

export const open = (s: State) => courses(s.sea, s.boats[s.turn], s.boats[1 - s.turn]);

export const over = (s: State) => s.made >= TURNS || !remaining(s.sea);

/** Moves left for `seat`. */
export const left = (s: State, seat: Seat) => EACH - Math.floor((s.made + 1 - seat) / 2);

/** Whether every open cell can be reached from every other. */
function joined(sea: number[]) {
  const seen = new Set([HOMES[0]]);
  const todo = [HOMES[0]];
  while (todo.length) {
    for (const n of g.neighbors(todo.pop()!))
      if (sea[n] !== ROCK && !seen.has(n)) {
        seen.add(n);
        todo.push(n);
      }
  }
  return seen.size === g.size - ROCK_PAIRS * 2;
}

export function start(random: Random): State {
  const half = g.cells.filter(
    (i) => i < g.size / 2 && !HOMES.includes(i) && !g.neighbors(HOMES[1]).includes(i),
  );
  let sea = g.fill(0);
  for (let tries = 0; tries < 20; tries++) {
    sea = g.fill(0);
    for (const i of random.shuffle(half).slice(0, ROCK_PAIRS)) {
      sea[i] = ROCK;
      sea[g.size - 1 - i] = ROCK;
    }
    if (joined(sea)) break;
  }
  const free = random.shuffle(g.cells.filter((i) => sea[i] === 0 && !HOMES.includes(i)));
  CATCH.forEach((v, k) => {
    sea[free[k]] = v;
  });
  return { sea, boats: HOMES.slice(), scores: [0, 0], turn: 0, made: 0, last: null };
}

/** What sailing this course would do. */
export function voyage(s: State, course: Course): Voyage {
  const me = s.turn;
  const paths: number[][] = [[], []];
  const caught = [0, 0];
  paths[me] = g.line(s.boats[me], course.to)!;
  paths[1 - me] =
    course.drift === s.boats[1 - me] ? [course.drift] : g.line(s.boats[1 - me], course.drift)!;
  caught[me] = course.gain;
  caught[1 - me] = course.gift;
  return { seat: me, paths, caught };
}

export function sail(s: State, seat: Seat, to: unknown) {
  if (!g.isCell(to)) refuse('Pick a square on the board');
  const course = open(s).find((c) => c.to === to);
  if (!course) refuse('Sail in a straight line through open water');
  const v = voyage(s, course);
  const sea = s.sea.slice();
  for (const path of v.paths) for (const i of path) sea[i] = 0;
  s.sea = sea;
  s.boats = v.paths.map((p) => p[p.length - 1]);
  s.scores = s.scores.map((n, i) => n + v.caught[i]);
  s.made++;
  s.last = v;
  s.turn = 1 - seat;
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [] };
  return { winners: [a > b ? 0 : 1] };
}
