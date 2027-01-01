// Deterministic 2D physics for balls and pucks that slide, collide, and come to
// rest. It uses only arithmetic and `Math.sqrt`, which every JavaScript engine
// rounds the same way, so a view replays exactly what the rules computed.
import type { Random, Seat } from '../api';
import { refuse } from '../core';

/** A place or a direction. x grows right and y grows down. */
export type Point = [x: number, y: number];
/** Where each body rests. Null for a body that is off the table. */
export type Spots = (Point | null)[];

/** A shot as a move carries it. Every field is a whole number. */
export interface Shot {
  /** Direction, from -10000 to 10000 on each axis. */
  x: number;
  y: number;
  /** Strength, from 1 to 1000. */
  power: number;
  /** From -100, which pulls the body back after its first hit, to 100, which carries it on. */
  spin?: number;
}

/** A straight wall. */
export interface Wall {
  from: Point;
  to: Point;
  /** Share of speed kept in a bounce. Defaults to the arena's `cushion`. */
  bounce?: number;
}

/** A fixed round obstacle. */
export interface Post {
  at: Point;
  r: number;
  bounce?: number;
}

/** A round hole. A body drops in when its center enters. */
export interface Hole {
  at: Point;
  r: number;
  /** Fastest a body may be moving to drop in, as a share of full speed. Faster ones roll over. */
  limit?: number;
}

/** An area of different ground. */
export interface Zone {
  /** Corners of the area, in order. */
  outline: readonly Point[];
  /** Multiplies friction, such as 3 for sand. */
  drag?: number;
  /** Pushes bodies this way, as a slope does. A length of 1 matches friction; above 1 nothing rests there. */
  push?: Point;
  /** Bodies that enter are taken off, as in water. */
  out?: boolean;
}

/** The shape and feel of an arena. */
export interface ArenaOptions {
  width: number;
  height: number;
  /** Radius of every body. */
  radius: number;
  /** How far a full-power shot travels on open ground. Defaults to 4 times the longer side. */
  reach?: number;
  /** Seconds a full-power shot takes to stop on open ground. Defaults to 6. */
  glide?: number;
  /** Share of speed kept when two bodies collide. Defaults to 0.95. */
  bounce?: number;
  /** Share of speed kept off walls and edges. Defaults to 0.75. */
  cushion?: number;
  /**
   * `walls` closes the rectangle. `open` lets bodies fall off every side.
   * `none` leaves the sides to `walls`. Defaults to `walls`.
   */
  edges?: 'walls' | 'open' | 'none';
  walls?: readonly Wall[];
  posts?: readonly Post[];
  holes?: readonly Hole[];
  zones?: readonly Zone[];
}

/** Two bodies, or a body and a wall, meeting. */
export interface Impact {
  /** The body that was moving. */
  body: number;
  /** The other body, or -1 for a wall, edge, or post. */
  other: number;
  /** Seconds into the shot. */
  t: number;
  /** How hard, as a share of full speed. */
  force: number;
}

/** A body leaving play. */
export interface Sunk {
  body: number;
  /** Index of the hole, or -1 when it fell off or entered an `out` zone. */
  hole: number;
  /** Index of the `out` zone, or -1. */
  zone: number;
  t: number;
  at: Point;
}

/** What a shot did. */
export interface Roll {
  /** Where every body came to rest. */
  spots: Spots;
  /** The first body the launched one touched, or -1. */
  first: number;
  hits: Impact[];
  drops: Sunk[];
  /** Seconds until everything stopped. */
  time: number;
  /** Work done, for bounding a bot's trials. */
  cost: number;
  /** Present when recorded. */
  track?: RollTrack;
}

/** Positions over time, for drawing. */
export interface RollTrack {
  /** Frames per second. */
  rate: number;
  /** For each frame, x and y of every body in turn. NaN once a body is gone. */
  frames: number[][];
}

/** How to run one roll. */
export interface RollSetup {
  /** Keeps positions over time. */
  record?: boolean;
  /** Stops early after this many seconds. */
  until?: number;
}

/** The first thing a body moving in a straight line would touch. */
export interface Contact {
  /** Where the moving body's center is on contact. */
  at: Point;
  distance: number;
  /** The body touched, or -1. */
  body: number;
  /** The hole entered, or -1. */
  hole: number;
  /** Unit direction from the obstacle toward the moving body. */
  normal: Point;
}

/** A body in motion, kept in the state of a real-time game. Speeds are units a second. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Something a flying body met. */
export interface Bump {
  /** `edge`, `wall`, `post`, `hole`, or `block` for one that `FlySetup.meet` found. */
  kind: 'edge' | 'wall' | 'post' | 'hole' | 'block';
  /** Index of the wall, hole, or block, or -1. Wall ends count as posts. */
  index: number;
  /** Unit direction from the obstacle toward the body. */
  normal: Point;
  /** True when the body left play, through a hole or an open edge. */
  out: boolean;
}

/** How one step of flight goes. */
export interface FlySetup {
  /**
   * Finds the first moving obstacle, such as a paddle, that the body meets
   * within `within` seconds. Return how soon, which one, and the normal.
   */
  meet?: (body: Body, within: number) => { t: number; index: number; normal: Point } | null;
  /**
   * Hears each bump before the body bounces. Change the body's speed and
   * return true to skip the usual bounce.
   */
  bump?: (body: Body, bump: Bump) => boolean | void;
  /** Share of speed lost each second. Defaults to 0. */
  drag?: number;
}

