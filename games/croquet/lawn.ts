// The lawn and the rules of Croquet. Ball n belongs to seat n. Every hoop is
// run along x, the long way of the lawn.
import {
  type Arena,
  type ArenaMap,
  type Body,
  checkShot,
  clampTo,
  court,
  gapBetween,
  gapToLine,
  leaders,
  type Point,
  type Post,
  type Random,
  type Replays,
  type Result,
  type Roll,
  refuse,
  remember,
  replays,
  rollTerrain,
  roundTo,
  type Shot,
  type ShotPlay,
  type SlopeField,
  type SportSpot,
  type Spots,
  slopeField,
  sweep,
} from 'zolvery';
import { makeGarden, ROW, slopesOf, terrainOf } from './garden';
import { CLASSIC, type CourseId, type Garden, H, LENGTHS, W } from './plan';

export { type CourseId, H, W };
export const R = 17;
/** Radius of a hoop's leg, and how far each leg stands from the middle. */
export const LEG = 5;
export const HALF = 29;
export const STAKE_R = 10;
/** How far inside the edge a ball is brought back. */
export const INSET = 52;
const TOUCH = 2 * R + 0.4;

export const FIELD = court({ width: W, height: H });

export interface Hoop {
  x: number;
  y: number;
  /** 1 runs toward the far end, -1 back toward the start. */
  way: number;
}

export interface Course {
  /** Every hoop standing on the lawn. */
  hoops: Hoop[];
  /** The order they are run in, each with its own direction. */
  route: Hoop[];
  stake: Point;
  /** Rounds after which the leader wins. */
  rounds: number;
  /** Where the first ball starts. */
  tee: Point;
  lawn: Arena;
  /** The same lawn for a stroke that sends the other ball off alone. */
  knock: Arena;
  /** Obstacles and slopes of a garden course. */
  garden?: { map: ArenaMap; slopes: SlopeField };
}

const spot = (p: Point): SportSpot => ({ x: p[0], y: p[1] });
const point = (s: SportSpot): Point => [s.x, s.y];
export const dist = (a: Point, b: Point) => gapBetween(spot(a), spot(b));

const BOUNCE = { hedge: 0.3, tree: 0.4, rock: 0.6, wall: 0.7 };

function make(hoops: Hoop[], route: Hoop[], rounds: number, g?: Garden): Course {
  const stake: Point = g ? g.stake : [FIELD.cx, FIELD.mid];
  const posts: Post[] = [{ at: stake, r: STAKE_R, bounce: 0.4 }];
  for (const h of hoops)
    for (const k of [-1, 1]) posts.push({ at: [h.x, h.y + k * HALF], r: LEG, bounce: 0.45 });
  const feel = { radius: R, reach: 1500, glide: 3.2, cushion: 0.15, posts };
  const first = route[0];
  const plan = { hoops, route, stake, rounds, tee: [first.x - 150 * first.way, first.y] as Point };
  if (!g)
    return {
      ...plan,
      lawn: FIELD.arena({ ...feel, bounce: 0.85 }),
      knock: FIELD.arena({ ...feel, bounce: 1 }),
    };
  const map = terrainOf(g);
  const slopes = slopeField(slopesOf(g));
  const t = rollTerrain(map, { bounce: BOUNCE });
  const rough = { ...feel, walls: t.walls, posts: [...posts, ...t.posts], zones: slopes.zones };
  let knock: Arena | null = null;
  return {
    ...plan,
    lawn: FIELD.arena({ ...rough, bounce: 0.85 }),
    get knock() {
      knock ??= FIELD.arena({ ...rough, bounce: 1 });
      return knock;
    },
    garden: { map, slopes },
  };
}

const back = (h: Hoop): Hoop => ({ ...h, way: -h.way });
// The classic six-hoop setting, run so that no hoop lines up the next.
const LAP: Hoop[] = CLASSIC.map(([x, y], i) => ({
  x,
  y,
  way: i === 2 || i === 3 || i === 4 ? -1 : 1,
}));
const SHORT = [LAP[0], LAP[1], LAP[2], LAP[5]];

export const COURSES: Record<CourseId, Course> = {
  short: make(SHORT, SHORT, LENGTHS.short.rounds),
  full: make(LAP, LAP, LENGTHS.full.rounds),
  long: make(LAP, [...LAP, ...LAP.map(back)], LENGTHS.long.rounds),
};

export const goalOf = (c: Course) => c.route.length + 1;

