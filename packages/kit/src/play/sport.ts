// Pieces for real-time team sports: match flow, a field with two ends, and
// flights through the air. `teamSport` in team.ts builds on them. No Date, no DOM.

import type { Random, Result, Seat } from '../api';
import { teamOf } from '../runtime/teams';
import { clampTo, leaders, roundTo } from './pad';
import {
  type Arena,
  type ArenaOptions,
  arena,
  type Body,
  outlineWalls,
  type Point,
} from './physics';

/** One of the two sides of a team sport. Side 0 defends the left end. */
export type SportSide = number;

/** Anything with a place on the field. */
export interface SportSpot {
  x: number;
  y: number;
}

/** Distance between two places on the field. */
export function gapBetween(a: SportSpot, b: SportSpot): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Distance from `p` to the nearest point of the line from `a` to `b`. */
export function gapToLine(p: SportSpot, a: SportSpot, b: SportSpot): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy || 1;
  const u = clampTo(((p.x - a.x) * dx + (p.y - a.y) * dy) / len, 0, 1);
  const ex = a.x + dx * u - p.x;
  const ey = a.y + dy * u - p.y;
  return Math.sqrt(ex * ex + ey * ey);
}

/** The side of each of `seats` seats, taking turns: 0, 1, 0, 1 and so on. */
export const alternateSides = (seats: number, count = 2): SportSide[] =>
  Array.from({ length: seats }, (_, i) => teamOf(i, count));

/** The seats playing for the side or sides with the highest score. `sides` gives each seat's side. */
export function sideWinners(scores: readonly number[], sides: readonly SportSide[]): Seat[] {
  const top = leaders(scores);
  return sides.flatMap((side, seat) => (top.includes(side) ? [seat] : []));
}

/** Chance for computer players, kept in state and drawn afresh when play changes. The first runs from -1 to 1. */
export const drawLuck = (random: Random): [number, number, number] => [
  roundTo(random.next() * 2 - 1),
  roundTo(random.next()),
  roundTo(random.next()),
];

// Match flow

export interface SportFlowOptions {
  /** Steps a second. Defaults to 60. */
  rate?: number;
  /** Longest match in seconds, stoppages included. Defaults to 300. */
  longest?: number;
  /** Seconds before play starts. Defaults to 0.8. */
  ready?: number;
  /** Seconds of pause after a score. Defaults to 1.7. */
  pause?: number;
  /** Seconds of overtime when time runs out level. 0 ends in a draw. Defaults to 0. */
  overtime?: number;
  /** Whether the first score in overtime wins. Defaults to true. */
  sudden?: boolean;
  /** Points a side must lead by to win on reaching the goal. Defaults to 1. */
  by?: number;
}

/** Where a match stands. Spread it into state. */
export interface SportFlow {
  /** Score that wins. 0 plays on until time runs out. */
  goal: number;
  /** One score per side. */
  scores: number[];
  /** Steps left on the clock, or -1 without a clock. */
  clock: number;
  /** Whether overtime is on. */
  extra: boolean;
  phase: 'ready' | 'play' | 'pause';
  wait: number;
  /** The side the latest call or score is about, or -1. */
  last: SportSide;
  /** The call showing now, such as `goal` or `extra`. */
  call: string;
  show: number;
  /** Steps played. */
  t: number;
  over: boolean;
}

/** What a step of match flow allows. On `restart`, set the field up again. */
export type SportPhase = 'ready' | 'play' | 'pause' | 'restart' | 'over';

export interface SportClock {
  readonly rate: number;
  /** For `realtime.maxSteps`. */
  readonly maxSteps: number;
  /** Whole steps in `seconds`. */
  steps(seconds: number): number;
  start(o: { goal?: number; seconds?: number; sides?: number }): SportFlow;
  /** Advances one step. While `busy`, such as during a shot, the end of time waits. */
  tick(s: SportFlow, busy?: boolean): SportPhase;
  /** Adds points and pauses play. Ends the match when this wins it. */
  score(s: SportFlow, side: SportSide, points?: number, call?: string): void;
  /** Stops play for a while, then restarts. */
  pause(s: SportFlow, call?: string, side?: SportSide, seconds?: number): void;
  /** Holds everyone still before play goes on. */
  ready(s: SportFlow, seconds?: number): void;
  say(s: SportFlow, call: string, side?: SportSide, seconds?: number): void;
  /** The result once over. `sides` gives each seat's side when a side has several seats. */
  end(s: SportFlow, sides?: readonly SportSide[]): Result | null;
}