/** Something a falling body hit. */
export interface Knock {
  kind: 'edge' | 'wall' | 'post';
  /** Index in the arena's `walls` or `posts`, or -1 for an edge. */
  index: number;
  /** Unit direction from the obstacle toward the body. */
  normal: Point;
  /** Seconds into the drop. */
  t: number;
}

/** How one body falls. */
export interface DropSetup {
  /** Pull downward in units a second squared. Defaults to 1.2 times the arena's height. */
  gravity?: number;
  /** Speed at the start, in units a second. */
  speed?: Point;
  /** Most seconds. Defaults to 8. */
  until?: number;
  /** Share of speed lost each second. Defaults to 0.1. */
  drag?: number;
  /** Fastest the body may go. Defaults to twice the arena's height a second. */
  fastest?: number;
  /** Round places the body passes through, such as bells. */
  marks?: readonly { at: Point; r: number }[];
  /**
   * Hears each knock before the body bounces. Change the body's speed, as a
   * bumper or spring does, and return true to skip the usual bounce.
   */
  knock?: (body: Body, knock: Knock) => boolean | void;
}

/** What a drop did. */
export interface Drop {
  /** `hole`, `out` through an open edge, `rest`, or `time` when it ran out. */
  end: 'hole' | 'out' | 'rest' | 'time';
  /** Index of the hole, or -1. */
  hole: number;
  /** Seconds it took. */
  time: number;
  /** Where it ended. */
  at: Point;
  /** For each mark, the second the body first reached it, or -1. */
  marks: number[];
  /** For each post, the second the body first hit it, or -1. */
  posts: number[];
  /** For each wall, the second the body first hit it, or -1. */
  walls: number[];
  /** t, x, y in turn, 30 times a second. Give it to `sceneTrack`. */
  track: number[];
}

/** A table made by `arena()`. */
export interface Arena {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly reach: number;
  readonly options: ArenaOptions;
  /** Plays a shot out until every body rests. `spots` is left alone. */
  roll(spots: readonly (Point | null)[], body: number, shot: Shot, o?: RollSetup): Roll;
  /**
   * Moves one body on for `seconds`, bouncing off walls and posts without
   * passing through them. Changes `body` in place and rounds it, so it stays
   * short in state. Stops early when the body leaves play. For `tick()`.
   */
  fly(body: Body, seconds: number, o?: FlySetup): Bump[];
  /**
   * Lets one body fall under gravity until it drops in a hole, leaves, comes
   * to rest, or runs out of time. The same drop always goes the same way.
   */
  drop(from: Point, o?: DropSetup): Drop;
  /** What body `body` would touch first going in direction (x, y). */
  cast(spots: readonly (Point | null)[], body: number, x: number, y: number, from?: Point): Contact;
  /** Whether a body could travel straight from `a` to `b`, ignoring holes and the bodies listed. */
  clear(spots: readonly (Point | null)[], a: Point, b: Point, ignore?: readonly number[]): boolean;
  /** Whether a body fits at `p` without touching anything. */
  free(spots: readonly (Point | null)[], p: Point, ignore?: number): boolean;
  /** The free spot nearest `p`. */
  place(spots: readonly (Point | null)[], p: Point, ignore?: number): Point;
  /** The power, from 1 to 1000, that carries a body `distance` on open ground. */
  powerFor(distance: number): number;
  /** How far a shot of this power travels on open ground. */
  distanceFor(power: number): number;
}

const PHYS_AIM = 10000;
const PHYS_RATE = 60;
const PHYS_LONGEST = 14;

const isWholeShot = (v: unknown, lo: number, hi: number): v is number =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const clampShot = (v: number, lo: number, hi: number) => (v < lo ? lo : Math.min(v, hi));

/** A valid shot in direction (x, y). `power` runs from 0 to 1 and `spin` from -1 to 1. */
export function toShot(x: number, y: number, power: number, spin = 0): Shot {
  const top = Math.max(Math.abs(x), Math.abs(y));
  const out: Shot =
    top > 0
      ? {
          x: Math.round((x / top) * PHYS_AIM) + 0,
          y: Math.round((y / top) * PHYS_AIM) + 0,
          power: 0,
        }
      : { x: 0, y: -PHYS_AIM, power: 0 };
  out.power = clampShot(Math.round(power * 1000), 1, 1000);
  const s = clampShot(Math.round(spin * 100), -100, 100);
  if (s) out.spin = s;
  return out;
}

/** Checks a shot that came from a player and returns a clean copy. Refuses anything else. */
export function checkShot(value: unknown): Shot {
  const v = value as Shot;
  if (!v || typeof v !== 'object') refuse('Aim a shot first');
  if (
    !isWholeShot(v.x, -PHYS_AIM, PHYS_AIM) ||
    !isWholeShot(v.y, -PHYS_AIM, PHYS_AIM) ||
    (!v.x && !v.y)
  )
    refuse('Aim in some direction');
  if (!isWholeShot(v.power, 1, 1000)) refuse('That shot has no strength');
  const out: Shot = { x: v.x, y: v.y, power: v.power };
  if (v.spin !== undefined) {
    if (!isWholeShot(v.spin, -100, 100)) refuse('That spin is not possible');
    if (v.spin) out.spin = v.spin;
  }
  return out;
}

/** A bell-shaped value between -1 and 1, most often near 0. */
export function sway(random: Random): number {
  return ((random.next() + random.next() + random.next()) / 3) * 2 - 1;
}

