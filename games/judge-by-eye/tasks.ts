// The things players judge by eye, and how close counts as close.
import type { Random } from 'zolvery';

export type Task = 'hinge' | 'pour' | 'flock' | 'rope' | 'size' | 'balance';
export type Pt = [number, number];

export const ROUNDS = 4;
export const TOP = 5;

export interface Round {
  task: Task;
  /** The right answer, in the units of the guess. */
  answer: number;
  /** The range a guess may take, and where it starts. */
  min: number;
  max: number;
  start: number;
  step: number;
  /** Outline points, rope points, flock positions, or weights as [x, weight]. */
  pts: Pt[];
  /** Extra numbers each task reads its own way. */
  more: number[];
}

/** Largest miss that still earns 5, 4, 3, 2, and 1 points. */
export const BANDS: Record<Task, number[]> = {
  // degrees
  hinge: [3, 6, 10, 15, 22],
  // percent of the jug away from half
  pour: [1.5, 3, 5, 8, 12],
  // percent of the flock
  flock: [5, 10, 16, 24, 35],
  // percent of the length
  rope: [4, 8, 13, 20, 30],
  // percent of the area
  size: [5, 10, 16, 25, 38],
  // percent of the beam
  balance: [1.5, 3, 5, 8, 12],
};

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

export const filled = (pts: Pt[], level: number) => {
  const part = below(pts, level);
  return part.length < 3 ? 0 : area(part) / area(pts);
};

export function length(pts: Pt[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    n += Math.sqrt(dx * dx + dy * dy);
  }
  return n;
}

/** How far off a guess is, in the unit of the task's bands. */
export function miss(r: Round, guess: number): number {
  const d = Math.abs(guess - r.answer);
  switch (r.task) {
    case 'hinge':
      return d;
    case 'pour':
      return Math.abs(filled(r.pts, guess) - 0.5) * 100;
    case 'flock':
    case 'rope':
      return (d / r.answer) * 100;
    case 'size':
      return (Math.abs(Math.PI * guess * guess - area(r.pts)) / area(r.pts)) * 100;
    case 'balance':
      return (d / BEAM) * 100;
  }
}

export function points(r: Round, guess: number): number {
  const m = miss(r, guess);
  const k = BANDS[r.task].findIndex((b) => m <= b + 1e-9);
  return k < 0 ? 0 : TOP - k;
}

// Making rounds. Everything is drawn on a 320 by 320 square.

export const BEAM = 280;
export const BEAM_LEFT = 20;

function hinge(random: Random): Round {
  let a = random.int(28, 152);
  if (Math.abs(a - 90) < 8) a += 16;
  // Base directions of the sample and of the copy, and which way each opens.
  const base = random.int(0, 359);
  const turn = (base + random.int(70, 290)) % 360;
  const way = random.pick([1, -1]);
  return {
    task: 'hinge',
    answer: a,
    min: 5,
    max: 175,
    start: a > 90 ? 30 : 150,
    step: 1,
    pts: [],
    more: [base, turn, way, random.next() < 0.5 ? way : -way],
  };
}

function pour(random: Random): Round {
  // A jug from stacked widths, narrow at one end and wide at the other.
  const top = 40;
  const bottom = 280;
  const rows = 6;
  const flip = random.next() < 0.5;
  const style = random.int(0, 2);
  const widths: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = (flip ? rows - i : i) / rows;
    let w: number;
    if (style === 0) w = 30 + 95 * t;
    else if (style === 1) w = t < 0.4 ? 28 + 20 * t : 70 + 60 * Math.min(1, (t - 0.4) * 3);
    else w = 40 + 85 * (1 - Math.abs(t - 0.7) * 1.6);
    widths.push(Math.round(Math.max(24, w + random.int(-4, 4))));
  }
  const lean = random.int(-14, 14);
  const right: Pt[] = [];
  const left: Pt[] = [];
  widths.forEach((w, i) => {
    const y = top + ((bottom - top) * i) / rows;
    const mid = 160 + Math.round((lean * (i - rows / 2)) / 3);
    right.push([mid + w, y]);
    left.push([mid - w, y]);
  });
  const pts = right.concat(left.reverse());
  let lo = top;
  let hi = bottom;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (filled(pts, m) > 0.5) lo = m;
    else hi = m;
  }
  return {
    task: 'pour',
    answer: Math.round((lo + hi) / 2),
    min: top,
    max: bottom,
    start: bottom - 20,
    step: 1,
    pts,
    more: [],
  };
}

export const FLOCK_MAX = 90;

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

