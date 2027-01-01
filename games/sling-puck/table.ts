import {
  type Arena,
  type Body,
  clampTo,
  court,
  drawLuck,
  leaders,
  type Point,
  type Random,
  type Result,
  roundTo,
  type SportFlow,
  type Spots,
  sportClock,
} from 'zolvery';
import { slideAll } from './slide';
import { limitPull, pullSize, readSling, type SlingHeard, slingHeard } from './sling';

export const RATE = 60;
export const W = 1000;
export const H = 560;
export const CX = W / 2;
export const MID = H / 2;
export const R = 26;
const EACH = 5;
/** Distance of each band from its end. */
export const BAND = 150;
/** How far a full pull draws a puck back. */
const DRAW = 112;
/** Half the thickness of the divider. */
export const WALL = 11;
/** Width of the gap for each setting. */
export const GAPS: Record<string, number> = { narrow: 68, classic: 80, wide: 100 };
/** Least pull that launches. */
export const LEAST = 0.18;
const SLOW = 650;
const FAST = 1750;
/** Fastest a puck may move and still be picked up. */
const CATCH = 900;
/** Seconds in a round. */
export const ROUND = 50;

export const field = court({ width: W, height: H, line: BAND });
export const clock = sportClock({ rate: RATE, ready: 0.5, pause: 2.2, longest: 300 });

const tables = new Map<number, Arena>();
/** The table for a gap of this width. */
export function tableFor(gap: number): Arena {
  let t = tables.get(gap);
  if (t) return t;
  const tip = gap / 2 + WALL;
  t = field.arena({
    radius: R,
    edges: 'none',
    cushion: 0.62,
    walls: [
      { from: [BAND, 0], to: [W - BAND, 0] },
      { from: [BAND, H], to: [W - BAND, H] },
      { from: [BAND, 0], to: [BAND, H], bounce: 0.4 },
      { from: [W - BAND, 0], to: [W - BAND, H], bounce: 0.4 },
      { from: [CX - WALL, 0], to: [CX - WALL, MID - tip], bounce: 0.55 },
      { from: [CX + WALL, 0], to: [CX + WALL, MID - tip], bounce: 0.55 },
      { from: [CX - WALL, H], to: [CX - WALL, MID + tip], bounce: 0.55 },
      { from: [CX + WALL, H], to: [CX + WALL, MID + tip], bounce: 0.55 },
    ],
    posts: [
      { at: [CX, MID - tip], r: WALL, bounce: 0.5 },
      { at: [CX, MID + tip], r: WALL, bounce: 0.5 },
    ],
  });
  tables.set(gap, t);
  return t;
}

/** One player's hand. */
export interface Hand {
  /** The puck held, or -1. */
  on: number;
  /** Where along the band the held puck is drawn from. */
  y: number;
  /** Where the held puck was taken from. */
  fx: number;
  fy: number;
  /** The pull, from -1 to 1. */
  px: number;
  py: number;
  /** Steps since this hand took hold or let go. */
  age: number;
  /** Shots this round. */
  n: number;
  /** Where the latest shot was drawn from, and how hard, for the band's shiver. */
  ly: number;
  lp: number;
  /** Chance for a computer player, drawn afresh for each shot. */
  luck: number[];
}

export interface State extends SportFlow {
  gap: number;
  p: Body[];
  hands: Hand[];
  heard: SlingHeard;
  /** Pucks on each side. */
  left: number[];
  /** How hard pucks met each other and the wood on this step, 0 to 9. */
  hit: number;
  knock: number;
  /** The side that last sent a puck through, and steps since. */
  thru: number;
  since: number;
  round: number;
}

const RACK: Point[] = [
  [250, -190],
  [250, 190],
  [380, -150],
  [380, 150],
  [300, 0],
];

const newHand = (random: Random): Hand => ({
  on: -1,
  y: MID,
  fx: 0,
  fy: 0,
  px: 0,
  py: 0,
  age: 0,
  n: 0,
  ly: MID,
  lp: 0,
  luck: drawLuck(random),
});

function rack(): Body[] {
  const p: Body[] = [];
  for (const side of [0, 1])
    for (const [d, a] of RACK) p.push({ ...field.spot(side, d, a), vx: 0, vy: 0 });
  return p;
}

export function start(goal: number, gap: number, random: Random): State {
  return {
    ...clock.start({ goal, seconds: ROUND }),
    gap,
    p: rack(),
    hands: [newHand(random), newHand(random)],
    heard: slingHeard(2),
    left: [EACH, EACH],
    hit: 0,
    knock: 0,
    thru: -1,
    since: 99,
    round: 1,
  };
}

export const speedOf = (b: Body) => Math.sqrt(b.vx * b.vx + b.vy * b.vy);
export const sideOf = (s: State, i: number) =>
  s.hands[0].on === i ? 0 : s.hands[1].on === i ? 1 : field.half(s.p[i].x);

function count(s: State): number[] {
  const out = [0, 0];
  for (let i = 0; i < s.p.length; i++) out[sideOf(s, i)]++;
  return out;
}

