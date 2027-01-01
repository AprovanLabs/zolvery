import {
  approach,
  arena,
  type Body,
  clampTo,
  generateTrack,
  type Point,
  type RaceTrack,
  type Random,
  raceTrack,
  readPad,
  roundTo,
  type Seat,
  type TrackCorner,
} from 'zolvery';

export const RATE = 60;
export const LENGTH = RATE * 180;
const DT = 1 / RATE;
export const W = 1000;
export const H = 620;
export const TOP = 640;
const ACC = 420;
const COAST = 400;
/** Sideways pull the cars hold in a bend. */
const GRIP = 900;
/** Steps a car spends off the track. */
export const OFF = 110;
const CELLS = 160;

const FLOOR = arena({ width: W, height: H, radius: 22, cushion: 0.5 });

const LAYOUTS: Record<string, Point[]> = {
  kidney: [
    [433, 520],
    [497, 520],
    [561, 520],
    [626, 520],
    [690, 520],
    [731, 516],
    [770, 504],
    [807, 485],
    [838, 458],
    [865, 427],
    [884, 390],
    [896, 351],
    [900, 310],
    [900, 260],
    [900, 210],
    [892, 168],
    [868, 132],
    [832, 108],
    [790, 100],
    [730, 100],
    [699, 104],
    [670, 116],
    [645, 135],
    [618, 163],
    [590, 190],
    [558, 213],
    [520, 226],
    [480, 226],
    [442, 213],
    [410, 190],
    [383, 163],
    [355, 135],
    [330, 116],
    [301, 104],
    [270, 100],
    [210, 100],
    [168, 108],
    [132, 132],
    [108, 168],
    [100, 210],
    [100, 267],
    [100, 323],
    [100, 380],
    [107, 423],
    [127, 462],
    [158, 493],
    [197, 513],
    [240, 520],
    [304, 520],
    [369, 520],
  ],
  hook: [
    [476, 520],
    [539, 520],
    [603, 520],
    [667, 520],
    [731, 520],
    [795, 520],
    [835, 512],
    [869, 489],
    [892, 455],
    [900, 415],
    [892, 375],
    [869, 341],
    [835, 318],
    [795, 310],
    [732, 310],
    [668, 310],
    [605, 310],
    [565, 302],
    [531, 279],
    [508, 245],
    [500, 205],
    [492, 165],
    [469, 131],
    [435, 108],
    [395, 100],
    [348, 100],
    [300, 100],
    [255, 105],
    [213, 120],
    [175, 144],
    [144, 175],
    [120, 213],
    [105, 255],
    [100, 300],
    [100, 350],
    [100, 400],
    [106, 437],
    [123, 471],
    [149, 497],
    [183, 514],
    [220, 520],
    [284, 520],
    [348, 520],
    [412, 520],
  ],
  eight: [
    [100, 365],
    [100, 420],
    [108, 458],
    [129, 491],
    [162, 512],
    [200, 520],
    [214, 520],
    [254, 516],
    [293, 504],
    [328, 484],
    [359, 458],
    [399, 416],
    [440, 373],
    [480, 331],
    [520, 289],
    [560, 247],
    [601, 204],
    [641, 162],
    [672, 136],
    [707, 116],
    [746, 104],
    [786, 100],
    [800, 100],
    [838, 108],
    [871, 129],
    [892, 162],
    [900, 200],
    [900, 255],
    [900, 310],
    [900, 365],
    [900, 420],
    [892, 458],
    [871, 491],
    [838, 512],
    [800, 520],
    [786, 520],
    [746, 516],
    [707, 504],
    [672, 484],
    [641, 458],
    [601, 416],
    [560, 373],
    [520, 331],
    [480, 289],
    [440, 247],
    [399, 204],
    [359, 162],
    [328, 136],
    [293, 116],
    [254, 104],
    [214, 100],
    [200, 100],
    [162, 108],
    [129, 129],
    [108, 162],
    [100, 200],
    [100, 255],
    [100, 310],
  ],
};

