import {
  type CourseState,
  courseFor,
  courseLap,
  courseLayout,
  courseRace,
  courseSeats,
  diceThrows,
  type Odds,
  raceCourse,
  rollDice,
} from 'zolvery';

export interface State extends CourseState {
  pieces: number;
}

type Spot = [number, number];

const ARM = 4;
const MID = ARM + 1;
/** Squares in each quarter of the track. */
export const QUARTER = 2 * ARM + 1;
export const LANE = ARM;
export const LAP = 4 * QUARTER - 1;
export const HOME = LAP + LANE;

/** Turns a spot of the bottom quarter clockwise, `q` quarter turns. */
export const turned = ([x, y]: Spot, q: number): Spot => {
  let [a, b] = [x - MID, y - MID];
  for (let k = 0; k < q; k++) [a, b] = [-b, a];
  return [a + MID, b + MID];
};

// One quarter, from the tip of the bottom arm clockwise to the tip of the left arm.
const quarter: Spot[] = [[MID, 2 * MID]];
for (let y = 2 * MID; y > MID + 1; y--) quarter.push([MID - 1, y]);
for (let x = MID - 2; x >= 0; x--) quarter.push([x, MID + 1]);

const SPOTS: Spot[] = [];
for (let q = 0; q < 4; q++) for (const p of quarter) SPOTS.push(turned(p, q));
const RING = SPOTS.map((_, i) => i);
for (let q = 0; q < 4; q++)
  for (let k = 0; k < LANE; k++) SPOTS.push(turned([MID, 2 * MID - 1 - k], q));

/** The square where pieces of quarter `q` come aboard. */
export const doorOf = (q: number) => q * QUARTER + 2;
const laneOf = (q: number) => Array.from({ length: LANE }, (_, k) => RING.length + q * LANE + k);
export const routeFrom = (q: number) => courseLap(RING, doorOf(q), LAP, laneOf(q));

/** The quarter a doorstep or lane square belongs to, or -1. */
export const quarterOf = (sq: number) =>
  sq >= RING.length
    ? Math.floor((sq - RING.length) / LANE)
    : sq % QUARTER === 2
      ? Math.floor(sq / QUARTER)
      : -1;
export const isLane = (sq: number) => sq >= RING.length;

export const quarters = (seats: number) => courseSeats(seats);

export const courseOf = courseFor((seats, each) =>
  raceCourse({
    routes: quarters(seats).map(routeFrom),
    each,
    lane: LANE,
    enter: [6],
    stack: 'either',
    block: 2,
    breaks: true,
    teams: 2,
  }),
);

/** The corner of the board that holds the harbor of quarter `q`. */
export const harborOf = (q: number): Spot => turned([(ARM - 1) / 2, 2 * MID - (ARM - 1) / 2], q);
export const HARBOR = ARM;
export const CENTER: Spot = [MID, MID];

export const layoutOf = courseFor((seats) =>
  courseLayout(SPOTS, {
    bases: quarters(seats).map(harborOf),
    homes: quarters(seats).map(() => CENTER),
    margin: 0.65,
  }),
);

/** The chance that some count is on offer in one throw of two dice. */
export const ODDS: Odds<number>[] = Array.from({ length: 12 }, (_, k) => {
  const value = k + 1;
  let p = 0;
  for (const t of diceThrows(2))
    if (t.value.includes(value) || t.value[0] + t.value[1] === value) p += t.p;
  return { value, p };
});

export const race = courseRace<State>({
  course: (s) => courseOf(s.seats, s.pieces),
  roll: (random) => rollDice(random, 2),
  split: 'sum',
  // A player whose pieces are all home moves their partner's.
  who(s, seat) {
    if (s.seats < 4) return seat;
    const c = courseOf(s.seats, s.pieces);
    return c.home(s.at, seat) === s.pieces ? [seat, (seat + 2) % 4] : seat;
  },
  // Partners pass each other freely but never share a square of the track.
  moves(s, list) {
    if (s.seats < 4) return list;
    const c = courseOf(s.seats, s.pieces);
    return list.filter((m) => {
      if (m.to >= LAP) return true;
      const sq = c.squareAt(m.owner, m.to);
      const mate = (m.owner + 2) % 4;
      for (let j = mate * s.pieces; j < (mate + 1) * s.pieces; j++)
        if (c.square(s.at, j) === sq) return false;
      return true;
    });
  },
  played: (s) => s.dice.includes(6),
  bot: {
    odds: ODDS,
    entry: 8,
    finish: 6,
    risk: 0.5,
    tempo: 5,
    noise: 24,
    slip: 12,
    nodes: 240,
    extra(s, worth) {
      // A barrier is worth more when rivals are close behind it.
      const c = courseOf(s.seats, s.pieces);
      for (let i = 0; i < s.at.length; i++) {
        const o = c.owner(i);
        const step = s.at[i];
        if (step < 0 || step >= LAP) continue;
        let first = true;
        let n = 0;
        for (let j = o * s.pieces; j < (o + 1) * s.pieces; j++)
          if (s.at[j] === step) {
            n++;
            if (j < i) first = false;
          }
        if (n < 2 || !first) continue;
        const sq = c.squareAt(o, step);
        let held = 0;
        for (let j = 0; j < s.at.length; j++) {
          const r = c.owner(j);
          if (c.side(r) === c.side(o) || s.at[j] < 0 || s.at[j] >= LAP) continue;
          const k = c.routes[r].indexOf(sq);
          if (k > s.at[j] && k - s.at[j] <= 12) held++;
        }
        worth[c.side(o)] += 3 + 2.5 * held;
      }
    },
  },
});
