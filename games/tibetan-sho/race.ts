import {
  type CourseState,
  courseFor,
  courseLayout,
  courseRace,
  diceTotals,
  raceCourse,
  rollDice,
  sumDice,
} from 'zolvery';

export interface State extends CourseState {
  coins: number;
}

export const SPACES = 36;

/** Two sets of coins. With four players, partners sit opposite and share one. */
export const sideOf = (seat: number) => seat % 2;

export const courseOf = courseFor((each) =>
  raceCourse({
    routes: Array.from({ length: SPACES }, (_, i) => i),
    owners: 2,
    each,
    finish: 'any',
    stack: 'join',
    // No stack may hold every coin.
    most: each - 1,
    capture: 'size',
  }),
);

type Spot = [number, number];

// A spiral with squarish corners, winding clockwise inward from the bottom.
const onSpiral = (t: number): Spot => {
  const r = 4.5 - (1.4 * t) / (2 * Math.PI);
  const a = Math.PI / 2 + t;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const k = 1 / (Math.abs(c) ** 3 + Math.abs(s) ** 3) ** (1 / 3);
  return [r * k * c, r * k * s];
};
const WIND: Spot[] = [onSpiral(0)];
for (let t = 0; WIND.length <= SPACES; ) {
  const p = WIND[WIND.length - 1];
  let q = p;
  while (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.02) {
    t += 0.004;
    q = onSpiral(t);
  }
  WIND.push(q);
}
const FLOOR = Math.max(...WIND.map((p) => p[1]));

/** The middle of the board, where the dice pad lies. */
export const PAD: Spot = [0, 0];

export const LAYOUT = courseLayout(WIND.slice(0, SPACES), {
  bases: [
    [-1, FLOOR + 1.35],
    [1, FLOOR + 1.35],
  ],
  homes: [WIND[SPACES], WIND[SPACES]],
  margin: 0.7,
});

export const race = courseRace<State>({
  course: (s) => courseOf(s.coins),
  roll: (random) => rollDice(random, 2),
  count: sumDice,
  who: (_, seat) => sideOf(seat),
  played: (_, m) => m.hit.length > 0 || m.joins > 0,
  bot: {
    odds: diceTotals(2),
    entry: 5,
    finish: 6,
    tempo: 6,
    risk: 1,
    noise: 16,
    nodes: 120,
  },
});
