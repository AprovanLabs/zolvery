// Things to finish by eye: some pieces are given, and the player sizes the last one.
import type { Random } from 'zolvery';

export type Task = 'pie' | 'tank' | 'flock' | 'bridge' | 'trail';
export type Pt = [number, number];

export const ROUNDS = 4;
/** Points for a piece that fits, and for one just outside the margin. */
export const FIT = 4;
export const NEAR = 1;
/** Spare leeway for a whole game, and the most one round may take. Each unused one is a point. */
export const LEEWAY = 4;
export const MOST = 2;
export const MAX = ROUNDS * FIT + LEEWAY;

export interface Round {
  task: Task;
  /** The right size for the last piece, in the units of the guess. */
  answer: number;
  min: number;
  max: number;
  start: number;
  /** How far off a guess may be with no leeway, in the task's measure. */
  tol: number;
  /** How much one leeway adds to that. */
  widen: number;
  /** The whole to be filled, in the task's measure. */
  whole: number;
  /** The pieces already given, in the task's measure. */
  parts: number[];
  /** Outlines and extra numbers each task reads its own way. */
  shapes: Pt[][];
  more: number[];
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function area(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

/** The part of an outline below the line y = level (y grows downward). */
export function below(pts: Pt[], level: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ina = a[1] >= level;
    if (ina) out.push(a);
    if (ina !== b[1] >= level) {
      const t = (level - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, level]);
    }
  }
  return out;
}

export const held = (pts: Pt[], level: number) => {
  const part = below(pts, level);
  return part.length < 3 ? 0 : area(part);
};

/** The waterline when an outline holds `amount`. */
export function levelFor(pts: Pt[], amount: number): number {
  const ys = pts.map((p) => p[1]);
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  for (let i = 0; i < 32; i++) {
    const m = (lo + hi) / 2;
    if (held(pts, m) > amount) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

export const FLOOR = 296;

const dist = (a: Pt, b: Pt) => Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);

export const length = (pts: Pt[]) => sum(pts.slice(1).map((p, i) => dist(pts[i], p)));

/** The stretch of a path from `from` to `to`, measured along it. */
export function stretch(pts: Pt[], from: number, to: number): Pt[] {
  const out: Pt[] = [];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const d = dist(a, b);
    const on = (t: number): Pt => [a[0] + ((b[0] - a[0]) * t) / d, a[1] + ((b[1] - a[1]) * t) / d];
    const s0 = Math.max(0, from - run);
    const s1 = Math.min(d, to - run);
    if (s1 > s0) {
      if (!out.length) out.push(on(s0));
      out.push(on(s1));
    }
    run += d;
  }
  return out;
}

/** What a guess measures: degrees, water, dots, or length. */
export function measure(r: Round, g: number): number {
  if (r.task === 'tank') return held(r.shapes[0], FLOOR - g);
  return g;
}

/** The guess that has a given measure. */
export function guessFor(r: Round, m: number): number {
  if (r.task === 'tank') return FLOOR - levelFor(r.shapes[0], Math.max(0, m));
  return m;
}

/** The exact amount missing. */
export const missing = (r: Round) => r.whole - sum(r.parts);

/** How far over (positive) or under a guess is. */
export const off = (r: Round, g: number) => measure(r, g) - missing(r);

/** Each leeway spent widens the margin by the same step. */
export const margin = (r: Round, leeway: number) => r.tol + leeway * r.widen;

export function points(r: Round, g: number, leeway = 0): number {
  const m = Math.abs(off(r, g));
  const room = margin(r, leeway);
  if (m <= room + 1e-6) return FIT;
  return m <= room + r.tol + 1e-6 ? NEAR : 0;
}

// Making rounds. Everything is drawn on a 320 by 320 square.

/** Cuts `total` into n uneven whole parts. */
function cut(random: Random, total: number, n: number): number[] {
  const w = Array.from({ length: n }, () => random.int(70, 130));
  const all = sum(w);
  const out = w.map((x) => Math.round((total * x) / all));
  out[n - 1] += total - sum(out);
  return out;
}

function pie(random: Random): Round {
  // The first slice already sits in the tin. The rest wait above it.
  const answer = random.int(60, 140);
  const parts = cut(random, 360 - answer, 3);
  return {
    task: 'pie',
    answer,
    min: 10,
    max: 360 - parts[0],
    start: 20,
    tol: 10,
    widen: 7,
    whole: 360,
    parts,
    shapes: [],
    // Where the seated slice starts, then how each loose slice is turned.
    more: [0, 1, 2].map(() => random.int(0, 359)),
  };
}

/** An outline from half widths at the top and bottom, with an optional belly. */
function vessel(cx: number, top: number, bottom: number, wt: number, wb: number, belly = 0): Pt[] {
  const mid = Math.round((top + bottom) / 2);
  const wm = Math.round((wt + wb) / 2 + belly);
  return [
    [cx - wt, top],
    [cx + wt, top],
    [cx + wm, mid],
    [cx + wb, bottom],
    [cx - wb, bottom],
    [cx - wm, mid],
  ];
}