/** Score target, clock, overtime, pauses, and calls for a real-time match. Create it once. */
export function sportClock(o: SportFlowOptions = {}): SportClock {
  const rate = o.rate ?? 60;
  const steps = (seconds: number) => Math.round(seconds * rate);
  const maxSteps = Math.min(18000, steps(o.longest ?? 300));
  const readyFor = steps(o.ready ?? 0.8);
  const pauseFor = steps(o.pause ?? 1.7);
  const extraFor = steps(o.overtime ?? 0);
  const sudden = o.sudden ?? true;
  const by = o.by ?? 1;
  const say = (s: SportFlow, call: string, side = -1, seconds = 1.5) => {
    s.call = call;
    s.last = side;
    s.show = steps(seconds);
  };
  const stop = (s: SportFlow, call: string, side: SportSide, n: number) => {
    s.call = call;
    s.last = side;
    s.show = n;
    s.phase = 'pause';
    s.wait = n;
  };
  return {
    rate,
    maxSteps,
    steps,
    start({ goal = 0, seconds = 0, sides = 2 }) {
      return {
        goal,
        scores: Array.from({ length: sides }, () => 0),
        clock: seconds > 0 ? steps(seconds) : -1,
        extra: false,
        phase: readyFor > 0 ? 'ready' : 'play',
        wait: readyFor,
        last: -1,
        call: '',
        show: 0,
        t: 0,
        over: false,
      };
    },
    tick(s, busy = false) {
      if (s.over) return 'over';
      s.t++;
      if (s.t >= maxSteps - 1) {
        s.over = true;
        return 'over';
      }
      if (s.show > 0 && --s.show === 0) s.call = '';
      if (s.phase === 'pause') return --s.wait <= 0 ? 'restart' : 'pause';
      if (s.phase === 'ready') {
        if (--s.wait <= 0) s.phase = 'play';
        return 'ready';
      }
      if (s.clock > 0) s.clock--;
      else if (s.clock === 0 && !busy) {
        if (leaders(s.scores).length === 1 || s.extra || !extraFor) {
          s.over = true;
          return 'over';
        }
        s.extra = true;
        s.clock = extraFor;
        say(s, 'extra');
      }
      return 'play';
    },
    score(s, side, points = 1, call = 'goal') {
      s.scores[side] += points;
      stop(s, call, side, pauseFor);
      let rival = -Infinity;
      for (let i = 0; i < s.scores.length; i++)
        if (i !== side) rival = Math.max(rival, s.scores[i]);
      const lead = s.scores[side] - rival;
      if (
        (s.goal > 0 && s.scores[side] >= s.goal && lead >= by) ||
        (s.extra && sudden) ||
        (s.clock === 0 && lead !== 0)
      )
        s.over = true;
    },
    pause: (s, call = '', side = -1, seconds) =>
      stop(s, call, side, seconds === undefined ? pauseFor : steps(seconds)),
    ready(s, seconds) {
      s.wait = seconds === undefined ? readyFor : steps(seconds);
      s.phase = s.wait > 0 ? 'ready' : 'play';
    },
    say,
    end: (s, sides) =>
      s.over ? { winners: sides ? sideWinners(s.scores, sides) : leaders(s.scores) } : null,
  };
}

// The field

/**
 * An area runners stay out of, given for side 0's end and mirrored at the
 * other unless `once`. `from` and `to` are distances from the end, and `across`
 * is measured from the middle line.
 */
export type CourtBlock =
  | { from: number; to: number; half: number; across?: number; once?: boolean }
  | { at: number; across?: number; r: number; once?: boolean };

export interface CourtOptions {
  /** Length, from one end to the other. Draw it wider than tall. */
  width: number;
  height: number;
  /** Radius of rounded corners. */
  corner?: number;
  /** Distance of each goal from its end. Defaults to 0. */
  line?: number;
  /** Areas runners can't enter. Boxes are grown by a runner's radius unless `tight`. */
  blocks?: readonly CourtBlock[];
  /** Whether boxes in `blocks` already include a runner's radius. */
  tight?: boolean;
  /** Keeps each side's runners in their own half, this far from the middle line. */
  halves?: number | boolean;
}

