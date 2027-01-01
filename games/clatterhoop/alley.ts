// The alley seen from above: a lane, a ramp, and a sloped board of rings.
// x grows right and y grows toward the player.
import {
  type AirBody,
  type Arena,
  arcs,
  arena,
  type Body,
  clampTo,
  gapToLine,
  type Hole,
  inPolygon,
  outlineWalls,
  type Point,
  type Shot,
  toShot,
  type Wall,
} from 'zolvery';

export const W = 440;
/** Where the board of rings ends. */
export const FOOT = 452;
/** Where the ramp throws the ball. */
export const LIP = 474;
/** Where the ball waits. */
export const START = 710;
export const R = 13;
/** How far the lane's rails stand in from the sides of the board. */
export const RAIL = 100;
/** Widest lean of a roll, as sideways travel per unit forward. */
export const LEAN = 0.36;

export interface Ring {
  points: number;
  at: Point;
  r: number;
  /** The rim, as drawn and collided with. */
  rim: Point[];
  closed: boolean;
  hole: Point;
}

// One twenty-fourth of a turn, so rules need no trigonometry.
const C = 0.9659258262890683;
const S = 0.25881904510252074;
const TURN: Point[] = [[0, 1]];
for (let i = 1; i < 24; i++) {
  const [x, y] = TURN[i - 1];
  TURN.push([x * C - y * S, x * S + y * C]);
}

/** Points around a circle, `k` steps of 15 degrees from the bottom, toward the left for positive steps. */
const around = ([cx, cy]: Point, r: number, from: number, to: number): Point[] => {
  const out: Point[] = [];
  for (let k = from; k <= to; k++) {
    const [x, y] = TURN[((k % 24) + 24) % 24];
    out.push([cx + x * r, cy + y * r]);
  }
  return out;
};

const cup = (points: number, at: Point, r: number): Ring => ({
  points,
  at,
  r,
  rim: around(at, r, 0, 23),
  closed: true,
  hole: [at[0], at[1] + r - R - 3],
});

/** A rim slung under an inner ring, its sides running straight up to meet it. */
const cradle = (points: number, at: Point, r: number, reach: number, inner?: Ring): Ring => {
  const rim = around(at, r, -reach, reach);
  if (inner) {
    rim.unshift(around(inner.at, inner.r, -reach, -reach)[0]);
    rim.push(around(inner.at, inner.r, reach, reach)[0]);
  }
  return { points, at, r, rim, closed: false, hole: [at[0], at[1] + r - R - 4] };
};

const fifty = cup(50, [220, 146], 34);
const forty = cradle(40, [220, 186], 78, 8, fifty);
/** Every scoring ring, innermost first. The floor below them pays 10. */
export const RINGS: Ring[] = [
  cup(100, [54, 64], 28),
  cup(100, [W - 54, 64], 28),
  fifty,
  forty,
  cradle(30, [220, 214], 126, 8, forty),
  cradle(20, [220, 232], 176, 8),
];
export const FLOOR = 10;
export const FLOOR_HOLE: Point = [220, FOOT - R - 4];
/** The sloped floor that gathers strays. */
export const GUTTER: Point[] = [
  [0, FOOT - 52],
  [190, FOOT],
  [250, FOOT],
  [W, FOOT - 52],
];

export const worth = (ring: number) => (ring < 0 ? FLOOR : RINGS[ring].points);
export const holeOf = (ring: number): Point => (ring < 0 ? FLOOR_HOLE : RINGS[ring].hole);

const walls: Wall[] = [];
for (const g of RINGS) walls.push(...outlineWalls(g.rim, g.closed));
walls.push(...outlineWalls(GUTTER, false, 0.2));
const holes: Hole[] = [...RINGS.map((g) => ({ at: g.hole, r: 9 })), { at: FLOOR_HOLE, r: 12 }];

const BOARD: Arena = arena({
  width: W,
  height: FOOT + 20,
  radius: R,
  cushion: 0.2,
  walls,
  holes,
});
const LANE: Arena = arena({
  width: W,
  height: START + 100,
  radius: R,
  cushion: 0.3,
  walls: [
    ...outlineWalls(
      [
        [RAIL, LIP - 40],
        [RAIL, START + 100],
      ],
      false,
    ),
    ...outlineWalls(
      [
        [W - RAIL, LIP - 40],
        [W - RAIL, START + 100],
      ],
      false,
    ),
  ],
});
const RATE = 60;
const AIR = arcs({ gravity: 1500, rate: RATE });

/** The ring a ball resting at (x, y) lies in, or -1. */
export function ringAt(x: number, y: number): number {
  return RINGS.findIndex((g) => inPolygon(g.rim, x, y));
}

// How far past the lip the weakest and strongest rolls carry.
const NEAR = 30;
const FAR = 462;

/** Lean of a shot, kept inside the lane's reach. */
export const leanOf = (s: Shot) => (s.y < 0 ? clampTo(s.x / -s.y, -LEAN, LEAN) : 0);
const carry = (power: number) => NEAR + ((FAR - NEAR) * power) / 1000;

/** The straight roll that comes down at (x, y), before any skip. */
export function aimFor(x: number, y: number): Shot {
  const lean = (x - W / 2) / (START - y);
  const far = (LIP - y) * Math.sqrt(1 + lean * lean);
  return toShot(lean, -1, (far - NEAR) / (FAR - NEAR));
}

export interface Flight {
  /** Index into RINGS, or -1 for the floor. */
  ring: number;
  points: number;
  time: number;
  /** When the ball left the ramp and when it came down. */
  lift: number;
  land: number;
  /** Where it came down. */
  at: Point;
  /** t, x, y, z in turn. */
  track: number[];
  /** t and force in turn for each knock. */
  knocks: number[];
}

