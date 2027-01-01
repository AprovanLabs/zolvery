// A valley seen from above, and the painting of it from one spot.
import { distanceToPath, inPolygon, type Point, roundCorners } from 'zolvery';

/** The map's size in paces. */
export const MAP = { w: 400, h: 300 };
/** The painting's size, its horizon, and half the angle it takes in. */
export const CANVAS = { w: 400, h: 220, horizon: 108, half: 40 };
/** Paces above the ground that the painter looks from. */
const EYE = 26;
const RAD = Math.PI / 180;
const PER_DEGREE = CANVAS.w / (2 * CANVAS.half);
const FOCAL = PER_DEGREE / RAD;
const NEAR = 12;

export const KINDS = [
  'tower',
  'windmill',
  'oak',
  'pine',
  'cottage',
  'lighthouse',
  'tent',
  'well',
  'obelisk',
] as const;
export type Kind = (typeof KINDS)[number];

/** Height of each kind in paces, and its width as a share of its height. */
export const SIZE: Record<Kind, [tall: number, wide: number]> = {
  tower: [52, 0.5],
  windmill: [54, 0.75],
  oak: [42, 0.85],
  pine: [46, 0.6],
  cottage: [34, 0.95],
  lighthouse: [58, 0.4],
  tent: [28, 1],
  well: [28, 0.8],
  obelisk: [46, 0.35],
};

export const HILLS = ['round', 'peak', 'mesa'] as const;
export type HillShape = (typeof HILLS)[number];

export interface Mark {
  kind: Kind;
  x: number;
  y: number;
}
export interface Hill {
  shape: HillShape;
  x: number;
  y: number;
  /** Radius of its foot. */
  r: number;
  tall: number;
}
export interface Valley {
  marks: Mark[];
  hills: Hill[];
  /** Corners of the lake, smoothed by `shore`. */
  lake: Point[];
}
/** Where the painter stood and the way they faced, in degrees clockwise from the right. */
export interface Stand {
  x: number;
  y: number;
  facing: number;
}
export interface Puzzle {
  valley: Valley;
  stand: Stand;
  /** Five places offered as a hint, one of them the painter's. */
  spots: Point[];
}

/** Something standing in a painting: its middle, its foot, and its height. */
export interface Painted<K = Kind> {
  kind: K;
  x: number;
  y: number;
  tall: number;
  wide: number;
}
/** A painting as shapes, the farthest first. */
export interface Painting {
  marks: Painted[];
  hills: Painted<HillShape>[];
  lake: number[];
}

export const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
export const bearing = (from: { x: number; y: number }, to: { x: number; y: number }) =>
  Math.atan2(to.y - from.y, to.x - from.x) / RAD;
/** An angle brought between -180 and 180. */
export const turn = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
export const ahead = (s: Stand, by: number, off = 0): Point => [
  s.x + Math.cos((s.facing + off) * RAD) * by,
  s.y + Math.sin((s.facing + off) * RAD) * by,
];

export const shore = (lake: readonly Point[]) => roundCorners(lake, 30, { steps: 4 });