/** How a stroke from beside another ball is played. */
export type Kind = 'roll' | 'knock' | 'slip';
export const KINDS: Kind[] = ['roll', 'knock', 'slip'];

export interface Stroke extends Shot {
  kind?: Kind;
}

/** A point scored during a stroke. */
export interface Scored {
  ball: number;
  /** The point reached, counted from 1. */
  n: number;
  t: number;
}

export interface Play extends ShotPlay {
  body: number;
  /** Points of each ball before the stroke. */
  scores: number[];
  scored: Scored[];
  /** The ball hit for extra shots, or -1. */
  hit: number;
  /** The ball this stroke was played from beside, or -1. */
  beside: number;
  kind?: Kind;
  /** Shots left in the turn before the stroke. */
  had: number;
  /** Shots left in the turn afterwards. */
  left: number;
  round: number;
}

export interface State {
  course: CourseId;
  /** The layout of a garden course. Left out on the classic lawn. */
  garden?: Garden;
  spots: Spots;
  /** Points each ball has made. */
  scores: number[];
  /** The seat playing. */
  turn: number;
  /** Shots left in this turn, counting the next. */
  left: number;
  /** Balls already hit for extra shots this turn. */
  used: number[];
  /** The ball the next stroke is played from beside, or -1. */
  beside: number;
  round: number;
  /** Strokes played in this turn. */
  run: number;
  over: boolean;
  winners: number[];
  replays: Replays<Play>;
}

/** Most strokes in one turn, however many are earned. */
export const LONGEST_RUN = 5;

const GROWN = new Map<string, Course>();
const KNOWN = new WeakMap<Garden, Course>();

export function courseOf(s: { course: CourseId; garden?: Garden }): Course {
  const g = s.garden;
  if (!g) return COURSES[s.course];
  let c = KNOWN.get(g);
  if (c) return c;
  const key = s.course + JSON.stringify(g);
  c = GROWN.get(key);
  if (!c) {
    const hoops = g.hoops.map(([x, y, way]) => ({ x, y, way }));
    const route = s.course === 'long' ? [...hoops, ...hoops.map(back)] : hoops;
    c = make(hoops, route, LENGTHS[s.course].garden, g);
    if (GROWN.size >= 6) GROWN.clear();
    GROWN.set(key, c);
  }
  KNOWN.set(g, c);
  return c;
}

export function start(course: CourseId, seats: number, random?: Random, garden = false): State {
  const grown =
    garden && random
      ? makeGarden(course === 'short' ? 4 : 6, random, course === 'long')
      : undefined;
  const c = courseOf({ course, garden: grown });
  const count = seats;
  let order = Array.from({ length: count }, (_, i) => i);
  if (random) order = random.shuffle(order);
  const spots: Spots = order.map((k) => [c.tee[0], c.tee[1] + (k - (count - 1) / 2) * ROW]);
  return {
    course,
    ...(grown ? { garden: grown } : {}),
    spots,
    scores: spots.map(() => 0),
    turn: 0,
    left: 1,
    used: [],
    beside: -1,
    round: 1,
    run: 0,
    over: false,
    winners: [],
    replays: replays(),
  };
}

/** Where a ball with `score` points is headed. */
export function targetOf(c: Course, score: number): Point {
  const h = c.route[score];
  return h ? [h.x, h.y] : c.stake;
}

/** A good place to run hoop `h` from. */
export const frontOf = (h: Hoop, d = 110): Point => [h.x - h.way * d, h.y];

export const groundFor = (c: Course, kind?: Kind) => (kind === 'knock' ? c.knock : c.lawn);

/** The spin that carries a ball on beside the one it strikes. */
const ROLL_SPIN = 80;

function unit(x: number, y: number): Point {
  const l = Math.sqrt(x * x + y * y) || 1;
  return [x / l, y / l];
}

/** Unit directions around a circle, found by halving arcs. */
const RING: Point[] = (() => {
  let ring: Point[] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  for (let k = 0; k < 3; k++) {
    const next: Point[] = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      next.push(a, unit(a[0] + b[0], a[1] + b[1]));
    });
    ring = next;
  }
  return ring;
})();

const beside = (o: Point, u: Point): Point => [
  roundTo(o[0] + u[0] * TOUCH),
  roundTo(o[1] + u[1] * TOUCH),
];

