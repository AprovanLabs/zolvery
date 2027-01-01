// One run of pinball, a step at a time.
import type { Body, Bump, FlySetup, Point, Random } from 'zolvery';
import { type Flipper, near, SWING, surface, sweep, type Touch, touch, upper } from './flipper';
import {
  BUMPER,
  FLIPPERS,
  H,
  MID,
  makePlan,
  type Plan,
  R,
  SERVES,
  SLINGS,
  type Table,
  tableOf,
  W,
} from './table';

export const RATE = 60;
export const LENGTH = 180 * RATE;
const DT = 1 / RATE;

const GRAVITY = 620;
export const FASTEST = 1500;
/** Slices a flipper turns each step. */
const RISE = 8;
const FALL = 5;
const KICK = 1250;
const POP = 560;
const SLING_KICK = 520;
const SERVE_QUIET = 40;

export const BALLS = 3;
export const SAVE = 4 * RATE;
export const POINTS = { bumper: 100, sling: 20, target: 400, again: 50, prize: 1500, set: 2500 };
export const TOP_MULT = 5;
export const GOALS = [10000, 25000, 50000, 100000];

/** Input bits. */
export const LEFT = 1;
export const RIGHT = 2;
export const TAP_LEFT = 4;
export const TAP_RIGHT = 8;
export const LAUNCH = 16;

export type Twist = 'none' | 'bumpers' | 'targets' | 'prize' | 'extra';
export const TWISTS: Twist[] = ['bumpers', 'targets', 'prize', 'extra'];

export interface State {
  plan: Plan;
  twist: Twist;
  ball: Body;
  /** `ready` waits to launch, `live` is in play, `lost` pauses after a drain. */
  mode: 'ready' | 'live' | 'lost';
  /** Steps spent in this mode. */
  age: number;
  balls: number;
  total: number;
  /** Side the next ball is served from. */
  side: number;
  /** Whether this ball can still be saved. */
  save: boolean;
  /** Swing of each flipper, 0 to SWING. */
  swing: number[];
  held: number;
  /** Flippers that must finish their stroke. */
  stroke: number;
  /** Steps since each flipper reached the top. */
  since: number[];
  score: number;
  mult: number;
  lit: number[];
  /** Steps until a finished set clears. */
  clear: number;
  prize: number;
  order: number[];
  turn: number;
  /** Step each bumper, target, and sling was last hit. */
  hits: number[];
  /** Slingshot kicks in quick succession. */
  rally: number;
  /** Latest news and the step it happened. */
  news: string;
  newsAt: number;
  /** Where the ball was when last seen moving, to find a stuck ball. */
  anchor: Point;
  still: number;
  nudges: number;
  t: number;
  over: boolean;
}

export const NEWS_FOR = 100;

export function create(random: Random, daily: boolean): State {
  const plan = makePlan(random);
  const twist = daily ? random.pick(TWISTS) : 'none';
  const table = tableOf(plan);
  const total = twist === 'extra' ? BALLS + 1 : BALLS;
  const order = random.shuffle(table.targets.map((_, i) => i));
  const side = random.int(0, 1);
  const [x, y] = SERVES[side];
  return {
    plan,
    twist,
    ball: { x, y, vx: 0, vy: 0 },
    mode: 'ready',
    age: 0,
    balls: total,
    total,
    side,
    save: true,
    swing: [0, 0],
    held: 0,
    stroke: 0,
    since: [99, 99],
    score: 0,
    mult: 1,
    lit: table.targets.map(() => 0),
    clear: 0,
    prize: order[0],
    order,
    turn: 0,
    hits: Array(table.bumpers.length + table.targets.length + 2).fill(-99),
    rally: 0,
    news: '',
    newsAt: -999,
    anchor: [x, y],
    still: 0,
    nudges: 0,
    t: 0,
    over: false,
  };
}

/** The next goal above `score`, or the last. */
export const goalFor = (score: number) => GOALS.find((g) => g > score) ?? GOALS[GOALS.length - 1];

function tell(s: State, news: string) {
  s.news = news;
  s.newsAt = s.t;
}

function award(s: State, points: number, kind?: Twist) {
  const before = s.score;
  s.score += points * s.mult * (kind && kind === s.twist ? 2 : 1);
  return GOALS.find((g) => before < g && s.score >= g);
}

function score(s: State, points: number, kind?: Twist) {
  const g = award(s, points, kind);
  if (g) tell(s, `goal:${g}`);
}