function tank(random: Random): Round {
  for (;;) {
    const top = 84;
    const [wt, wb, belly] = random.pick([
      [58, 58, 0],
      [74, 42, 0],
      [44, 72, 0],
      [50, 50, 22],
      [66, 54, 12],
    ]);
    const body = vessel(214, top, FLOOR, wt, wb, belly);
    const line = random.int(112, 150);
    const whole = held(body, line);
    const n = random.int(1, 2);
    const wants = cut(random, Math.round((whole * random.int(35, 58)) / 100), n);
    const cups: Pt[][] = [];
    let y = n === 1 ? 120 : 64;
    let ok = true;
    for (const want of wants) {
      const w = random.int(n === 1 ? 38 : 30, 46);
      const taper = random.pick([0, 8, -6]);
      const h = Math.round(want / (2 * w));
      if (h < 26 || h > (n === 1 ? 160 : 100)) ok = false;
      cups.push(vessel(64, y, y + h, w + taper, w - taper));
      y += h + 28;
    }
    if (!ok) continue;
    const parts = cups.map(area);
    const answer = Math.round(FLOOR - levelFor(body, whole - sum(parts)));
    if (answer < 40) continue;
    return {
      task: 'tank',
      answer,
      min: 0,
      max: FLOOR - top,
      start: 10,
      tol: whole * 0.04,
      widen: whole * 0.03,
      whole,
      parts,
      shapes: [body, ...cups],
      more: [line],
    };
  }
}

/** Scatters n dots over a box without overlap. The first few stay put as n grows. */
export function scatter(n: number, seed: number, w: number, h: number, gap: number): Pt[] {
  let s = seed % 2147483647 || 1;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const cols = Math.floor(w / gap);
  const rows = Math.floor(h / gap);
  const cells: number[] = [];
  for (let i = 0; i < cols * rows; i++) cells.push(i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const slack = gap * 0.22;
  return cells
    .slice(0, n)
    .map((c) => [
      Math.round(((c % cols) + 0.5) * (w / cols) + (next() * 2 - 1) * slack),
      Math.round((Math.floor(c / cols) + 0.5) * (h / rows) + (next() * 2 - 1) * slack),
    ]);
}

export const FLOCK_MAX = 64;

function flock(random: Random): Round {
  const whole = random.int(42, 66);
  const given = random.int(12, 24);
  return {
    task: 'flock',
    answer: whole - given,
    min: 0,
    max: FLOCK_MAX,
    start: 5,
    tol: whole > 54 ? 4 : 3,
    widen: whole > 54 ? 3 : 2,
    whole,
    parts: [given],
    shapes: [],
    more: [random.int(1, 1e9), random.int(1, 1e9), random.int(1, 1e9)],
  };
}

function bridge(random: Random): Round {
  const whole = random.int(210, 250);
  const answer = random.int(55, 115);
  const n = answer > 90 ? 2 : random.int(2, 3);
  return {
    task: 'bridge',
    answer,
    min: 10,
    max: whole,
    start: 20,
    tol: whole * 0.04,
    widen: whole * 0.03,
    whole,
    parts: cut(random, whole - answer, n),
    shapes: [],
    more: [0, 1, 2].map(() => random.int(20, 70) * random.pick([1, -1])),
  };
}

function trail(random: Random): Round {
  // A bent trail. One straight ribbon covers its start, and the player covers the rest.
  for (;;) {
    const legs = random.int(3, 4);
    let low = random.next() < 0.5;
    const pts: Pt[] = [];
    for (let i = 0; i <= legs; i++) {
      const x = 36 + Math.round((236 * i) / legs) + (i && i < legs ? random.int(-18, 18) : 0);
      pts.push([x, low ? random.int(120, 160) : random.int(40, 80)]);
      low = !low;
    }
    const whole = length(pts);
    const part = Math.round((whole * random.int(40, 62)) / 100);
    const answer = Math.round(whole - part);
    if (part > 270 || answer < 90 || answer > 220) continue;
    return {
      task: 'trail',
      answer,
      min: 10,
      max: 280,
      start: 30,
      tol: whole * 0.05,
      widen: whole * 0.03,
      whole,
      parts: [part],
      shapes: [pts],
      more: [],
    };
  }
}

const MAKERS: Record<Task, (r: Random) => Round> = { pie, tank, flock, bridge, trail };

export const TASKS = Object.keys(MAKERS) as Task[];

export const makeRound = (task: Task, random: Random) => MAKERS[task](random);

/** A pie, a tank, a flock, and one more, in any order. */
export function makeRounds(random: Random): Round[] {
  const extra = random.pick<Task>(['bridge', 'trail']);
  return random.shuffle<Task>(['pie', 'tank', 'flock', extra]).map((t) => makeRound(t, random));
}
