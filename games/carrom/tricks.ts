// Trick shots for one player. Each is built around a flick that works.
import { type Point, type Random, type Spots, toShot } from 'zolvery';
import { mirror, powerFor } from './bot';
import {
  blank,
  CUSHION,
  dist,
  EACH,
  first,
  HI,
  LO,
  lineY,
  POCKETS,
  R,
  SIZE,
  TABLE,
  TRICKS,
  type Trick,
} from './rules';

const KINDS: Trick['kind'][] = ['straight', 'cut', 'gap', 'pair', 'bank'];
const TARGET = first(0);
const Y = lineY(0);

const along = (p: Point, u: Point, k: number): Point => [
  Math.round(p[0] + u[0] * k),
  Math.round(p[1] + u[1] * k),
];
const unit = (a: Point, b: Point): Point => {
  const d = dist(a, b) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};
const onLine = (x: number) => Math.round(Math.max(LO, Math.min(HI, x)));

/** Whether `p` keeps clear of the stretch from `a` to `b`. */
function apart(p: Point, a: Point, b: Point, gap: number) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return dist(p, [a[0] + dx * t, a[1] + dy * t]) >= gap;
}

interface Draft {
  spots: Spots;
  at: number;
  dir: Point;
  power: number;
  pocket: Point;
  /** Stretches the striker travels, which blockers keep clear of. */
  path: [Point, Point][];
}

function draft(kind: Trick['kind'], random: Random): Draft | null {
  const spots = blank();
  const right = random.int(0, 1) === 1;
  const mx = (x: number) => (right ? SIZE - x : x);
  const inward = right ? -1 : 1;
  // Bank shots go off the far wall into a near pocket.
  const pocket = POCKETS[(right ? 1 : 0) + (kind === 'bank' ? 2 : 0)].at;
  const b: Point =
    kind === 'bank'
      ? [mx(random.int(200, 300)), random.int(280, 380)]
      : kind === 'straight'
        ? [mx(random.int(160, 280)), random.int(220, 360)]
        : [mx(random.int(170, 340)), random.int(180, 360)];
  spots[TARGET] = b;
  const u = unit(b, pocket);
  const d2 = dist(b, pocket);

  let hit: Point = [b[0] - u[0] * 2 * R, b[1] - u[1] * 2 * R];
  let v = u;
  if (kind === 'pair') {
    const helper = along(b, u, -(2 * R + 4));
    spots[first(1)] = helper;
    v = unit(helper, b);
    hit = [helper[0] - v[0] * 2 * R, helper[1] - v[1] * 2 * R];
  }

  if (kind === 'bank') {
    const img = mirror(hit, 1, R);
    const ideal = img[0] + ((u[0] * CUSHION) / -u[1]) * (Y - img[1]);
    const at = onLine(ideal + random.int(-20, 20));
    const o: Point = [at, Y];
    const wall: Point = [at + ((img[0] - at) * (R - Y)) / (img[1] - Y), R];
    const last = unit(wall, hit);
    const cos = last[0] * u[0] + last[1] * u[1];
    if (cos < 0.8) return null;
    const need = dist(o, wall) + dist(wall, hit) + (d2 + 160) / (cos * cos);
    return {
      spots,
      at,
      dir: unit(o, img),
      power: Math.min(1, TABLE.powerFor(need * 1.7) / 1000),
      pocket,
      path: [
        [o, wall],
        [wall, hit],
      ],
    };
  }

  const ideal = hit[0] + (v[0] / v[1]) * (Y - hit[1]);
  const lean =
    kind === 'cut'
      ? random.int(110, 220) * (random.int(0, 1) ? 1 : -1)
      : kind === 'gap'
        ? random.int(-80, 80)
        : random.int(-30, 30);
  let at = onLine(ideal + lean);
  if (kind === 'cut' && Math.abs(at - ideal) < 90) at = onLine(ideal - lean);
  if (kind === 'cut' && Math.abs(at - ideal) < 90) at = onLine(ideal + inward * 150);
  const o: Point = [at, Y];
  const dir = unit(o, hit);
  const cos = dir[0] * v[0] + dir[1] * v[1];
  if (cos < 0.75) return null;
  const power = powerFor(dist(o, hit), d2 + (kind === 'pair' ? 200 : 0), cos);
  return { spots, at, dir, power, pocket, path: [[o, hit]] };
}

function block(d: Draft, kind: Trick['kind'], random: Random) {
  const { spots, path, pocket } = d;
  const b = spots[TARGET]!;
  const end = first(1) + EACH;
  let n = first(1) + (kind === 'pair' ? 1 : 0);
  const put = (p: Point, gap = 2 * R + 10) => {
    if (n >= end) return;
    if (p[0] < 60 || p[0] > SIZE - 60 || p[1] < 60 || p[1] > Y - 70) return;
    if (!TABLE.free(spots, p) || !apart(p, b, pocket, 2 * R + 8)) return;
    if (path.some(([s, e]) => !apart(p, s, e, gap))) return;
    spots[n++] = p;
  };
  const [o, e] = path[0];
  const u = unit(o, e);
  const side: Point = [-u[1], u[0]];
  if (kind === 'gap' || kind === 'cut') {
    const c = along(o, u, dist(o, e) * 0.6);
    const wide = kind === 'gap' ? 2 * R + 10 : 2 * R + 24;
    for (const k of [wide, -wide, wide + 2 * R + 4, -(wide + 2 * R + 4)])
      put(along(c, side, k), wide - 2);
  }
  if (kind === 'bank') {
    // Close the direct way in.
    const inward = b[0] < SIZE / 2 ? 1 : -1;
    put([b[0] + inward * 10, b[1] + 2 * R + 24]);
    put([b[0] + inward * (2 * R + 16), b[1] + 2 * R + 10]);
    put([b[0] + inward * (3 * R + 10), b[1] - 6]);
  }
  const want = first(1) + (kind === 'straight' ? 2 : 5);
  for (let i = 0; i < 30 && n < want; i++)
    put([random.int(100, SIZE - 100), random.int(120, Y - 90)], 2 * R + 24);
}

function works(d: Draft) {
  const from = d.spots.slice();
  from[0] = [d.at, Y];
  const r = TABLE.roll(from, 0, toShot(d.dir[0], d.dir[1], d.power));
  return !r.spots[TARGET] && !!r.spots[0];
}

export function makeTrick(kind: Trick['kind'], random: Random): Trick {
  let rolls = 0;
  for (let i = 0; i < 40 && rolls < 3; i++) {
    const d = draft(kind, random);
    if (!d) continue;
    block(d, kind, random);
    rolls++;
    if (works(d)) {
      // Start the striker well away from the spot that works.
      d.spots[0] = [d.at < SIZE / 2 ? d.at + 160 : d.at - 160, Y];
      return { kind, spots: d.spots };
    }
  }
  if (kind !== 'straight') return makeTrick('straight', random);
  const spots = blank();
  spots[TARGET] = [200, 200];
  spots[0] = [LO + 60, Y];
  return { kind, spots };
}

export const makeTricks = (random: Random): Trick[] =>
  KINDS.slice(0, TRICKS).map((k) => makeTrick(k, random));