export interface Court {
  readonly width: number;
  readonly height: number;
  readonly corner: number;
  readonly line: number;
  /** Middle of the field. */
  readonly cx: number;
  readonly mid: number;
  /** 1 when `side` attacks to the right, else -1. */
  way(side: SportSide): number;
  /** The x at distance `d` from `side`'s own end. */
  at(side: SportSide, d: number): number;
  /** How far `x` is from `side`'s own end. */
  depth(side: SportSide, x: number): number;
  /** A place `d` from `side`'s end and `across` from the middle, turned half round for side 1. */
  spot(side: SportSide, d: number, across?: number): SportSpot;
  /** The goal `side` attacks. */
  goal(side: SportSide): SportSpot;
  /** The goal `side` defends. */
  home(side: SportSide): SportSpot;
  /** The side whose half `x` lies in. */
  half(x: number): SportSide;
  /** Moves something of radius `r` inside the edges. */
  fence(b: SportSpot, r: number): void;
  /** Moves a runner of radius `r` to where it may stand. */
  keep(b: SportSpot, r: number, side?: SportSide): void;
  /** Where to head from `from` to reach `to` around round blocks. `to` itself when the way is clear. */
  around(from: SportSpot, to: SportSpot, r: number): SportSpot;
  /** Corners of the outline, for drawing or walls. */
  outline(): Point[];
  /** An `arena` that fits this field, for `fly()`. */
  arena(o: Omit<ArenaOptions, 'width' | 'height'>): Arena;
}

const COURT_ARC: Point[] = [
  [1, 0],
  [0.924, 0.383],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0.383, 0.924],
  [0, 1],
];

/** A field with an end for each side. Create it once at the top of a file. */
export function court(o: CourtOptions): Court {
  const { width: W, height: H } = o;
  const c = o.corner ?? 0;
  const line = o.line ?? 0;
  const cx = W / 2;
  const mid = H / 2;
  const way = (side: SportSide) => (side ? -1 : 1);
  const at = (side: SportSide, d: number) => (side ? W - d : d);
  const depth = (side: SportSide, x: number) => (side ? W - x : x);
  const gap = o.halves === undefined || o.halves === false ? -1 : o.halves === true ? 0 : o.halves;
  const blocks: { side: number; b: CourtBlock }[] = [];
  for (const b of o.blocks ?? []) {
    blocks.push({ side: 0, b });
    if (!b.once) blocks.push({ side: 1, b });
  }
  const fence = (b: SportSpot, r: number) => {
    b.x = clampTo(b.x, r, W - r);
    b.y = clampTo(b.y, r, H - r);
    if (c <= 0) return;
    const ox = clampTo(b.x, c, W - c);
    const oy = clampTo(b.y, c, H - c);
    const dx = b.x - ox;
    const dy = b.y - oy;
    const most = Math.max(0, c - r);
    const d2 = dx * dx + dy * dy;
    if (d2 > most * most) {
      const f = most / Math.sqrt(d2);
      b.x = ox + dx * f;
      b.y = oy + dy * f;
    }
  };
  const outline = (): Point[] => {
    if (c <= 0)
      return [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ];
    const out: Point[] = [];
    for (const [a, b] of COURT_ARC) out.push([W - c + a * c, c - b * c]);
    for (const [a, b] of COURT_ARC) out.push([c - b * c, c - a * c]);
    for (const [a, b] of COURT_ARC) out.push([c - a * c, H - c + b * c]);
    for (const [a, b] of COURT_ARC) out.push([W - c + b * c, H - c + a * c]);
    return out;
  };
  return {
    width: W,
    height: H,
    corner: c,
    line,
    cx,
    mid,
    way,
    at,
    depth,
    spot: (side, d, across = 0) => ({ x: at(side, d), y: mid + across * way(side) }),
    goal: (side) => ({ x: at(1 - side, line), y: mid }),
    home: (side) => ({ x: at(side, line), y: mid }),
    half: (x) => (x < cx ? 0 : 1),
    fence,
    keep(b, r, side) {
      fence(b, r);
      if (gap >= 0 && side !== undefined) {
        const most = cx - gap - r;
        if (depth(side, b.x) > most) b.x = at(side, most);
      }
      for (const { side: end, b: k } of blocks) {
        const y = mid + (k.across ?? 0) * way(end);
        if ('r' in k) {
          const x = at(end, k.at);
          const dx = b.x - x;
          const dy = b.y - y;
          const least = k.r + r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= least * least) continue;
          const d = Math.sqrt(d2);
          if (d < 1e-6) b.y = y + least;
          else {
            b.x = x + (dx / d) * least;
            b.y = y + (dy / d) * least;
          }
          continue;
        }
        const grow = o.tight ? 0 : r;
        const back = k.from <= 0 ? -Infinity : k.from - grow;
        const front = k.to + grow;
        const half = k.half + grow;
        const d = depth(end, b.x);
        const off = Math.abs(b.y - y);
        if (d < front && d > back && off < half) {
          const out = Math.min(front - d, d - back);
          if (out < half - off) b.x = at(end, front - d <= d - back ? front : back);
          else b.y = y + (b.y < y ? -half : half);
        }
      }
    },
    around(from, to, r) {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1) return to;
      let soon = d;
      let out = to;
      for (const { side: end, b: k } of blocks) {
        if (!('r' in k)) continue;
        const x = at(end, k.at);
        const y = mid + (k.across ?? 0) * way(end);
        const along = ((x - from.x) * dx + (y - from.y) * dy) / d;
        if (along <= 0 || along >= soon) continue;
        const off = ((x - from.x) * -dy + (y - from.y) * dx) / d;
        const clear = k.r + r;
        if (Math.abs(off) >= clear) continue;
        soon = along;
        const turn = off > 0 ? -1 : 1;
        const by = clear + r * 0.5;
        out = { x: x + (-dy / d) * by * turn, y: y + (dx / d) * by * turn };
      }
      return out;
    },
    outline,
    arena(a) {
      if (c <= 0) return arena({ ...a, width: W, height: H });
      return arena({
        ...a,
        width: W,
        height: H,
        edges: 'none',
        walls: [...outlineWalls(outline()), ...(a.walls ?? [])],
      });
    },
  };
}