export interface Circuit {
  track: RaceTrack;
  /** Fastest speed held at each cell. */
  limit: number[];
  /** Fastest speed at each cell that still allows slowing for what follows. */
  safe: number[];
  /** How far round the track crosses over itself, or -1. */
  bridge: number;
}

const made = new Map<string, Circuit>();

/** The fastest speed a bend holds. */
const holds = (bend: number) =>
  bend > 1e-5 ? Math.min(TOP * 1.5, Math.sqrt(GRIP / bend)) : TOP * 1.5;

/** A hand-made track by name, or the corners of a generated one. */
export type Layout = string | TrackCorner[];

let last: { layout: Layout; c: Circuit } | null = null;

export function circuit(layout: Layout): Circuit {
  if (last?.layout === layout) return last.c;
  const fresh = typeof layout !== 'string';
  const key = fresh ? layout.join(';') : Object.hasOwn(LAYOUTS, layout) ? layout : 'kidney';
  let c = made.get(key);
  if (!c) {
    c = build(fresh ? layout : LAYOUTS[key]);
    if (made.size >= 16) made.clear();
    made.set(key, c);
  }
  last = { layout, c };
  return c;
}

function build(corners: Point[] | TrackCorner[]): Circuit {
  const track = raceTrack(corners, 200);
  const cell = track.length / CELLS;
  const limit: number[] = [];
  const raw: number[] = [];
  for (let i = 0; i < CELLS; i++) raw.push(Math.abs(track.at((i + 0.5) * cell).bend));
  // Even out small kinks in the curve.
  for (let i = 0; i < CELLS; i++) {
    let sum = 0;
    for (let j = -3; j <= 3; j++) sum += raw[(i + j + CELLS) % CELLS];
    limit.push(holds(sum / 7));
  }
  const safe = limit.slice();
  for (let n = 0; n < 2; n++)
    for (let i = CELLS - 1; i >= 0; i--) {
      const next = safe[(i + 1) % CELLS];
      safe[i] = Math.min(safe[i], Math.sqrt(next * next + 2 * COAST * 0.8 * cell));
    }
  return { track, limit, safe, bridge: track.crossings()[0]?.[0] ?? -1 };
}

/** How a lap driven well goes: its average and top speed, and how often the driver must lift. */
export function paceOf(c: Circuit) {
  const cell = c.track.length / CELLS;
  let v = 300;
  let t = 0;
  let top = 0;
  let lifts = 0;
  let lifting = false;
  let mark = v;
  for (let k = 0; k < 2 * CELLS; k++) {
    const acc = ACC * (1.25 - (v / TOP) * 0.6);
    v = Math.min(TOP, c.safe[k % CELLS], Math.sqrt(v * v + 2 * acc * cell));
    if (k < CELLS) continue;
    t += cell / v;
    top = Math.max(top, v);
    mark = lifting ? Math.min(mark, v) : Math.max(mark, v);
    if (lifting ? v > mark + 60 : v < mark - 80) {
      lifting = !lifting;
      mark = v;
      if (lifting) lifts++;
    }
  }
  return { length: c.track.length, average: c.track.length / t, top, lifts };
}

/** A new track with the length and rhythm of the hand-made ones. */
export function newTrack(random: Random): Layout {
  const none: TrackCorner[] = [];
  const corners = generateTrack(random, {
    bounds: [100, 100, 900, 520],
    gap: 190,
    radius: 100,
    cross: 0.15,
    tries: 16,
    playable: (corners) => {
      const p = paceOf(circuit(corners));
      return p.length > 1950 && p.length < 2700 && p.average > 390 && p.top > 555 && p.lifts >= 2;
    },
    fallback: none,
  });
  return corners === none ? 'kidney' : corners;
}

export function cellOf(c: Circuit, d: number) {
  const l = c.track.length;
  return Math.floor(((((d % l) + l) % l) / l) * CELLS) % CELLS;
}