/**
 * A shot as an unsteady hand plays it. `aim` turns it by up to that many
 * radians and `power` scales its strength by up to that share.
 */
export function wobble(s: Shot, random: Random, aim: number, power = 0): Shot {
  const k = sway(random) * aim;
  const out = toShot(s.x - s.y * k, s.y + s.x * k, (s.power / 1000) * (1 + sway(random) * power));
  if (s.spin) out.spin = s.spin;
  return out;
}

/** One shot kept for replay. */
export interface ShotPlay {
  seat: Seat;
  /** Where every body rested before the shot. */
  from: Spots;
  shot: Shot;
  /** The body shot. Defaults to 0. */
  body?: number;
}

/** The latest plays, kept in state so a view can show each one. */
export interface Replays<T> {
  /** How many plays have been made. */
  count: number;
  /** The latest few, oldest first. */
  recent: T[];
}

/** An empty list of plays, for `setup`. */
export const replays = <T extends { seat: Seat }>(): Replays<T> => ({ count: 0, recent: [] });

/** Adds a play in place and forgets the oldest beyond `keep`. */
export function remember<T extends { seat: Seat }>(r: Replays<T>, play: T, keep = 16) {
  r.count++;
  r.recent.push(play);
  if (r.recent.length > keep) r.recent.splice(0, r.recent.length - keep);
}

/** Whether `p` lies inside a polygon. */
export function inPolygon(outline: readonly Point[], x: number, y: number): boolean {
  let yes = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i];
    const b = outline[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      yes = !yes;
  }
  return yes;
}

/** Walls along an outline. `closed` joins the last corner to the first. */
export function outlineWalls(outline: readonly Point[], closed = true, bounce?: number): Wall[] {
  const out: Wall[] = [];
  const n = closed ? outline.length : outline.length - 1;
  for (let i = 0; i < n; i++) {
    const w: Wall = { from: outline[i], to: outline[(i + 1) % outline.length] };
    if (bounce !== undefined) w.bounce = bounce;
    out.push(w);
  }
  return out;
}

// Kinds of contact found while searching.
const PHYS_NONE = 0;
const PHYS_BODY = 1;
const PHYS_EDGE = 2;
const PHYS_WALL = 3;
const PHYS_POST = 4;
const PHYS_HOLE = 5;

/**
 * Time until a point moving at (vx, vy) comes within `r` of the origin, from
 * offset (dx, dy) = origin minus point. -1 when it never does.
 */
function meetAt(dx: number, dy: number, vx: number, vy: number, r: number): number {
  const along = dx * vx + dy * vy;
  if (along <= 0) return -1;
  const c = dx * dx + dy * dy - r * r;
  if (c <= 0) return 0;
  const a = vx * vx + vy * vy;
  const disc = along * along - a * c;
  if (disc <= 0) return -1;
  // The stable root.
  return c / (along + Math.sqrt(disc));
}