// Contact

/** Collects what a moving body could meet in one step, keeping the soonest. For `FlySetup.meet`. */
export interface Sweep {
  /** Tests a circle at (x, y). */
  circle(x: number, y: number, r: number, index: number): void;
  /** Tests crossing the line at `x` going in direction `way`, between `lo` and `hi` in y. */
  cross(x: number, way: number, lo: number, hi: number, index: number): void;
  found(): { t: number; index: number; normal: Point } | null;
}

/** Starts looking for what `body` meets within `within` seconds. */
export function sweep(body: Body, within: number): Sweep {
  let soon = within;
  let found: { t: number; index: number; normal: Point } | null = null;
  const v2 = body.vx * body.vx + body.vy * body.vy;
  return {
    circle(x, y, r, index) {
      const dx = x - body.x;
      const dy = y - body.y;
      const c = dx * dx + dy * dy - r * r;
      let t = 0;
      if (c > 0) {
        const along = dx * body.vx + dy * body.vy;
        if (along <= 0) return;
        const disc = along * along - v2 * c;
        if (disc < 0) return;
        t = c / (along + Math.sqrt(disc));
        if (t > soon) return;
      }
      soon = t;
      found = { t, index, normal: [0, 0] };
    },
    cross(x, way, lo, hi, index) {
      const closing = body.vx * way;
      if (closing <= 0) return;
      const gap = (x - body.x) * way;
      const t = gap / closing;
      if (gap < 0 || t > soon) return;
      const y = body.y + body.vy * t;
      if (y > lo && y < hi) {
        soon = t;
        found = { t, index, normal: [0, 0] };
      }
    },
    found: () => found,
  };
}

// Flight through the air

/** A body with height `z` above the ground. */
export interface AirBody extends Body {
  z: number;
  vz: number;
  /** Sideways pull that bends the path, in units a second each second. Positive bends clockwise on screen. */
  bend?: number;
}

export interface LobOptions {
  /** Seconds in the air. */
  time: number;
  /** Height on arrival. Defaults to 0. */
  z?: number;
  /** How far the path bows to the right at its middle. Negative bows left. */
  curve?: number;
  /** Something to clear on the way, such as a net at `x` of height `z`. Lengthens `time` as needed. */
  over?: { x: number; z: number };
}

export interface Arcs {
  readonly gravity: number;
  /** Sends `b` to arrive at (x, y). Returns the seconds it will take. */
  lob(b: AirBody, x: number, y: number, o: LobOptions): number;
  /** Moves `b` one step. True on the step it reaches the ground. */
  step(b: AirBody): boolean;
  /** Seconds until `b` comes down to height `z`. */
  left(b: AirBody, z?: number): number;
  /** Where `b` will be after `seconds`, or when it lands. */
  after(b: AirBody, seconds?: number): { x: number; y: number; z: number };
  /** Height of `b` as it crosses `x`, or -1 when it won't. */
  heightAt(b: AirBody, x: number): number;
}