/** Whether `side` may pick up puck `i`. */
export function canTake(s: State, side: number, i: number) {
  const b = s.p[i];
  if (!b || s.hands[0].on === i || s.hands[1].on === i) return false;
  return field.depth(side, b.x) < CX && speedOf(b) < CATCH;
}

/** Where along the band a puck taken at `y` is drawn from. */
export const anchorFor = (y: number) => roundTo(MID + clampTo((y - MID) * 0.8, -190, 190), 1);

/** Where a puck drawn by `pull` from `y` on `side`'s band sits. */
export function drawn(side: number, y: number, pull: Point): Point {
  return [field.at(side, BAND + R) + pull[0] * DRAW, clampTo(y + pull[1] * DRAW, R, H - R)];
}

/** Where a shot drawn by `pull` crosses the divider. */
export function crossing(side: number, y: number, pull: Point) {
  const [x0, y0] = drawn(side, y, pull);
  if (!pull[0]) return y0;
  return y0 + (pull[1] * (CX - x0)) / pull[0];
}

/** The pull that sends a puck drawn at `y` across the divider at `to`. */
export function aimAt(side: number, y: number, to: number, power: number): Point {
  let pull: Point = [-field.way(side) * power, 0];
  for (let k = 0; k < 4; k++) {
    const [x0, y0] = drawn(side, y, pull);
    const dx = x0 - CX;
    const dy = y0 - to;
    const l = Math.sqrt(dx * dx + dy * dy);
    pull = limitPull(field.way(side), [(dx / l) * power, (dy / l) * power]);
  }
  return pull;
}

const launchSpeed = (power: number) => SLOW + (FAST - SLOW) * clampTo(power, 0, 1);

function take(s: State, side: number, i: number) {
  const h = s.hands[side];
  if (h.on >= 0 || !canTake(s, side, i)) return false;
  const b = s.p[i];
  h.on = i;
  h.fx = roundTo(b.x, 1);
  h.fy = roundTo(b.y, 1);
  h.y = anchorFor(b.y);
  h.px = h.py = 0;
  h.age = 0;
  h.lp = 0;
  b.vx = b.vy = 0;
  return true;
}

function hold(s: State, side: number, pull: Point) {
  const h = s.hands[side];
  const q = limitPull(field.way(side), pull);
  h.px = roundTo(q[0], 3);
  h.py = roundTo(q[1], 3);
  const [x, y] = drawn(side, h.y, q);
  const b = s.p[h.on];
  b.x = roundTo(x);
  b.y = roundTo(y);
}

function letGo(h: Hand, random: Random) {
  h.on = -1;
  h.px = h.py = 0;
  h.age = 0;
  h.luck = drawLuck(random);
}

const spotsOf = (s: State, skip: number): Spots =>
  s.p.map((b, i) => (i === skip || s.hands[0].on === i || s.hands[1].on === i ? null : [b.x, b.y]));

/** Puts a held puck back where it was taken. */
function drop(s: State, side: number, random: Random) {
  const h = s.hands[side];
  if (h.on < 0) return;
  const b = s.p[h.on];
  const home = field.at(side, clampTo(field.depth(side, h.fx), BAND + R + 1, CX - WALL - R - 1));
  const [x, y] = tableFor(s.gap).place(
    spotsOf(s, h.on),
    [home, clampTo(h.fy, R + 1, H - R - 1)],
    h.on,
  );
  const d = field.depth(side, x);
  const ok = d < CX - R && d >= BAND + R - 0.5;
  b.x = ok ? x : home;
  b.y = ok ? y : h.fy;
  letGo(h, random);
}

/** Where a shot drawn by `pull` leaves the band, on the line it was drawn along. */
export function launch(side: number, y: number, pull: Point): Point {
  const [x, y0] = drawn(side, y, pull);
  const ahead = (BAND + R - field.depth(side, x)) / Math.abs(pull[0]);
  return [roundTo(x - pull[0] * ahead), roundTo(clampTo(y0 - pull[1] * ahead, R, H - R))];
}

function fire(s: State, side: number, pull: Point, random: Random) {
  const h = s.hands[side];
  const q = limitPull(field.way(side), pull);
  const power = pullSize(q);
  if (power < LEAST) return drop(s, side, random);
  const b = s.p[h.on];
  [b.x, b.y] = launch(side, h.y, q);
  const v = launchSpeed(power) / power;
  b.vx = roundTo(-q[0] * v, 1);
  b.vy = roundTo(-q[1] * v, 1);
  // Whatever lies in the way is shoved aside.
  for (let j = 0; j < s.p.length; j++) {
    const c = s.p[j];
    if (j === h.on || s.hands[1 - side].on === j) continue;
    const dx = c.x - b.x;
    const dy = c.y - b.y;
    if (dx * dx + dy * dy >= 4 * R * R) continue;
    const off = dy >= 0 ? 1 : -1;
    const room = Math.sqrt(Math.max(0, 4 * R * R - dx * dx)) + 0.5;
    let ny = b.y + off * room;
    if (ny < R || ny > H - R) ny = b.y - off * room;
    c.y = roundTo(ny);
    c.vy = roundTo((ny > b.y ? 1 : -1) * 200, 1);
  }
  h.ly = h.y;
  h.lp = roundTo(power);
  h.n++;
  letGo(h, random);
}