function nextPrize(s: State) {
  const n = s.order.length;
  let pick = (s.turn + 1) % n;
  for (let i = 1; i < n; i++) {
    const j = (s.turn + i) % n;
    if (!s.lit[s.order[j]]) {
      pick = j;
      break;
    }
  }
  s.turn = pick;
  s.prize = s.order[pick];
}

export function hitTarget(s: State, table: Table, i: number) {
  const slot = table.bumpers.length + i;
  if (s.t - s.hits[slot] < 15) return;
  s.hits[slot] = s.t;
  if (i === s.prize) {
    tell(s, 'prize');
    score(s, POINTS.prize, 'prize');
    nextPrize(s);
  }
  if (s.clear > 0) return score(s, POINTS.again, 'targets');
  if (s.lit[i]) return score(s, POINTS.again, 'targets');
  s.lit[i] = 1;
  score(s, POINTS.target, 'targets');
  if (s.lit.every((l) => l)) {
    s.clear = 50;
    s.mult = Math.min(TOP_MULT, s.mult + 1);
    tell(s, `set:${s.mult}`);
    score(s, POINTS.set, 'targets');
  }
}

function launch(s: State, random: Random) {
  s.mode = 'live';
  s.age = 0;
  const [x, y] = SERVES[s.side];
  s.ball = { x, y, vx: 0, vy: -900 - random.int(0, 350) };
  s.anchor = [s.ball.x, s.ball.y];
  s.still = 0;
  s.nudges = 0;
}

function cap(b: Body) {
  const v2 = b.vx * b.vx + b.vy * b.vy;
  if (v2 > FASTEST * FASTEST) {
    const k = FASTEST / Math.sqrt(v2);
    b.vx *= k;
    b.vy *= k;
  }
}

/** Bounces the ball off something still. Gentle touches don't bounce. */
function bounce(b: Body, nx: number, ny: number, e: number) {
  const into = -(b.vx * nx + b.vy * ny);
  if (into <= 0) return 0;
  const k = (1 + (into < 90 ? 0 : e)) * into;
  b.vx += k * nx;
  b.vy += k * ny;
  return into;
}

/**
 * Sends the ball off a rising flipper. Where it meets the bat sets the aim:
 * near the pivot it goes up the same side, near the tip across the table.
 */
function strike(f: Flipper, at: number, b: Body, k: Touch, rate: number, power: number) {
  const [sx, sy] = surface(f, at, k, rate);
  const [ux, uy] = upper(f, at);
  // Aim across, in the flipper's own frame: positive is toward the far side.
  const along = k.along < 0.15 ? 0 : (k.along - 0.15) / 0.85;
  const phase = at / SWING;
  const aim = -0.6 + 1.45 * along - 0.5 * (phase - 0.4);
  let ax = aim * f.side;
  let ay = -1;
  const n = Math.sqrt(ax * ax + 1);
  ax /= n;
  ay /= n;
  // Keep some of the bat's own push so the shot still feels physical.
  const lean = 0.3;
  let dx = ax * (1 - lean) + ux * lean;
  let dy = ay * (1 - lean) + uy * lean;
  const m = Math.sqrt(dx * dx + dy * dy);
  dx /= m;
  dy /= m;
  const push = Math.sqrt(sx * sx + sy * sy);
  const speed = KICK * (0.86 + 0.14 * Math.min(1, push / 900)) * power;
  b.vx = dx * speed + b.vx * 0.08;
  b.vy = dy * speed;
}

function meetFlipper(s: State, i: number, b: Body, k: Touch, rate: number) {
  const f = FLIPPERS[i];
  const at = s.swing[i];
  const top = k.face > 0 && k.along > 0.02;
  if (rate > 0 && top) {
    s.rally = 0;
    strike(f, at, b, k, rate, 1);
    return;
  }
  // A ball that lands just as the flipper tops out still gets some lift.
  if (top && at === SWING && s.since[i] < 5 && k.along > 0.2) {
    strike(f, at, b, k, 0, 0.8);
    return;
  }
  if (rate < 0) {
    const [sx, sy] = surface(f, at, k, rate);
    b.vx -= sx;
    b.vy -= sy;
    bounce(b, k.nx, k.ny, 0.2);
    b.vx += sx;
    b.vy += sy;
    return;
  }
  bounce(b, k.nx, k.ny, 0.3);
}

function pushOut(b: Body, k: Touch) {
  if (k.gap < 0.05) {
    b.x += k.nx * (0.05 - k.gap);
    b.y += k.ny * (0.05 - k.gap);
  }
}