/** The free place touching ball `o` nearest direction `u`. */
export function touching(
  c: Course,
  spots: readonly (Point | null)[],
  me: number,
  o: number,
  u: Point,
): Point {
  const at = spots[o]!;
  const want = beside(at, u);
  if (c.lawn.free(spots, want, me)) return want;
  let best: Point | null = null;
  let top = -2;
  for (const v of RING) {
    const d = v[0] * u[0] + v[1] * u[1];
    if (d <= top) continue;
    const p = beside(at, v);
    if (c.lawn.free(spots, p, me)) {
      best = p;
      top = d;
    }
  }
  return best ?? c.lawn.place(spots, want, me);
}

export interface Ready {
  ball: number;
  from: Spots;
  shot: Shot;
  kind?: Kind;
  ground: Arena;
}

/** Sets up a stroke. Beside another ball, the striker swings round to suit the aim. */
export function ready(s: State, shot: Shot, kind: Kind = 'roll'): Ready {
  const ball = s.turn;
  const c = courseOf(s);
  const clean: Shot = { x: shot.x, y: shot.y, power: shot.power };
  if (s.beside < 0) return { ball, from: s.spots, shot: clean, ground: c.lawn };
  const u = unit(shot.x, shot.y);
  const from = s.spots.slice();
  from[ball] = touching(c, from, ball, s.beside, kind === 'slip' ? u : [-u[0], -u[1]]);
  if (kind === 'roll') clean.spin = ROLL_SPIN;
  return { ball, from, shot: clean, kind, ground: groundFor(c, kind) };
}

export function readStroke(s: State, args: unknown): Ready {
  const shot = checkShot(args);
  const { kind } = args as Stroke;
  if (kind !== undefined) {
    if (!KINDS.includes(kind)) refuse('Choose how to play that shot');
    if (s.beside < 0) refuse('Hit another ball first');
  }
  return ready(s, shot, kind);
}

/** Whether moving from a to b runs hoop h. */
function runs(h: Hoop, x0: number, y0: number, x1: number, y1: number) {
  if ((x1 - x0) * h.way <= 0 || (h.x - x0) * h.way < 0 || (h.x - x1) * h.way > 0) return false;
  const b: Body = { x: x0, y: y0, vx: x1 - x0, vy: y1 - y0 };
  const look = sweep(b, 1);
  look.cross(h.x, h.way, h.y - HALF, h.y + HALF, 0);
  return look.found() !== null;
}

const meetsStake = (c: Course, x0: number, y0: number, x1: number, y1: number, slack = 1.5) =>
  gapToLine(spot(c.stake), { x: x0, y: y0 }, { x: x1, y: y1 }) <= R + STAKE_R + slack;

/** Plays a stroke out and finds every point scored on the way. */
export function rollout(c: Course, r: Ready, before: readonly number[]) {
  const scores = before.slice();
  const scored: Scored[] = [];
  const n = c.route.length;
  const me = r.ball;
  const gain = (i: number, t: number) => {
    scores[i]++;
    scored.push({ ball: i, n: scores[i], t: roundTo(t) });
  };
  const bent = !!c.garden;
  let roll = r.ground.roll(r.from, me, r.shot, bent ? { record: true } : undefined);
  const a = r.from[me]!;
  const b = roll.spots[me]!;
  if (
    !bent &&
    !roll.hits.length &&
    !(scores[me] >= n - 1 && meetsStake(c, a[0], a[1], b[0], b[1]))
  ) {
    while (scores[me] < n && runs(c.route[scores[me]], a[0], a[1], b[0], b[1])) {
      const share = (c.route[scores[me]].x - a[0]) / (b[0] - a[0]);
      gain(me, roll.time * share * 0.6);
    }
    return { roll, scores, scored };
  }
  if (!bent) {
    const cost = roll.cost;
    roll = r.ground.roll(r.from, me, r.shot, { record: true });
    roll.cost += cost;
  }
  const { frames, rate } = roll.track!;
  for (let i = 0; i < r.from.length; i++) {
    const p = r.from[i];
    const q = roll.spots[i];
    if (!p || !q) continue;
    if (i !== me && p[0] === q[0] && p[1] === q[1]) continue;
    const knocks = roll.hits.filter((h) => h.body === i && h.other < 0);
    let k = 0;
    for (let f = 1; f < frames.length && scores[i] <= n; f++) {
      const f0 = frames[f - 1];
      const f1 = frames[f];
      const x0 = f0[i * 2];
      const y0 = f0[i * 2 + 1];
      const x1 = f1[i * 2];
      const y1 = f1[i * 2 + 1];
      const t = f / rate;
      let bumped = false;
      while (k < knocks.length && knocks[k].t <= t + 1e-6) {
        bumped = true;
        k++;
      }
      if (x0 === x1 && y0 === y1) continue;
      while (scores[i] <= n) {
        const made =
          scores[i] < n
            ? runs(c.route[scores[i]], x0, y0, x1, y1)
            : meetsStake(
                c,
                x0,
                y0,
                x1,
                y1,
                bumped ? 4 + Math.abs(x1 - x0) + Math.abs(y1 - y0) : 1.5,
              );
        if (!made) break;
        gain(i, t);
      }
    }
  }
  scored.sort((p, q) => p.t - q.t || p.ball - q.ball);
  return { roll, scores, scored };
}