/** Whether a painter could stand here: on the map, off the water and the hills. */
export function standable(v: Valley, x: number, y: number, edge = 10): boolean {
  if (x < edge || y < edge || x > MAP.w - edge || y > MAP.h - edge) return false;
  if (inPolygon(v.lake, x, y) || distanceToPath([x, y], v.lake) < 6) return false;
  return v.hills.every((h) => apart(h, { x, y }) > h.r + 4);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Where a thing of `tall` paces lands in the painting, or null when out of sight. */
function project<K>(
  s: Stand,
  kind: K,
  at: { x: number; y: number },
  tall: number,
  wide: number,
  front = 0,
): (Painted<K> & { d: number }) | null {
  const d = apart(s, at);
  if (d < NEAR) return null;
  const off = turn(bearing(s, at) - s.facing);
  const k = FOCAL / d;
  const x = CANVAS.w / 2 + off * PER_DEGREE;
  const w = wide * k;
  if (Math.abs(off) > 90 || x + w / 2 < 0 || x - w / 2 > CANVAS.w) return null;
  const foot = CANVAS.horizon + (EYE * FOCAL) / Math.max(NEAR, d - front);
  return { kind, x: r1(x), y: r1(foot), tall: r1(tall * k), wide: r1(w), d };
}

/** The lake cut off where it passes behind the painter, then flattened onto the canvas. */
function paintLake(s: Stand, lake: readonly Point[]): number[] {
  const c = Math.cos(s.facing * RAD);
  const n = Math.sin(s.facing * RAD);
  const seen = shore(lake).map(([x, y]): Point => {
    const dx = x - s.x;
    const dy = y - s.y;
    return [dx * c + dy * n, dy * c - dx * n];
  });
  const cut: Point[] = [];
  seen.forEach((a, i) => {
    const b = seen[(i + 1) % seen.length];
    if (a[0] >= NEAR) cut.push(a);
    if (a[0] >= NEAR !== b[0] >= NEAR) {
      const t = (NEAR - a[0]) / (b[0] - a[0]);
      cut.push([NEAR, a[1] + (b[1] - a[1]) * t]);
    }
  });
  const out: number[] = [];
  let any = false;
  for (const [f, side] of cut) {
    const off = Math.atan2(side, f) / RAD;
    if (Math.abs(off) < CANVAS.half) any = true;
    const d = Math.sqrt(f * f + side * side);
    out.push(r1(CANVAS.w / 2 + off * PER_DEGREE), r1(CANVAS.horizon + (EYE * FOCAL) / d));
  }
  return any ? out : [];
}

const strip = <K>({ kind, x, y, tall, wide }: Painted<K>): Painted<K> => ({
  kind,
  x,
  y,
  tall,
  wide,
});

export function paintMarks(v: Valley, s: Stand) {
  return v.marks
    .map((m) => project(s, m.kind, m, SIZE[m.kind][0], SIZE[m.kind][0] * SIZE[m.kind][1]))
    .filter((p) => p !== null)
    .sort((a, b) => b.d - a.d);
}
export function paintHills(v: Valley, s: Stand) {
  return v.hills
    .map((h) => project(s, h.shape, h, h.tall, h.r * 2, h.r * 0.35))
    .filter((p) => p !== null)
    .sort((a, b) => b.d - a.d);
}

/** What the painter sees from `s`. */
export function paint(v: Valley, s: Stand): Painting {
  return {
    marks: paintMarks(v, s).map(strip),
    hills: paintHills(v, s).map(strip),
    lake: paintLake(s, v.lake),
  };
}

/** Share of `a`'s width that `b` covers. */
export function overlap(a: Painted<unknown>, b: Painted<unknown>): number {
  const both =
    Math.min(a.x + a.wide / 2, b.x + b.wide / 2) - Math.max(a.x - a.wide / 2, b.x - b.wide / 2);
  return Math.max(0, both) / a.wide;
}

/** Height of a hill's outline at `u` across it, from -1 to 1, as a share of its height. */
export function rise(shape: HillShape, u: number): number {
  const a = Math.abs(u);
  if (a >= 1) return 0;
  if (shape === 'peak') return 1 - a;
  if (shape === 'round') return Math.cos((a * Math.PI) / 2) ** 1.2;
  return a < 0.45 ? 1 : Math.cos(((a - 0.45) / 0.55) * (Math.PI / 2)) ** 0.8;
}

// Scoring

export const FULL = 100;
/** Paces within which a guess earns everything, and beyond which it earns nothing. */
export const EXACT = 18;
export const LOST = 170;
export const HINT = 30;

export function score(d: number, hinted = false): number {
  const t = Math.max(0, Math.min(1, (d - EXACT) / (LOST - EXACT)));
  const p = Math.round(FULL * (1 - t) ** 1.1);
  return hinted ? Math.max(0, p - HINT) : p;
}

// Storage: two characters for each number.

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const put = (n: number) => DIGITS[Math.floor(n / 62)] + DIGITS[n % 62];
const get = (t: string, i: number) => {
  const a = DIGITS.indexOf(t[i]);
  const b = DIGITS.indexOf(t[i + 1]);
  if (a < 0 || b < 0) throw new Error('A painting holds an unknown character');
  return a * 62 + b;
};

export function pack(p: Puzzle): string {
  const { valley: v, stand: s } = p;
  const pts = (l: readonly Point[]) => l.map(([x, y]) => put(x) + put(y)).join('');
  return [
    put(s.x) + put(s.y) + put(s.facing),
    v.marks.map((m) => DIGITS[KINDS.indexOf(m.kind)] + put(m.x) + put(m.y)).join(''),
    v.hills
      .map((h) => DIGITS[HILLS.indexOf(h.shape)] + put(h.x) + put(h.y) + put(h.r) + put(h.tall))
      .join(''),
    pts(v.lake),
    pts(p.spots),
  ].join('.');
}

export function unpack(text: unknown): Puzzle {
  const bad = () => new Error('Expected a painting made for From the Easel');
  if (typeof text !== 'string' || text.length > 600) throw bad();
  const parts = text.split('.');
  const widths = [6, 5, 9, 4, 4];
  if (parts.length !== 5 || parts.some((t, i) => !t || t.length % widths[i])) throw bad();
  const each = <T>(i: number, f: (t: string) => T): T[] => {
    const out: T[] = [];
    for (let k = 0; k < parts[i].length; k += widths[i])
      out.push(f(parts[i].slice(k, k + widths[i])));
    return out;
  };
  const on = (t: string, i: number) => {
    const x = get(t, i);
    const y = get(t, i + 2);
    if (x > MAP.w || y > MAP.h) throw bad();
    return { x, y };
  };
  const pt = (t: string): Point => {
    const { x, y } = on(t, 0);
    return [x, y];
  };
  const [stand, ...more] = each(0, (t) => ({ ...on(t, 0), facing: get(t, 4) % 360 }));
  const marks = each(1, (t) => ({ kind: KINDS[DIGITS.indexOf(t[0])], ...on(t, 1) }));
  const hills = each(2, (t) => ({
    shape: HILLS[DIGITS.indexOf(t[0])],
    ...on(t, 1),
    r: get(t, 5),
    tall: get(t, 7),
  }));
  const lake = each(3, pt);
  const spots = each(4, pt);
  if (
    more.length ||
    marks.length > 12 ||
    hills.length > 5 ||
    lake.length < 3 ||
    lake.length > 16 ||
    spots.length > 8 ||
    marks.some((m) => !m.kind) ||
    hills.some((h) => !h.shape || !h.r || h.r > 100 || h.tall > 100)
  )
    throw bad();
  return { valley: { marks, hills, lake }, stand, spots };
}

/** The same puzzle seen in a mirror. */
export function mirrored(p: Puzzle): Puzzle {
  const flip = <T extends { x: number }>(o: T): T => ({ ...o, x: MAP.w - o.x });
  const pts = (l: Point[]) => l.map(([x, y]): Point => [MAP.w - x, y]);
  return {
    valley: {
      marks: p.valley.marks.map(flip),
      hills: p.valley.hills.map(flip),
      lake: pts(p.valley.lake),
    },
    stand: { ...flip(p.stand), facing: (540 - p.stand.facing) % 360 },
    spots: pts(p.spots),
  };
}
