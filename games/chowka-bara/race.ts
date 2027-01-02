import {
  BINARY,
  type CourseState,
  countLots,
  courseFor,
  courseLap,
  courseLayout,
  coursePath,
  courseRace,
  courseRing,
  courseSeats,
  lotOdds,
  raceCourse,
  rollDice,
} from 'zolvery';

export interface State extends CourseState {
  pieces: number;
  /** For each seat, whether the inner ring is still shut. */
  shut: boolean[];
  /** Whether the latest move opened its mover's gate. */
  opened: boolean;
  /** Whether the latest move was made with the gate shut. */
  circled: boolean;
}

export const SHELLS = 4;
export const OUTER = 16;
export const HOME = 24;
export const CENTER = 12;

const outer = courseRing(5, 5, 0, true);
const inner = courseRing(5, 5, 1);
/** The crossed squares: bottom, right, top, left. */
export const STARTS = [22, 14, 2, 10];

export const routeFrom = (side: number) => {
  const start = STARTS[side];
  // The inner ring begins just inside the last outer square.
  const door = [16, 18, 8, 6][side];
  return courseLap(outer, outer.indexOf(start), OUTER, courseLap(inner, inner.indexOf(door)));
};

export const sides = (seats: number) => courseSeats(seats);
export const isInner = (sq: number) => inner.includes(sq);

/** One for each shell with its mouth up, and 8 when none is. */
export const stepsOf = (dice: readonly number[]) => {
  const n = countLots(dice);
  return n > SHELLS ? 8 : n;
};
export const earnsThrow = (by: number) => by >= 4;
export const ODDS = lotOdds(SHELLS).map((o) => ({ ...o, value: o.value > SHELLS ? 8 : o.value }));

export const courseOf = courseFor((seats, each) =>
  raceCourse({
    routes: sides(seats).map(routeFrom),
    each,
    start: 0,
    safe: STARTS,
    gate: OUTER,
    stack: 'share',
  }),
);

export const LAYOUT = courseLayout(
  Array.from({ length: 25 }, (_, i) => [i % 5, Math.floor(i / 5)] as const),
  { homes: [CENTER, CENTER, CENTER, CENTER], margin: 0.7 },
);

export const race = courseRace<State>({
  course: (s) => courseOf(s.seats, s.pieces),
  roll: (random) => rollDice(random, SHELLS, BINARY),
  count: stepsOf,
  now: (s) => ({ shut: s.shut }),
  played(s, m) {
    s.circled = s.shut[m.owner];
    s.opened = m.hit.length > 0 && s.circled;
    if (m.hit.length) s.shut[m.owner] = false;
    // With nobody left outside to catch, every gate opens.
    for (let o = 0; o < s.seats; o++) {
      if (!s.shut[o]) continue;
      const c = courseOf(s.seats, s.pieces);
      if (!s.at.some((step, i) => c.owner(i) !== o && step < OUTER)) s.shut[o] = false;
    }
    return m.hit.length > 0 || earnsThrow(m.by);
  },
  bot: {
    odds: ODDS,
    entry: 2,
    finish: 5,
    risk: 0.9,
    tempo: 3,
    // Going round again gains nothing.
    piece: (s, i, v) => (s.shut[Math.floor(i / s.pieces)] && s.at[i] > 0 ? -0.6 * v : 0),
    extra(s, worth) {
      for (let o = 0; o < s.seats; o++) if (!s.shut[o]) worth[o] += 14;
    },
  },
});

/** The cells the latest move passed, as the gate stood then. */
export const lastPath = (s: State) =>
  coursePath(race.course(s), LAYOUT, s.last!, {
    shut: s.shut.map((_, o) => o === s.last!.owner && s.circled),
  });