export interface Car {
  /** Distance covered since the start. */
  d: number;
  v: number;
  /** How far the tail has slid, from 0 to 1, where the car leaves the slot. */
  slip: number;
  /** Which way the tail slides. */
  lean: number;
  gas: boolean;
  /** Steps left off the track. */
  off: number;
  /** Where the car slides while off the track. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** How boldly a computer driver takes this stretch. */
  nerve: number;
}

export interface State {
  track: Layout;
  laps: number;
  cars: Car[];
  t: number;
  winner: Seat;
  over: boolean;
}

/** Width of each lane. Fewer cars get more room. */
export const laneWidth = (n: number) => (n > 3 ? 32 : n > 2 ? 38 : 46);
/** How far right of the middle a seat's lane runs. */
export const laneOf = (seat: Seat, n: number) => (seat - (n - 1) / 2) * laneWidth(n);

export function start(track: string, laps: number, seats: number, random: Random): State {
  return {
    track: track === 'new' ? newTrack(random) : Object.hasOwn(LAYOUTS, track) ? track : 'kidney',
    laps,
    cars: Array.from({ length: seats }, () => ({
      d: 0,
      v: 0,
      slip: 0,
      lean: 0,
      gas: false,
      off: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      nerve: roundTo(random.next() * 2 - 1),
    })),
    t: 0,
    winner: -1,
    over: false,
  };
}

function deslot(car: Car, c: Circuit, lane: number) {
  const p = c.track.at(car.d, lane);
  car.x = roundTo(clampTo(p.x, 24, W - 24));
  car.y = roundTo(clampTo(p.y, 24, H - 24));
  // Thrown outward from the bend.
  car.vx = roundTo((p.dx - p.dy * car.lean * 0.5) * car.v);
  car.vy = roundTo((p.dy + p.dx * car.lean * 0.5) * car.v);
  car.v = 0;
  car.slip = 0;
  car.off = OFF;
  car.nerve = 0;
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  s.t++;
  const c = circuit(s.track);
  const goal = s.laps * c.track.length;
  const n = s.cars.length;
  for (let i = 0; i < n; i++) {
    const car = s.cars[i];
    const pad = readPad(inputs[i]);
    car.gas = pad.held || (!pad.pointing && (pad.x !== 0 || pad.y !== 0));
    if (car.off > 0) {
      const b: Body = car;
      FLOOR.fly(b, DT, { drag: 2.6 });
      if (--car.off === 0) car.vx = car.vy = 0;
      continue;
    }
    let v = car.gas
      ? approach(car.v, TOP, ACC * (1.25 - (car.v / TOP) * 0.6) * DT)
      : approach(car.v, 0, COAST * DT);
    const cell = cellOf(c, car.d);
    const limit = c.limit[cell];
    let slip = car.slip;
    if (v > limit) {
      const over = v / limit - 1;
      slip += over * 11 * DT;
      v -= over * 500 * DT;
      car.lean = c.track.at(car.d).bend > 0 ? -1 : 1;
    } else slip = Math.max(0, slip - 1.6 * DT);
    car.v = roundTo(Math.max(0, v));
    car.slip = roundTo(slip, 3);
    const d = roundTo(car.d + car.v * DT);
    if (Math.floor(d / 450) !== Math.floor(car.d / 450)) car.nerve = roundTo(random.next() * 2 - 1);
    car.d = d;
    if (car.slip >= 1) deslot(car, c, laneOf(i, n));
    if (car.d >= goal && (s.winner < 0 || car.d > s.cars[s.winner].d)) s.winner = i;
  }
  if (s.winner >= 0 || s.t >= LENGTH - 1) s.over = true;
}

/** The lap a car is on, from 1. */
export function lapOf(s: State, seat: Seat) {
  return Math.min(s.laps, Math.floor(s.cars[seat].d / circuit(s.track).track.length) + 1);
}

/** A seat's place in the race, from 1. */
export function placeOf(s: State, seat: Seat) {
  const d = s.cars[seat].d;
  return 1 + s.cars.filter((c, i) => c.d > d || (c.d === d && i < seat)).length;
}