/** Brings a ball in from the edge. */
function inward(c: Course, spots: Spots, i: number) {
  const was = spots[i]!;
  const p = spot(was);
  FIELD.fence(p, INSET);
  if (p.x !== was[0] || p.y !== was[1]) {
    const to = c.garden ? c.garden.map.stand(p.x, p.y, R + 1) : p;
    spots[i] = c.lawn.place(spots, point(to), i);
  }
}

export interface Outcome {
  roll: Roll;
  spots: Spots;
  scores: number[];
  scored: Scored[];
  hit: number;
  left: number;
  used: number[];
  /** The ball that finished, or -1. */
  home: number;
}

/** What a stroke does, without changing state. */
export function judge(s: State, r: Ready): Outcome {
  const c = courseOf(s);
  const me = r.ball;
  const { roll, scores, scored } = rollout(c, r, s.scores);
  const goal = goalOf(c);
  const spots = roll.spots.slice();
  const end = scored.find((p) => p.n >= goal);
  if (end) {
    // The first ball home ends the game there.
    const kept = scored.slice(0, scored.indexOf(end) + 1);
    const final = s.scores.slice();
    for (const p of kept) final[p.ball] = p.n;
    return { roll, spots, scores: final, scored: kept, hit: -1, left: 0, used: [], home: end.ball };
  }
  for (let i = 0; i < spots.length; i++) inward(c, spots, i);
  let left = s.left - 1;
  let used = s.used;
  let hit = -1;
  if (s.run + 1 >= LONGEST_RUN) left = 0;
  else {
    // The first ball struck counts, apart from the one this stroke began beside.
    let first = -1;
    for (const h of roll.hits) {
      if (h.other < 0 || (h.body !== me && h.other !== me)) continue;
      const o = h.body === me ? h.other : h.body;
      if (o === s.beside) continue;
      first = o;
      break;
    }
    for (const p of scored) if (p.ball === me) left++;
    if (first >= 0 && !used.includes(first)) {
      hit = first;
      used = [...used, first];
      left = Math.max(left, 2);
    }
    left = Math.min(left, LONGEST_RUN - s.run - 1);
  }
  if (hit >= 0) {
    const o = spots[hit]!;
    const to = targetOf(c, scores[me]);
    spots[me] = touching(c, spots, me, hit, unit(o[0] - to[0], o[1] - to[1]));
  }
  return { roll, spots, scores, scored, hit, left, used, home: -1 };
}

export function strike(s: State, args: unknown) {
  const r = readStroke(s, args);
  const o = judge(s, r);
  const c = courseOf(s);
  const entry: Play = {
    seat: s.turn,
    body: r.ball,
    from: r.from.slice(),
    shot: r.shot,
    scores: s.scores.slice(),
    scored: o.scored,
    hit: o.hit,
    beside: s.beside,
    had: s.left,
    left: o.left,
    round: s.round,
  };
  if (r.kind) entry.kind = r.kind;
  remember(s.replays, entry, 12);
  s.spots = o.spots;
  s.scores = o.scores;
  s.run++;
  if (o.home >= 0) {
    s.over = true;
    s.winners = [o.home];
    s.beside = -1;
    s.left = 0;
    return;
  }
  if (o.left > 0) {
    s.left = o.left;
    s.used = o.used;
    s.beside = o.hit;
    return;
  }
  s.left = 1;
  s.used = [];
  s.beside = -1;
  s.run = 0;
  if (s.turn === s.spots.length - 1) {
    if (s.round >= c.rounds) {
      s.over = true;
      s.winners = leaders(s.scores);
      return;
    }
    s.round++;
  }
  s.turn = (s.turn + 1) % s.spots.length;
}

export const outcome = (s: State): Result | null => (s.over ? { winners: s.winners } : null);

export const inside = (p: Point, m = INSET): Point => [
  clampTo(p[0], m, W - m),
  clampTo(p[1], m, H - m),
];