function flock(random: Random): Round {
  const n = random.int(22, 58);
  return {
    task: 'flock',
    answer: n,
    min: 1,
    max: FLOCK_MAX,
    start: 10,
    step: 1,
    pts: [],
    more: [random.int(1, 1e9), random.int(1, 1e9), n],
  };
}

function rope(random: Random): Round {
  // A meander that always heads right, so it never crosses itself.
  for (;;) {
    const legs = random.int(3, 6);
    const span = random.int(90, 170);
    const swing = random.int(40, 90);
    let x = 160 - span / 2;
    let y = 115 + random.int(-40, 40);
    const pts: Pt[] = [[Math.round(x), y]];
    let up = y > 115;
    for (let i = 0; i < legs; i++) {
      x += (span / legs) * (0.5 + random.next());
      const dy = swing * (0.5 + random.next() * 0.8);
      if (y - dy < 35 && up) up = false;
      else if (y + dy > 195 && !up) up = true;
      y = Math.max(35, Math.min(195, y + (up ? -dy : dy)));
      up = !up;
      pts.push([Math.round(x), Math.round(y)]);
    }
    // Scale to a length chosen across a wide range, centered in the upper box.
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const raw = length(pts);
    const room = Math.min(250 / (x1 - x0), 170 / Math.max(1, y1 - y0)) * raw;
    const goal = Math.min(room, random.int(120, 270));
    if (goal < 120) continue;
    const k = goal / raw;
    const fit: Pt[] = pts.map(([px, py]) => [
      Math.round(160 + (px - (x0 + x1) / 2) * k),
      Math.round(112 + (py - (y0 + y1) / 2) * k),
    ]);
    return {
      task: 'rope',
      answer: Math.round(length(fit)),
      min: 20,
      max: 280,
      start: 50,
      step: 2,
      pts: fit,
      more: [],
    };
  }
}

function size(random: Random): Round {
  // An irregular outline around a center in the upper half.
  const RING: Pt[] = [
    [100, 0],
    [87, 50],
    [50, 87],
    [0, 100],
    [-50, 87],
    [-87, 50],
    [-100, 0],
    [-87, -50],
    [-50, -87],
    [0, -100],
    [50, -87],
    [87, -50],
  ];
  const every = random.pick([1, 2, 3, 4]);
  const from = random.int(0, 11);
  const wide = random.int(60, 115);
  const tall = random.int(45, 68);
  const rough = every === 1 ? 30 : 18;
  const pts: Pt[] = [];
  for (let i = 0; i < 12; i += every) {
    const [ux, uy] = RING[(from + i) % 12];
    const k = 100 - random.int(0, rough) * (i % 2 ? 1.4 : 0.6);
    pts.push([Math.round(160 + (ux * wide * k) / 10000), Math.round(85 + (uy * tall * k) / 10000)]);
  }
  // Keep every outline within reach of the circle.
  const raw = Math.sqrt(area(pts) / Math.PI);
  const goal = Math.max(34, Math.min(60, raw));
  const k = goal / raw;
  const fit: Pt[] = pts.map(([x, y]) => [
    Math.round(160 + (x - 160) * k),
    Math.round(85 + (y - 85) * k),
  ]);
  const r = Math.round(Math.sqrt(area(fit) / Math.PI));
  return {
    task: 'size',
    answer: r,
    min: 10,
    max: 78,
    start: r > 46 ? 18 : 72,
    step: 1,
    pts: fit,
    more: [],
  };
}

function balance(random: Random): Round {
  for (;;) {
    const n = random.int(3, 4);
    const slots = random.shuffle([0, 1, 2, 3, 4, 5, 6]).slice(0, n);
    const pts: Pt[] = slots
      .sort((a, b) => a - b)
      .map((s) => [BEAM_LEFT + 20 + s * 40 + random.int(-6, 6), random.int(1, 5)]);
    const mass = pts.reduce((m, p) => m + p[1], 0);
    const mid = Math.round(pts.reduce((m, p) => m + p[0] * p[1], 0) / mass);
    if (Math.abs(mid - 160) < 18 || mass < 7) continue;
    return {
      task: 'balance',
      answer: mid,
      min: BEAM_LEFT,
      max: BEAM_LEFT + BEAM,
      start: mid > 160 ? 70 : 250,
      step: 1,
      pts,
      more: [],
    };
  }
}

const MAKERS: Record<Task, (r: Random) => Round> = { hinge, pour, flock, rope, size, balance };

export const makeRound = (task: Task, random: Random) => MAKERS[task](random);

/** An angle, a half, a count, and one more, in any order. */
export function makeRounds(random: Random): Round[] {
  const extra = random.pick<Task>(['rope', 'size', 'balance']);
  return random.shuffle<Task>(['hinge', 'pour', 'flock', extra]).map((t) => makeRound(t, random));
}