/** Builds a table for bodies to roll on. Create it once at the top of a file. */
export function arena(options: ArenaOptions): Arena {
  const W = options.width;
  const H = options.height;
  const R = options.radius;
  const long = Math.max(W, H);
  const reach = options.reach ?? long * 4;
  const glide = options.glide ?? 6;
  const bounce = options.bounce ?? 0.95;
  const cushion = options.cushion ?? 0.75;
  const edges = options.edges ?? 'walls';
  // Resting places are rounded to about a thousandth of a radius.
  let grain = 1;
  while (grain * R < 500) grain *= 10;

  // Deceleration is `drag * speed + rub`. These ratios make a full shot cover
  // `reach` in `glide` seconds.
  const drag = 1.6 / glide;
  const dt = 1 / PHYS_RATE;
  const rub = (1.0798374927297953 * reach) / (glide * glide);
  const V = (2.679837492729795 * reach) / glide;

  // Power maps to distance a little faster than linearly, which leaves room for soft shots.
  const distanceFor = (power: number) => {
    const p = clampShot(power, 0, 1000) / 1000;
    return reach * p * Math.sqrt(p);
  };
  const powerFor = (distance: number) => {
    const q = clampShot(distance / reach, 0, 1);
    // q ** (2/3) by Newton's method on p^3 = q^2.
    if (q <= 0) return 1;
    let p = 1;
    for (let i = 0; i < 24; i++) p = (2 * p + (q * q) / (p * p)) / 3;
    return clampShot(Math.round(p * 1000), 1, 1000);
  };
  // A table from distance to speed, built on first use.
  let table: number[] | null = null;
  const speedFor = (d: number) => {
    if (!table) {
      table = [0, 0];
      // Walk backward from rest: each earlier step was faster.
      let s = 0;
      let sum = 0;
      for (let i = 0; i < PHYS_RATE * 60 && sum < reach * 1.05; i++) {
        s = (s + rub * dt) / (1 - drag * dt);
        sum += s * dt;
        table.push(sum, s);
      }
    }
    let lo = 0;
    let hi = table.length / 2 - 1;
    if (d >= table[hi * 2]) return table[hi * 2 + 1];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (table[mid * 2] < d) lo = mid;
      else hi = mid;
    }
    const d0 = table[lo * 2];
    const f = (d - d0) / (table[hi * 2] - d0);
    return table[lo * 2 + 1] + (table[hi * 2 + 1] - table[lo * 2 + 1]) * f;
  };

  // Static geometry, flattened.
  const walls = options.walls ?? [];
  const nw = walls.length;
  const wx = new Float64Array(nw);
  const wy = new Float64Array(nw);
  const wux = new Float64Array(nw);
  const wuy = new Float64Array(nw);
  const wlen = new Float64Array(nw);
  const wbox = new Float64Array(nw * 4);
  const wbounce = new Float64Array(nw);
  const px: number[] = [];
  const py: number[] = [];
  const pr: number[] = [];
  const pb: number[] = [];
  /** The wall each post ends, or -1 - the index of a post of its own. */
  const pof: number[] = [];
  const addPost = (x: number, y: number, r: number, b: number, of: number) => {
    for (let i = 0; i < px.length; i++) if (px[i] === x && py[i] === y && pr[i] === r) return;
    pof.push(of);
    px.push(x);
    py.push(y);
    pr.push(r);
    pb.push(b);
  };
  walls.forEach((w, i) => {
    const dx = w.to[0] - w.from[0];
    const dy = w.to[1] - w.from[1];
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    wx[i] = w.from[0];
    wy[i] = w.from[1];
    wux[i] = dx / len;
    wuy[i] = dy / len;
    wlen[i] = len;
    wbox[i * 4] = Math.min(w.from[0], w.to[0]) - R;
    wbox[i * 4 + 1] = Math.min(w.from[1], w.to[1]) - R;
    wbox[i * 4 + 2] = Math.max(w.from[0], w.to[0]) + R;
    wbox[i * 4 + 3] = Math.max(w.from[1], w.to[1]) + R;
    wbounce[i] = w.bounce ?? cushion;
    addPost(w.from[0], w.from[1], 0, wbounce[i], i);
    addPost(w.to[0], w.to[1], 0, wbounce[i], i);
  });
  (options.posts ?? []).forEach((p, i) => {
    addPost(p.at[0], p.at[1], p.r, p.bounce ?? cushion, -1 - i);
  });
  const np = px.length;
  const holes = options.holes ?? [];
  const nh = holes.length;
  const hx = holes.map((h) => h.at[0]);
  const hy = holes.map((h) => h.at[1]);
  const hr = holes.map((h) => h.r);
  const hlim = holes.map((h) => (h.limit === undefined ? Infinity : h.limit * V));
  const limited = holes.some((h) => h.limit !== undefined);

  const zones = options.zones ?? [];
  const nz = zones.length;
  const zbox = zones.map((z) => {
    const xs = z.outline.map((p) => p[0]);
    const ys = z.outline.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });
  const zpush = zones.map((z) =>
    z.push ? Math.sqrt(z.push[0] * z.push[0] + z.push[1] * z.push[1]) * rub : 0,
  );
  const zoneAt = (x: number, y: number) => {
    for (let i = nz - 1; i >= 0; i--) {
      const b = zbox[i];
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPolygon(zones[i].outline, x, y))
        return i;
    }
    return -1;
  };

  const tidy = (v: number) => Math.round(v * grain) / grain;

  // The search for the next contact writes here.
  let kind = PHYS_NONE;
  let which = -1;
  let soon = 0;
  let nx = 0;
  let ny = 0;

  /** Looks for static contacts of a body at (x, y) moving at (vx, vy) before `soon`. A negative speed ignores holes. */
  const scanStatic = (x: number, y: number, vx: number, vy: number, speed: number) => {
    if (edges === 'walls') {
      if (vx < 0) {
        const t = (R - x) / vx;
        if (t < soon) {
          soon = Math.max(t, 0);
          kind = PHYS_EDGE;
          nx = 1;
          ny = 0;
        }
      } else if (vx > 0) {
        const t = (W - R - x) / vx;
        if (t < soon) {
          soon = Math.max(t, 0);
          kind = PHYS_EDGE;
          nx = -1;
          ny = 0;
        }
      }
      if (vy < 0) {
        const t = (R - y) / vy;
        if (t < soon) {
          soon = Math.max(t, 0);
          kind = PHYS_EDGE;
          nx = 0;
          ny = 1;
        }
      } else if (vy > 0) {
        const t = (H - R - y) / vy;
        if (t < soon) {
          soon = Math.max(t, 0);
          kind = PHYS_EDGE;
          nx = 0;
          ny = -1;
        }
      }
    } else if (edges === 'open') {
      let t = Infinity;
      if (vx < 0) t = -x / vx;
      else if (vx > 0) t = (W - x) / vx;
      let u = Infinity;
      if (vy < 0) u = -y / vy;
      else if (vy > 0) u = (H - y) / vy;
      if (u < t) t = u;
      if (t < soon) {
        soon = Math.max(t, 0);
        kind = PHYS_EDGE;
        which = -1;
      }
    }
    if (nw || np) {
      const ex = x + vx * soon;
      const ey = y + vy * soon;
      const x0 = Math.min(ex, x);
      const x1 = Math.max(ex, x);
      const y0 = Math.min(ey, y);
      const y1 = Math.max(ey, y);
      for (let i = 0; i < nw; i++) {
        const b = i * 4;
        if (x1 < wbox[b] || y1 < wbox[b + 1] || x0 > wbox[b + 2] || y0 > wbox[b + 3]) continue;
        const ux = wux[i];
        const uy = wuy[i];
        let mx = -uy;
        let my = ux;
        const ox = x - wx[i];
        const oy = y - wy[i];
        let d = ox * mx + oy * my;
        if (d < 0) {
          d = -d;
          mx = -mx;
          my = -my;
        }
        const closing = -(vx * mx + vy * my);
        if (closing <= 1e-9) continue;
        let t = (d - R) / closing;
        if (t >= soon) continue;
        if (t < 0) t = 0;
        const s = (ox + vx * t) * ux + (oy + vy * t) * uy;
        if (s < 0 || s > wlen[i]) continue;
        soon = t;
        kind = PHYS_WALL;
        which = i;
        nx = mx;
        ny = my;
      }
      for (let i = 0; i < np; i++) {
        const rr = pr[i] + R;
        const cx = px[i];
        if (cx + rr < x0 || cx - rr > x1) continue;
        const cy = py[i];
        if (cy + rr < y0 || cy - rr > y1) continue;
        const t = meetAt(cx - x, cy - y, vx, vy, rr);
        if (t < 0 || t >= soon) continue;
        soon = t;
        kind = PHYS_POST;
        which = i;
      }
    }
    for (let i = 0; i < nh && speed >= 0; i++) {
      if (speed > hlim[i]) continue;
      const t = meetAt(hx[i] - x, hy[i] - y, vx, vy, hr[i]);
      if (t < 0 || t > soon) continue;
      soon = t;
      kind = PHYS_HOLE;
      which = i;
    }
  };

  const roll = (
    spots: readonly (Point | null)[],
    body: number,
    s: Shot,
    o: RollSetup = {},
  ): Roll => {
    const n = spots.length;
    const X = new Float64Array(n);
    const Y = new Float64Array(n);
    const VX = new Float64Array(n);
    const VY = new Float64Array(n);
    const live = new Uint8Array(n);
    const moving: number[] = [];
    const isMoving = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p = spots[i];
      if (!p) continue;
      X[i] = p[0];
      Y[i] = p[1];
      live[i] = 1;
    }
    const hits: Impact[] = [];
    const drops: Sunk[] = [];
    const frames: number[][] = [];
    const record = !!o.record;
    const frame = () => {
      const f: number[] = new Array(n * 2);
      for (let i = 0; i < n; i++) {
        f[i * 2] = live[i] ? X[i] : NaN;
        f[i * 2 + 1] = live[i] ? Y[i] : NaN;
      }
      frames.push(f);
    };

    const len = Math.sqrt(s.x * s.x + s.y * s.y) || 1;
    const sx = s.x / len;
    const sy = s.y / len;
    const v0 = speedFor(distanceFor(s.power));
    let spin = (s.spin ?? 0) / 100;
    let first = -1;
    if (live[body]) {
      VX[body] = sx * v0;
      VY[body] = sy * v0;
      moving.push(body);
      isMoving[body] = 1;
    }
    if (record) frame();

    const stop = (i: number) => {
      VX[i] = 0;
      VY[i] = 0;
      isMoving[i] = 0;
      const k = moving.indexOf(i);
      if (k >= 0) moving.splice(k, 1);
    };
    const drop = (i: number, hole: number, zone: number, t: number) => {
      live[i] = 0;
      stop(i);
      drops.push({ body: i, hole, zone, t, at: [tidy(X[i]), tidy(Y[i])] });
    };

    const steps = Math.ceil(Math.min(o.until ?? PHYS_LONGEST, PHYS_LONGEST) * PHYS_RATE);
    const held = new Uint8Array(nz ? n : 0);
    const D = 2 * R;
    let time = 0;
    let cost = 0;
    let step = 0;
    for (; step < steps && moving.length; step++) {
      // Long after a full shot would have stopped, everything slows harder.
      const extra = step > glide * PHYS_RATE * 1.5 ? 4 : 1;
      for (let k = moving.length - 1; k >= 0; k--) {
        const i = moving[k];
        let vx = VX[i];
        let vy = VY[i];
        let grip = extra;
        let slope = 0;
        if (
          edges === 'none' &&
          (X[i] < -W / 2 || X[i] > W * 1.5 || Y[i] < -H / 2 || Y[i] > H * 1.5)
        ) {
          drop(i, -1, -1, time);
          continue;
        }
        if (nz) {
          const z = zoneAt(X[i], Y[i]);
          if (z >= 0) {
            const zone = zones[z];
            if (zone.out) {
              drop(i, -1, z, time);
              continue;
            }
            if (zone.drag !== undefined) grip *= zone.drag;
            if (zone.push && extra === 1) {
              vx += zone.push[0] * rub * dt;
              vy += zone.push[1] * rub * dt;
              slope = zpush[z];
            }
          }
        }
        const sp = Math.sqrt(vx * vx + vy * vy);
        if (limited) {
          let fell = false;
          for (let h = 0; h < nh; h++) {
            if (hlim[h] === Infinity || sp > hlim[h]) continue;
            const dx = X[i] - hx[h];
            const dy = Y[i] - hy[h];
            if (dx * dx + dy * dy < hr[h] * hr[h]) {
              drop(i, h, -1, time);
              fell = true;
              break;
            }
          }
          if (fell) continue;
        }
        const left = sp - (drag * sp + rub) * grip * dt;
        if (slope > rub * grip) {
          // Steep ground keeps a body going unless something holds it.
          if (sp < slope * dt * 1.5 && ++held[i] > 20) {
            stop(i);
            continue;
          }
          const f = left > 0 ? left / sp : 1;
          VX[i] = vx * f;
          VY[i] = vy * f;
          continue;
        }
        if (left <= 0) {
          stop(i);
          continue;
        }
        const f = left / sp;
        VX[i] = vx * f;
        VY[i] = vy * f;
      }
      if (spin !== 0) {
        // Spin fades as the body travels.
        const fade = (v0 * dt) / (reach * 0.6);
        spin = spin > 0 ? Math.max(0, spin - fade * 0.5) : Math.min(0, spin + fade * 0.5);
      }

      let left = dt;
      for (let guard = 0; guard < 200 && left > 0 && moving.length; guard++) {
        kind = PHYS_NONE;
        soon = left;
        let who = -1;
        let kx = 0;
        let ky = 0;
        let kk = PHYS_NONE;
        let kw = -1;
        for (let k = 0; k < moving.length; k++) {
          const i = moving[k];
          const x = X[i];
          const y = Y[i];
          const vx = VX[i];
          const vy = VY[i];
          kind = PHYS_NONE;
          scanStatic(x, y, vx, vy, limited ? Math.sqrt(vx * vx + vy * vy) : 0);
          if (kind !== PHYS_NONE) {
            who = i;
            kk = kind;
            kw = which;
            kx = nx;
            ky = ny;
          }
          cost += 1 + nw + np;
          // Only bodies within reach of this step matter.
          const span = (Math.abs(vx) + Math.abs(vy)) * soon + D;
          for (let j = 0; j < n; j++) {
            if (j === i || !live[j]) continue;
            const dx = X[j] - x;
            let rvx = vx;
            let rvy = vy;
            if (isMoving[j]) {
              // Each moving pair is checked once, from the lower index.
              if (j < i) continue;
              rvx -= VX[j];
              rvy -= VY[j];
            } else if (dx > span || dx < -span) continue;
            const dy = Y[j] - y;
            const along = dx * rvx + dy * rvy;
            if (along <= 1e-9) continue;
            const c = dx * dx + dy * dy - D * D;
            let t = 0;
            if (c > 0) {
              const a = rvx * rvx + rvy * rvy;
              if (along < a * soon && c > along * soon * 2) continue;
              const disc = along * along - a * c;
              if (disc <= 0) continue;
              t = c / (along + Math.sqrt(disc));
              if (t >= soon) continue;
            }
            soon = t;
            who = i;
            kk = PHYS_BODY;
            kw = j;
          }
          cost += n;
        }
        if (soon > 0)
          for (let k = 0; k < moving.length; k++) {
            const i = moving[k];
            X[i] += VX[i] * soon;
            Y[i] += VY[i] * soon;
          }
        left -= soon;
        time += soon;
        if (kk === PHYS_NONE) break;
        const i = who;
        if (kk === PHYS_HOLE) {
          drop(i, kw, -1, time);
          continue;
        }
        if (kk === PHYS_EDGE && edges === 'open') {
          drop(i, -1, -1, time);
          continue;
        }
        if (kk === PHYS_BODY) {
          const j = kw;
          let mx = X[j] - X[i];
          let my = Y[j] - Y[i];
          const d = Math.sqrt(mx * mx + my * my) || 1;
          mx /= d;
          my /= d;
          const rel = (VX[i] - VX[j]) * mx + (VY[i] - VY[j]) * my;
          if (rel <= 0) {
            // Grazing without closing; nudge apart.
            X[j] += mx * 1e-6;
            Y[j] += my * 1e-6;
            continue;
          }
          const imp = (rel * (1 + bounce)) / 2;
          VX[i] -= imp * mx;
          VY[i] -= imp * my;
          VX[j] += imp * mx;
          VY[j] += imp * my;
          if (!isMoving[j]) {
            isMoving[j] = 1;
            moving.push(j);
          }
          if (first < 0 && (i === body || j === body)) {
            first = i === body ? j : i;
            if (spin !== 0) {
              const push = spin * rel * 0.75;
              VX[body] += sx * push;
              VY[body] += sy * push;
              spin = 0;
            }
          }
          if (hits.length < 400) hits.push({ body: i, other: j, t: time, force: rel / V });
          continue;
        }
        let e = cushion;
        if (kk === PHYS_WALL) e = wbounce[kw];
        else if (kk === PHYS_POST) {
          e = pb[kw];
          kx = X[i] - px[kw];
          ky = Y[i] - py[kw];
          const d = Math.sqrt(kx * kx + ky * ky) || 1;
          kx /= d;
          ky /= d;
        }
        const into = -(VX[i] * kx + VY[i] * ky);
        if (into > 0) {
          VX[i] += (1 + e) * into * kx;
          VY[i] += (1 + e) * into * ky;
          if (i === body) spin = 0;
          if (hits.length < 400 && into > V * 0.004)
            hits.push({ body: i, other: -1, t: time, force: into / V });
        } else {
          X[i] += kx * 1e-6;
          Y[i] += ky * 1e-6;
        }
        if (guard === 199) for (const m of moving.slice()) stop(m);
      }
      time = (step + 1) * dt;
      if (record) frame();
    }

    const out: Spots = [];
    for (let i = 0; i < n; i++) out.push(live[i] ? [tidy(X[i]), tidy(Y[i])] : null);
    const result: Roll = { spots: out, first, hits, drops, time: step * dt, cost };
    if (record) result.track = { rate: PHYS_RATE, frames };
    return result;
  };

  const fly = (b: Body, seconds: number, o: FlySetup = {}): Bump[] => {
    const bumps: Bump[] = [];
    if (o.drag) {
      const keep = Math.max(0, 1 - o.drag * seconds);
      b.vx *= keep;
      b.vy *= keep;
    }
    let left = seconds;
    for (let guard = 0; guard < 8 && left > 0; guard++) {
      kind = PHYS_NONE;
      which = -1;
      soon = left;
      scanStatic(b.x, b.y, b.vx, b.vy, limited ? Math.sqrt(b.vx * b.vx + b.vy * b.vy) : 0);
      const kk: number = kind;
      const kw = which;
      let kx = nx;
      let ky = ny;
      let t = soon;
      const met = o.meet?.(b, t) ?? null;
      const blocked = !!met && met.t >= 0 && met.t <= t;
      if (blocked) t = met.t;
      b.x += b.vx * t;
      b.y += b.vy * t;
      left -= t;
      if (!blocked && kk === PHYS_NONE) break;
      let bump: Bump;
      let e = cushion;
      if (blocked) {
        [kx, ky] = met.normal;
        bump = { kind: 'block', index: met.index, normal: [kx, ky], out: false };
      } else if (kk === PHYS_HOLE || (kk === PHYS_EDGE && edges === 'open')) {
        bump = {
          kind: kk === PHYS_HOLE ? 'hole' : 'edge',
          index: kk === PHYS_HOLE ? kw : -1,
          normal: [0, 0],
          out: true,
        };
        bumps.push(bump);
        o.bump?.(b, bump);
        break;
      } else {
        if (kk === PHYS_WALL) e = wbounce[kw];
        else if (kk === PHYS_POST) {
          e = pb[kw];
          kx = b.x - px[kw];
          ky = b.y - py[kw];
          const d = Math.sqrt(kx * kx + ky * ky) || 1;
          kx /= d;
          ky /= d;
        }
        bump = {
          kind: kk === PHYS_WALL ? 'wall' : kk === PHYS_POST ? 'post' : 'edge',
          index: kk === PHYS_EDGE ? -1 : kw,
          normal: [kx, ky],
          out: false,
        };
      }
      bumps.push(bump);
      if (o.bump?.(b, bump) === true) continue;
      const into = -(b.vx * kx + b.vy * ky);
      if (into > 0) {
        b.vx += (1 + e) * into * kx;
        b.vy += (1 + e) * into * ky;
      } else {
        b.x += kx * 1e-6;
        b.y += ky * 1e-6;
      }
    }
    b.x = tidy(b.x) + 0;
    b.y = tidy(b.y) + 0;
    b.vx = tidy(b.vx) + 0;
    b.vy = tidy(b.vy) + 0;
    return bumps;
  };

  const drop = (from: Point, o: DropSetup = {}): Drop => {
    const g = o.gravity ?? H * 1.2;
    const top = o.fastest ?? H * 2;
    const steps = Math.round((o.until ?? 8) * PHYS_RATE);
    const keep = Math.max(0, 1 - (o.drag ?? 0.1) * dt);
    const marks = o.marks ?? [];
    const b: Body = { x: from[0], y: from[1], vx: o.speed?.[0] ?? 0, vy: o.speed?.[1] ?? 0 };
    const out: Drop = {
      end: 'time',
      hole: -1,
      time: 0,
      at: [b.x, b.y],
      marks: marks.map(() => -1),
      posts: (options.posts ?? []).map(() => -1),
      walls: walls.map(() => -1),
      track: [0, b.x, b.y],
    };
    // A gentle landing keeps nothing, so bodies roll down slopes.
    const soft = g * dt * 4;
    let t = 0;
    let gone = false;
    const setup: FlySetup = {
      bump(body, hit) {
        if (hit.out) {
          gone = true;
          out.end = hit.kind === 'hole' ? 'hole' : 'out';
          out.hole = hit.kind === 'hole' ? hit.index : -1;
          return;
        }
        let kind: Knock['kind'] = 'edge';
        let index = -1;
        let e = cushion;
        if (hit.kind === 'wall') {
          kind = 'wall';
          index = hit.index;
          e = wbounce[index];
        } else if (hit.kind === 'post') {
          const of = pof[hit.index];
          kind = of >= 0 ? 'wall' : 'post';
          index = of >= 0 ? of : -1 - of;
          e = pb[hit.index];
        }
        const seen = kind === 'wall' ? out.walls : kind === 'post' ? out.posts : null;
        if (seen && seen[index] < 0) seen[index] = t;
        const [kx, ky] = hit.normal;
        if (o.knock?.(body, { kind, index, normal: [kx, ky], t }) === true) return true;
        const into = -(body.vx * kx + body.vy * ky);
        if (into <= 0) return false;
        const back = (1 + (into < soft ? 0 : e)) * into;
        body.vx += back * kx;
        body.vy += back * ky;
        return true;
      },
    };
    let ax = b.x;
    let ay = b.y;
    let idle = 0;
    for (let i = 0; i < steps && !gone; i++) {
      t = (i + 1) * dt;
      b.vy += g * dt;
      b.vx *= keep;
      b.vy *= keep;
      const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (v > top) {
        b.vx *= top / v;
        b.vy *= top / v;
      }
      fly(b, dt, setup);
      for (let m = 0; m < marks.length; m++) {
        if (out.marks[m] >= 0) continue;
        const dx = b.x - marks[m].at[0];
        const dy = b.y - marks[m].at[1];
        const r = marks[m].r + R;
        if (dx * dx + dy * dy <= r * r) out.marks[m] = t;
      }
      if (i % 2 === 1) out.track.push(t, b.x, b.y);
      out.time = t;
      if (++idle === PHYS_RATE / 2) {
        const dx = b.x - ax;
        const dy = b.y - ay;
        if (!gone && dx * dx + dy * dy < (R * R) / 4) {
          out.end = 'rest';
          break;
        }
        ax = b.x;
        ay = b.y;
        idle = 0;
      }
    }
    if (out.track[out.track.length - 3] < out.time) out.track.push(out.time, b.x, b.y);
    out.at = [b.x, b.y];
    return out;
  };

  const cast = (
    spots: readonly (Point | null)[],
    body: number,
    dx: number,
    dy: number,
    from?: Point,
  ): Contact => {
    const p = from ?? spots[body] ?? [0, 0];
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const vx = dx / len;
    const vy = dy / len;
    kind = PHYS_NONE;
    which = -1;
    soon = (W + H) * 2;
    scanStatic(p[0], p[1], vx, vy, 0);
    let kk: number = kind;
    let kw = which;
    let kx = nx;
    let ky = ny;
    for (let j = 0; j < spots.length; j++) {
      const q = spots[j];
      if (!q || j === body) continue;
      const t = meetAt(q[0] - p[0], q[1] - p[1], vx, vy, 2 * R);
      if (t >= 0 && t < soon) {
        soon = t;
        kk = PHYS_BODY;
        kw = j;
      }
    }
    const at: Point = [p[0] + vx * soon, p[1] + vy * soon];
    let c: Point | null = null;
    if (kk === PHYS_BODY) c = spots[kw];
    else if (kk === PHYS_POST) c = [px[kw], py[kw]];
    if (c) {
      kx = at[0] - c[0];
      ky = at[1] - c[1];
      const d = Math.sqrt(kx * kx + ky * ky) || 1;
      kx /= d;
      ky /= d;
    } else if (kk === PHYS_NONE || kk === PHYS_HOLE || (kk === PHYS_EDGE && edges === 'open')) {
      kx = -vx;
      ky = -vy;
    }
    return {
      at,
      distance: soon,
      body: kk === PHYS_BODY ? kw : -1,
      hole: kk === PHYS_HOLE ? kw : -1,
      normal: [kx, ky],
    };
  };

  const clear = (
    spots: readonly (Point | null)[],
    a: Point,
    b: Point,
    ignore: readonly number[] = [],
  ) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) return true;
    for (let j = 0; j < spots.length; j++) {
      const q = spots[j];
      if (!q || ignore.includes(j)) continue;
      const t = meetAt(q[0] - a[0], q[1] - a[1], dx, dy, 2 * R);
      if (t >= 0 && t < 1) return false;
    }
    if (!nw && !np) return true;
    kind = PHYS_NONE;
    soon = 1;
    scanStatic(a[0], a[1], dx, dy, -1);
    return (kind as number) === PHYS_NONE || kind === PHYS_EDGE;
  };

  const free = (spots: readonly (Point | null)[], p: Point, ignore = -1) => {
    const [x, y] = p;
    if (edges !== 'none' && (x < R || y < R || x > W - R || y > H - R)) return false;
    if (x < 0 || y < 0 || x > W || y > H) return false;
    for (let j = 0; j < spots.length; j++) {
      const q = spots[j];
      if (!q || j === ignore) continue;
      const dx = q[0] - x;
      const dy = q[1] - y;
      if (dx * dx + dy * dy < 4 * R * R) return false;
    }
    for (let i = 0; i < nw; i++) {
      const s = clampShot((x - wx[i]) * wux[i] + (y - wy[i]) * wuy[i], 0, wlen[i]);
      const dx = x - (wx[i] + wux[i] * s);
      const dy = y - (wy[i] + wuy[i] * s);
      if (dx * dx + dy * dy < R * R) return false;
    }
    for (let i = 0; i < np; i++) {
      const dx = x - px[i];
      const dy = y - py[i];
      const rr = pr[i] + R;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    for (let i = 0; i < nh; i++) {
      const dx = x - hx[i];
      const dy = y - hy[i];
      if (dx * dx + dy * dy < hr[i] * hr[i]) return false;
    }
    const z = zoneAt(x, y);
    return z < 0 || !zones[z].out;
  };

  const place = (spots: readonly (Point | null)[], p: Point, ignore = -1): Point => {
    const home: Point = [tidy(p[0]), tidy(p[1])];
    if (free(spots, home, ignore)) return home;
    const gap = R / 2;
    const most = Math.ceil(long / gap);
    for (let ring = 1; ring <= most; ring++) {
      let best: Point | null = null;
      let near = Infinity;
      for (let i = -ring; i <= ring; i++)
        for (let j = -ring; j <= ring; j++) {
          if (Math.abs(i) !== ring && Math.abs(j) !== ring) continue;
          const d = i * i + j * j;
          if (d >= near) continue;
          const q: Point = [tidy(p[0] + i * gap), tidy(p[1] + j * gap)];
          if (free(spots, q, ignore)) {
            best = q;
            near = d;
          }
        }
      if (best) return best;
    }
    return home;
  };

  return {
    width: W,
    height: H,
    radius: R,
    reach,
    options,
    roll,
    fly,
    drop,
    cast,
    clear,
    free,
    place,
    powerFor,
    distanceFor,
  };
}