/** The nearest point on any rim to (x, y), and how far it is. */
function nearest(x: number, y: number) {
  let d = Infinity;
  let nx = 0;
  let ny = 0;
  const p = { x, y };
  for (const w of walls) {
    const g = gapToLine(p, { x: w.from[0], y: w.from[1] }, { x: w.to[0], y: w.to[1] });
    if (g >= d) continue;
    d = g;
    const dx = w.to[0] - w.from[0];
    const dy = w.to[1] - w.from[1];
    const u = clampTo(((x - w.from[0]) * dx + (y - w.from[1]) * dy) / (dx * dx + dy * dy), 0, 1);
    nx = w.from[0] + dx * u;
    ny = w.from[1] + dy * u;
  }
  return { d, nx, ny };
}

/**
 * Moves a ball that came down on a rim to the side its center was on.
 * Returns whether it clipped a rim.
 */
function settle(b: Body): boolean {
  const first = nearest(b.x, b.y);
  if (first.d >= R + 0.5) return false;
  const ring = ringAt(b.x, b.y);
  const [hx, hy] = holeOf(ring);
  let x = b.x;
  let y = b.y;
  for (let i = 0; i < 60; i++) {
    const n = nearest(x, y);
    if (n.d >= R + 0.5) break;
    let dx = x - n.nx;
    let dy = y - n.ny;
    if (i >= 4 || n.d < 0.01) {
      // Wedged, so slide on toward the hole on this side.
      dx = hx - x;
      dy = hy - y;
    }
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    const by = i < 4 ? R + 1 - n.d : 4;
    x = clampTo(x + (dx / l) * by, R + 0.5, W - R - 0.5);
    y = Math.max(R + 0.5, y + (dy / l) * by);
  }
  const dx = x - b.x;
  const dy = y - b.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  b.vx = (dx / d) * 80;
  b.vy = (dy / d) * 80;
  b.x = x;
  b.y = y;
  return true;
}

export function fly(shot: Shot, record = false): Flight {
  const lean = leanOf(shot);
  const p = shot.power / 1000;
  const l = Math.sqrt(1 + lean * lean);
  const ux = lean / l;
  const uy = -1 / l;
  const track: number[] = [];
  const knocks: number[] = [];
  const dt = 1 / RATE;
  let t = 0;
  const mark = (x: number, y: number, z = 0) => {
    if (record) track.push(t, x, y, z);
  };

  // Up the lane, slowing a little on the slope.
  const speed = 620 + 520 * p;
  const b: Body = { x: W / 2, y: START, vx: ux * speed, vy: uy * speed };
  mark(b.x, b.y);
  let way = ux;
  for (let i = 0; i < 120; i++) {
    const before = b.vx;
    const left = (LIP - b.y) / b.vy;
    LANE.fly(b, Math.min(dt, left));
    if (b.vx * before < 0) {
      way = -way;
      knocks.push(t, 0.5);
    }
    t += Math.min(dt, left);
    if (left <= dt) break;
    b.vx *= 0.996;
    b.vy *= 0.996;
    mark(b.x, b.y);
  }
  b.y = LIP;
  mark(b.x, b.y);
  const lift = t;

  // Off the ramp. A hard roll meets the back wall in the air.
  const far = carry(shot.power);
  let tx = b.x + way * far;
  let ty = b.y + uy * far;
  let back = false;
  const roof = R + 4;
  if (ty < roof) {
    const over = roof - ty;
    ty = roof + over * 0.4;
    back = true;
  }
  const lo = R + 2;
  const hi = W - R - 2;
  if (tx < lo) tx = lo + (lo - tx) * 0.3;
  if (tx > hi) tx = hi - (tx - hi) * 0.3;
  tx = clampTo(tx, lo, hi);

  const air: AirBody = { x: b.x, y: b.y, z: 0, vx: 0, vy: 0, vz: 0 };
  const hang = AIR.lob(air, tx, ty, { time: 0.34 + 0.26 * p });
  if (record) {
    for (let i = 0; i < 90; i++) {
      const down = AIR.step(air);
      t += dt;
      mark(air.x, air.y, air.z);
      if (down) break;
    }
  } else t += hang;
  const land = t;
  if (back) knocks.push(land - hang * 0.2, 0.9);

  // Down on the board, carrying a little of the roll.
  const keep = back ? -120 : 70 + 80 * p;
  const body: Body = { x: tx, y: ty, vx: way * keep * (back ? 0 : 1), vy: uy * keep };
  if (settle(body)) knocks.push(land, 0.8);
  // Nothing balances dead center on a rim.
  if (Math.abs(body.vx) < 20) body.vx = body.x < W / 2 ? -24 : 24;
  mark(body.x, body.y);

  let last = -1;
  const d = BOARD.drop([body.x, body.y], {
    gravity: 2200,
    speed: [body.vx, body.vy],
    drag: 0.7,
    fastest: 900,
    until: 4,
    knock: record
      ? (o, k) => {
          const into = -(o.vx * k.normal[0] + o.vy * k.normal[1]);
          if (into > 120 && k.t - last > 0.1) {
            last = k.t;
            knocks.push(land + k.t, Math.min(1, into / 500));
          }
          return false;
        }
      : undefined,
  });
  if (record)
    for (let i = 3; i < d.track.length; i += 3)
      track.push(land + d.track[i], d.track[i + 1], d.track[i + 2], 0);
  const ring = d.end === 'hole' ? (d.hole < RINGS.length ? d.hole : -1) : ringAt(d.at[0], d.at[1]);
  return {
    ring,
    points: worth(ring),
    time: land + d.time,
    lift,
    land,
    at: [tx, ty],
    track,
    knocks,
  };
}