/** Flights with height and curve, for lobs, shots at a hoop, and thrown discs. */
export function arcs(
  o: {
    /** Pull of gravity in units a second each second. Defaults to 900. */
    gravity?: number;
    rate?: number;
    /** Share of falling speed kept in a bounce. 0 stops on landing. Defaults to 0. */
    bounce?: number;
    /** Share of ground speed kept in a bounce. Defaults to 0.7. */
    keep?: number;
  } = {},
): Arcs {
  const G = o.gravity ?? 900;
  const dt = 1 / (o.rate ?? 60);
  const bounce = o.bounce ?? 0;
  const keep = o.keep ?? 0.7;
  // The pull acts across the direction of travel at launch, stored as acceleration.
  const pull = (b: AirBody): Point => {
    if (!b.bend) return [0, 0];
    const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
    return [(-b.vy / v) * b.bend, (b.vx / v) * b.bend];
  };
  const left = (b: AirBody, z = 0) => {
    const d = b.vz * b.vz + 2 * G * (b.z - z);
    return d < 0 ? 0 : Math.max(0, (b.vz + Math.sqrt(d)) / G);
  };
  const after = (b: AirBody, seconds = left(b)) => {
    let { x, y, vx, vy } = b;
    if (b.bend) {
      const n = Math.ceil(seconds / dt - 1e-9);
      for (let i = 0; i < n; i++) {
        const h = Math.min(dt, seconds - i * dt);
        const v = Math.sqrt(vx * vx + vy * vy) || 1;
        const ax = (-vy / v) * b.bend;
        const ay = (vx / v) * b.bend;
        vx += ax * h;
        vy += ay * h;
        x += vx * h;
        y += vy * h;
      }
    } else {
      x += vx * seconds;
      y += vy * seconds;
    }
    return { x, y, z: Math.max(0, b.z + b.vz * seconds - 0.5 * G * seconds * seconds) };
  };
  return {
    gravity: G,
    lob(b, x, y, l) {
      const z = l.z ?? 0;
      let t = Math.max(dt, l.time);
      const dx = x - b.x;
      const dy = y - b.y;
      if (l.over && dx) {
        const u = (l.over.x - b.x) / dx;
        if (u > 0 && u < 1) {
          const need = l.over.z - (b.z * (1 - u) + z * u);
          if (need > 0) t = Math.max(t, Math.sqrt(need / (0.5 * G * u * (1 - u))));
        }
      }
      b.vz = roundTo((z - b.z) / t + 0.5 * G * t);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (l.curve && d > 1) {
        // A circular arc through both ends. `curve` is the height of its bow.
        const s = clampTo(l.curve, -d / 2, d / 2);
        const a = Math.abs(s);
        const R = (d * d) / 4 / (2 * a) + a / 2;
        const sign = s > 0 ? 1 : -1;
        // Tangent at the start, leaning to the side of the bow.
        const ux = dx / d;
        const uy = dy / d;
        const cosH = (R - a) / R;
        const sinH = d / 2 / R;
        const tx = ux * cosH - uy * sinH * sign;
        const ty = uy * cosH + ux * sinH * sign;
        // Length of the arc from a rational approximation of the half angle.
        const q = sinH / (1 + cosH);
        const q2 = q * q;
        const halfAngle =
          2 * q * (1 - q2 / 3 + (q2 * q2) / 5 - (q2 * q2 * q2) / 7 + (q2 * q2 * q2 * q2) / 9);
        const v = (2 * halfAngle * R) / t;
        b.vx = roundTo(tx * v);
        b.vy = roundTo(ty * v);
        b.bend = roundTo((-sign * v * v) / R);
      } else {
        b.vx = roundTo(dx / t);
        b.vy = roundTo(dy / t);
        if (b.bend) b.bend = 0;
      }
      return t;
    },
    step(b) {
      if (b.z <= 0 && b.vz <= 0) return false;
      const [ax, ay] = pull(b);
      b.vx += ax * dt;
      b.vy += ay * dt;
      b.x = roundTo(b.x + b.vx * dt);
      b.y = roundTo(b.y + b.vy * dt);
      b.z += b.vz * dt - 0.5 * G * dt * dt;
      b.vz -= G * dt;
      let down = false;
      if (b.z <= 0) {
        b.z = 0;
        down = true;
        b.vz = bounce > 0 && -b.vz * bounce > 40 ? -b.vz * bounce : 0;
        const k = bounce > 0 ? keep : 0;
        b.vx *= k;
        b.vy *= k;
        if (b.bend) b.bend = 0;
      }
      b.z = roundTo(b.z);
      b.vz = roundTo(b.vz);
      b.vx = roundTo(b.vx);
      b.vy = roundTo(b.vy);
      return down;
    },
    left,
    after,
    heightAt(b, x) {
      if (!b.vx) return -1;
      const t = (x - b.x) / b.vx;
      return t < 0 || t > left(b) ? -1 : after(b, t).z;
    },
  };
}