function onBump(s: State, table: Table, b: Body, hit: Bump, random: Random) {
  const [nx, ny] = hit.normal;
  if (hit.kind === 'post') {
    for (let i = 0; i < table.bumpers.length; i++) {
      const p = table.bumpers[i];
      const dx = b.x - p[0] - nx * (BUMPER + R);
      const dy = b.y - p[1] - ny * (BUMPER + R);
      if (dx * dx + dy * dy > 9) continue;
      // A little scatter keeps the ball from repeating one path forever.
      const j = (random.next() - 0.5) * 0.3;
      let kx = nx - ny * j;
      let ky = ny + nx * j;
      const m = Math.sqrt(kx * kx + ky * ky);
      kx /= m;
      ky /= m;
      const tx = b.vx + nx * -(b.vx * nx + b.vy * ny);
      const ty = b.vy + ny * -(b.vx * nx + b.vy * ny);
      b.vx = kx * POP + tx * 0.35;
      b.vy = ky * POP + ty * 0.35;
      if (s.t - s.hits[i] >= 4) score(s, POINTS.bumper, 'bumpers');
      s.hits[i] = s.t;
      return;
    }
    bounce(b, nx, ny, 0.4);
    return;
  }
  const role = hit.kind === 'wall' ? table.roles[hit.index] : -1;
  if (role >= 0 && role < 100) {
    // The serve passes the first targets without lighting them.
    if (s.age > SERVE_QUIET) hitTarget(s, table, role);
    bounce(b, nx, ny, 0.55);
    return;
  }
  if (role >= 100) {
    const into = -(b.vx * nx + b.vy * ny);
    const slot = table.bumpers.length + table.targets.length + role - 100;
    const last = Math.max(s.hits[slot], s.hits[slot + (role === 100 ? 1 : -1)]);
    // Slingshots rest after a quick rally, so the ball can't bounce between them forever.
    const rally = s.t - last < 100 ? s.rally : 0;
    if (into > 80 && s.t - s.hits[slot] > 10 && rally < 4) {
      s.rally = rally + 1;
      const tx = b.vx + nx * into;
      const ty = b.vy + ny * into;
      const kick = SLING_KICK * (0.85 + random.next() * 0.25);
      b.vx = nx * kick + tx * 0.5;
      b.vy = ny * kick + ty * 0.5 - 40 - random.next() * 80;
      s.hits[slot] = s.t;
      score(s, POINTS.sling);
      return;
    }
  }
  bounce(b, nx, ny, 0.45);
}

/** Moves the ball and flippers through one step. */
function move(s: State, table: Table, random: Random, goal: number[]) {
  const b = s.ball;
  const from = [s.swing[0], s.swing[1]];
  const to = [0, 1].map((i) =>
    goal[i] ? Math.min(SWING, from[i] + RISE) : Math.max(0, from[i] - FALL),
  );
  const moving = to[0] !== from[0] || to[1] !== from[1];
  const close = near(FLIPPERS[0], b, R, 30) || near(FLIPPERS[1], b, R, 30);
  const parts = moving && close ? 4 : 1;
  const dt = DT / parts;
  const rate = [0, 0];
  const setup: FlySetup = {
    meet: !close
      ? undefined
      : (body, within) => {
          let best = within;
          let who = -1;
          for (let i = 0; i < 2; i++) {
            const t = sweep(FLIPPERS[i], s.swing[i], body, R, best);
            if (t >= 0 && t <= best) {
              best = t;
              who = i;
            }
          }
          if (who < 0) return null;
          const k = touch(
            FLIPPERS[who],
            s.swing[who],
            body.x + body.vx * best,
            body.y + body.vy * best,
            R,
          );
          return { t: best, index: who, normal: [k.nx, k.ny] };
        },
    bump: (body, hit) => {
      if (hit.kind === 'block' && hit.index < 2) {
        const i = hit.index;
        const k = touch(FLIPPERS[i], s.swing[i], body.x, body.y, R);
        meetFlipper(s, i, body, k, rate[i]);
        pushOut(body, k);
      } else onBump(s, table, body, hit, random);
      return true;
    },
  };
  for (let p = 1; p <= parts; p++) {
    b.vy += GRAVITY * dt;
    cap(b);
    for (let i = 0; i < 2; i++) {
      const next = Math.round(from[i] + ((to[i] - from[i]) * p) / parts);
      const was = s.swing[i];
      rate[i] = (to[i] - from[i]) * RATE;
      if (!close) {
        s.swing[i] = next;
        continue;
      }
      const f = FLIPPERS[i];
      const before = touch(f, was, b.x, b.y, R);
      s.swing[i] = next;
      const keep = before.gap < 30 ? before.face : 0;
      const k = touch(f, next, b.x, b.y, R, keep);
      if (k.gap < 0.05) {
        pushOut(b, k);
        if (next !== was || -(b.vx * k.nx + b.vy * k.ny) > 0) meetFlipper(s, i, b, k, rate[i]);
      }
    }
    table.arena.fly(b, dt, setup);
  }
  cap(b);
  // Tips the ball off the point of a slingshot, where it could balance.
  for (const [[x, y]] of SLINGS) {
    const dx = b.x - x;
    if (dx > -4 && dx < 4 && b.y < y && b.y > y - R - 3 && b.vx > -60 && b.vx < 60)
      b.vx = x < MID ? 80 : -80;
  }
  if (s.age > SERVE_QUIET && b.y < 370) graze(s, table);
}