function act(s: State, side: number, input: unknown, live: boolean, random: Random) {
  const r = readSling(input, s.heard, side);
  if (!live) return;
  const h = s.hands[side];
  if (r.fire) {
    if (h.on >= 0 && h.on !== r.fire.puck) drop(s, side, random);
    // A quick shot may arrive together with its grip.
    if (h.on === r.fire.puck || take(s, side, r.fire.puck)) fire(s, side, r.fire.pull, random);
  }
  if (r.took >= 0) {
    if (h.on >= 0 && h.on !== r.took) drop(s, side, random);
    take(s, side, r.took);
  }
  if (h.on < 0) return;
  if (r.held) hold(s, side, r.pull);
  else drop(s, side, random);
}

const level = (v: number) => (v < 120 ? 0 : Math.min(9, Math.ceil(v / 180)));

/** Keeps a puck inside the table after being pushed. */
function contain(s: State, b: Body) {
  b.x = clampTo(b.x, BAND + R, W - BAND - R);
  b.y = clampTo(b.y, R, H - R);
  const dx = b.x - CX;
  if (Math.abs(dx) >= WALL + R) return;
  const tip = s.gap / 2 + WALL;
  const ty = b.y < MID ? Math.min(b.y, MID - tip) : Math.max(b.y, MID + tip);
  const dy = b.y - ty;
  const d = Math.sqrt(dx * dx + dy * dy);
  const least = WALL + R;
  if (d >= least - 0.01) return;
  if (d < 1e-6) {
    b.x = CX + least;
    return;
  }
  b.x = roundTo(CX + (dx / d) * least);
  b.y = roundTo(ty + (dy / d) * least);
}

function move(s: State) {
  const skip = [s.hands[0].on, s.hands[1].on];
  const was = s.p.map((b) => field.half(b.x));
  let hit = 0;
  let knock = 0;
  slideAll(
    tableFor(s.gap),
    s.p,
    1 / RATE,
    {
      bounce: 0.88,
      drag: 0.9,
      rub: 260,
      hit: (v) => {
        hit = Math.max(hit, v);
      },
      knock: (v, bump) => {
        // The bands give softly.
        if (bump.kind === 'wall' && (bump.index === 2 || bump.index === 3)) return;
        knock = Math.max(knock, v);
      },
    },
    skip,
    s.t % 2 === 1,
  );
  s.hit = level(hit);
  s.knock = level(knock);
  for (let i = 0; i < s.p.length; i++) {
    if (skip.includes(i)) continue;
    const b = s.p[i];
    contain(s, b);
    // Nothing rests in the gap.
    const off = b.x - CX;
    if (Math.abs(off) < WALL + R && speedOf(b) < 90) {
      const way = off < 0 ? -1 : 1;
      b.vx = way * 160;
    }
    if (field.half(b.x) !== was[i]) {
      s.thru = was[i];
      s.since = 0;
    }
  }
}

/** Whether a puck still straddles the middle, so the round isn't settled. */
const unsettled = (s: State, side: number) =>
  s.p.some(
    (b, i) => sideOf(s, i) !== side && Math.abs(b.x - CX) < R * 0.6 && s.hands[1 - side].on !== i,
  );

function finish(s: State, side: number, call: string, random: Random) {
  drop(s, 0, random);
  drop(s, 1, random);
  if (side < 0) return clock.pause(s, 'tie', -1);
  // The clock times one round, so running out doesn't end the match.
  s.clock = Math.max(1, s.clock);
  clock.score(s, side, 1, call);
  if (call === 'time') s.clock = 0;
}

export function step(s: State, inputs: unknown[], random: Random) {
  const phase = clock.tick(s, true);
  if (phase === 'over') return;
  if (s.since < 99) s.since++;
  for (let side = 0; side < 2; side++) {
    const h = s.hands[side];
    if (h.age < 999) h.age++;
    act(s, side, inputs[side], phase === 'play', random);
  }
  if (phase === 'restart') {
    s.p = rack();
    s.hands = [newHand(random), newHand(random)];
    s.left = [EACH, EACH];
    s.thru = -1;
    s.since = 99;
    s.hit = s.knock = 0;
    s.round++;
    s.clock = clock.steps(ROUND);
    clock.ready(s, 1);
    clock.say(s, 'round', -1, 1);
    return;
  }
  if (phase === 'ready') return;
  move(s);
  s.left = count(s);
  if (phase !== 'play') return;
  for (const side of [0, 1])
    if (s.left[side] === 0 && !unsettled(s, side)) return finish(s, side, 'clear', random);
  if (s.clock === 0) {
    const [a, b] = s.left;
    finish(s, a === b ? -1 : a < b ? 0 : 1, 'time', random);
  }
}

export function end(s: State): Result | null {
  if (!s.over) return null;
  if (s.scores[0] !== s.scores[1]) return { winners: leaders(s.scores) };
  // Out of time with rounds level: fewer pucks left decides.
  return { winners: leaders(s.left.map((n) => -n)) };
}
