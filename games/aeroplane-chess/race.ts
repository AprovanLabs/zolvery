import {
  type CourseState,
  courseFor,
  courseLap,
  courseLayout,
  courseRace,
  courseSeats,
  diceTotals,
  raceCourse,
  rollDice,
} from 'zolvery';

export interface State extends CourseState {
  planes: number;
}

type Spot = [number, number];

export const TRACK = 36;
export const QUARTER = 9;
export const LAP = 35;
export const LANE = 4;
export const HOME = LAP + LANE;
export const LAUNCH = [5, 6];
/** The steps where a flight leaves and lands. */
export const FLIGHT = 11;
export const LANDING = 23;

/** Turns a spot of the first quarter clockwise about the middle. */
export const turned = ([x, y]: Spot, q: number): Spot => {
  let [a, b] = [x, y];
  for (let k = 0; k < q; k++) [a, b] = [-b, a];
  return [a + 0, b + 0];
};

// Clockwise from the tip of the bottom arm.
const ARM: Spot[] = [
  [0, 5],
  [-1, 5],
  [-2, 5],
  [-2, 4],
  [-2, 3],
  [-3, 2],
  [-4, 2],
  [-5, 2],
  [-5, 1],
];
const SPOTS: Spot[] = [0, 1, 2, 3].flatMap((q) => ARM.map((p) => turned(p, q)));
const RING = SPOTS.map((_, i) => i);
for (let q = 0; q < 4; q++) for (let k = 0; k < LANE; k++) SPOTS.push(turned([0, 4 - k], q));

/** The quarter whose color a square wears. */
export const colorOf = (sq: number) => (sq < TRACK ? sq % 4 : Math.floor((sq - TRACK) / LANE));
const laneOf = (q: number) => Array.from({ length: LANE }, (_, k) => TRACK + q * LANE + k);

export const routeFrom = (q: number) => courseLap(RING, q * QUARTER + 1, LAP, laneOf(q));

/** The leaps a plane makes after landing on step `at`. */
export function leapsFrom(at: number): number[] | null {
  if (at >= LAP || at % 4 !== 3) return null;
  if (at === FLIGHT) return [LANDING, LANDING + 4];
  if (at + 4 >= LAP) return null;
  return at + 4 === FLIGHT ? [FLIGHT, LANDING] : [at + 4];
}
/** Whether a move from landing `land` to `to` took the flight. */
export const flew = (land: number, to: number) => land <= FLIGHT && to >= LANDING && to !== land;
/** The lane square a flight from quarter `q` crosses. */
export const crossed = (q: number) => laneOf((q + 2) % 4)[2];

export const quarters = (seats: number) => courseSeats(seats);

export const courseOf = courseFor((seats, each) => {
  const qs = quarters(seats);
  return raceCourse({
    routes: qs.map(routeFrom),
    each,
    lane: LANE,
    enter: LAUNCH,
    finish: 'any',
    stack: 'share',
    leap: (_, at) => leapsFrom(at),
    sweep: (o, from, to) => (from === FLIGHT && to === LANDING ? [crossed(qs[o])] : null),
  });
});

export const hangarOf = (q: number): Spot => turned([-4, 4], q);

export const layoutOf = courseFor((seats) =>
  courseLayout(SPOTS, {
    bases: quarters(seats).map(hangarOf),
    homes: quarters(seats).map((): Spot => [0, 0]),
    margin: 0.65,
  }),
);

export const race = courseRace<State>({
  course: (s) => courseOf(s.seats, s.planes),
  roll: (random) => rollDice(random, 1),
  played: (_, m) => m.by === 6,
  bot: { odds: diceTotals(1), entry: 14, finish: 3, risk: 1.5, tempo: 3, noise: 30, slip: 6 },
});