/** Lights a target the ball rolls along without striking it. */
function graze(s: State, table: Table) {
  const b = s.ball;
  for (let i = 0; i < table.targets.length; i++) {
    const { from, to, face } = table.targets[i];
    const ox = b.x - from[0];
    const oy = b.y - from[1];
    if (ox * face[0] + oy * face[1] > R + 1) continue;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const k = (ox * dx + oy * dy) / (dx * dx + dy * dy);
    if (k > 0.1 && k < 0.9) hitTarget(s, table, i);
  }
}

/** Whether the ball rests on a raised flipper. */
function cradled(s: State) {
  for (let i = 0; i < 2; i++)
    if (s.swing[i] === SWING && touch(FLIPPERS[i], SWING, s.ball.x, s.ball.y, R).gap < 12)
      return true;
  return false;
}

function watch(s: State, random: Random) {
  const b = s.ball;
  const dx = b.x - s.anchor[0];
  const dy = b.y - s.anchor[1];
  if (dx * dx + dy * dy > 400 || cradled(s)) {
    s.anchor = [b.x, b.y];
    s.still = 0;
    if (dx * dx + dy * dy > 10000) s.nudges = 0;
    return;
  }
  if (++s.still < 2 * RATE) return;
  s.still = 0;
  if (++s.nudges > 2) {
    launch(s, random);
    return;
  }
  b.vx = (b.x < MID ? 1 : -1) * (150 + random.int(0, 100));
  b.vy = -450;
}

export function step(s: State, inputs: unknown[], random: Random) {
  if (s.over) return;
  const table = tableOf(s.plan);
  s.t++;
  s.age++;
  let taps = 0;
  let go = false;
  for (const v of inputs) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 31) continue;
    s.held = v & 3;
    taps |= (v >> 2) & 3;
    if (v & (LAUNCH | TAP_LEFT | TAP_RIGHT)) go = true;
  }
  s.stroke |= taps;
  const goal = [0, 1].map((i) => ((s.held | s.stroke) >> i) & 1);

  if (s.clear > 0 && --s.clear === 0) s.lit = s.lit.map(() => 0);

  if (s.mode === 'ready' && (go || ((s.balls < s.total || !s.save) && s.age > 60)))
    launch(s, random);

  if (s.mode === 'live') {
    move(s, table, random, goal);
    const b = s.ball;
    if (s.save && s.age > SAVE) s.save = false;
    if (b.y > H + R) {
      if (s.save) {
        s.save = false;
        tell(s, 'saved');
      } else {
        s.balls--;
        s.save = true;
        tell(s, s.balls === 1 ? 'last' : 'lost');
      }
      b.vx = b.vy = 0;
      s.mode = 'lost';
      s.age = 0;
      if (s.balls <= 0) s.over = true;
    } else if (b.x < 0 || b.x > W || b.y < 0) launch(s, random);
    else watch(s, random);
  } else {
    for (let i = 0; i < 2; i++)
      s.swing[i] = goal[i] ? Math.min(SWING, s.swing[i] + RISE) : Math.max(0, s.swing[i] - FALL);
    if (s.mode === 'lost' && s.age > 40) {
      s.mode = 'ready';
      s.age = 0;
      s.side = 1 - s.side;
      const [x, y] = SERVES[s.side];
      s.ball = { x, y, vx: 0, vy: 0 };
    }
  }
  for (let i = 0; i < 2; i++) {
    if (s.swing[i] === SWING) {
      s.stroke &= ~(1 << i);
      if (s.since[i] < 99) s.since[i]++;
    } else s.since[i] = 0;
  }
  if (s.t >= LENGTH) s.over = true;
}
