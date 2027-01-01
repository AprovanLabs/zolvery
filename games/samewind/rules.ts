import {
  generate,
  grid,
  type Landform,
  makeLandforms,
  ORTHO,
  type Random,
  type Result,
  refuse,
  type Seat,
  symmetry,
} from 'zolvery';

export const SIZE = 6;
export const g = grid(SIZE);
/** Moves each player gets. */
export const EACH = 6;
export const TURNS = EACH * 2;
export const ROCK = -1;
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

const twin = symmetry(g);
const HARBORS = [...HOMES, ...g.neighbors(HOMES[0]), ...g.neighbors(HOMES[1])];

/** Rocks in each half of the sea. */
const ROCKS = 3;

const REEFS: Landform<number>[][] = [
  [{ kind: ROCK, shape: 'ridge', size: ROCKS, wander: 0.6 }],
  [{ kind: ROCK, size: ROCKS }],
  [
    { kind: ROCK, size: 2 },
    { kind: ROCK, size: 1 },
  ],
  [{ kind: ROCK, size: 2 * ROCKS, middle: true }],
  [
    { kind: ROCK, size: 4, middle: true },
    { kind: ROCK, size: 1 },
  ],
];

/** Mirrored reefs and islets, with open water around both harbors. */
export function makeReefs(random: Random): number[] {
  return generate(random, {
    tries: 12,
    make: (r) =>
      makeLandforms(r, g, {
        ground: 0,
        symmetry: 'half-turn',
        fits: (i) => !HARBORS.includes(i),
        forms: r.pick(REEFS),
      })?.tiles ?? null,
    playable: (sea) => courses(sea, HOMES[0], HOMES[1]).length > 3,
    fallback: () => {
      const sea = g.fill(0);
      for (const i of twin.both([g.at(3, 1), g.at(3, 2), g.at(5, 4)])) sea[i] = ROCK;
      return sea;
    },
  });
}

export function start(random: Random): State {
  const sea = makeReefs(random);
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
