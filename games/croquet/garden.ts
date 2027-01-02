// Garden courses: obstacles from the kit's arena terrain, hoops set in the
// open ground between them, and slopes to bend shots around.
import {
  type ArenaKind,
  type ArenaMap,
  type ArenaPiece,
  arenaMaps,
  generate,
  type Point,
  type Random,
  type Slope,
  type SlopeShape,
} from 'zolvery';
import { type Garden, H, W } from './plan';

const R = 17;
const KINDS: ArenaKind[] = ['hedge', 'wall', 'rock', 'tree'];
const SHAPES: SlopeShape[] = ['ramp', 'hill', 'bowl'];
/** How far apart the balls start. */
export const ROW = 46;

const TRAITS = { hedge: { tall: true } };
const MAPS = arenaMaps({
  court: { width: W, height: H },
  radius: R,
  gap: 105,
  symmetry: 'none',
  styles: ['grove', 'grove', 'lanes', 'gates', 'island', 'fort'],
  solids: ['hedge', 'wall', 'rock', 'tree'],
  grounds: [],
  cover: 0.1,
  traits: TRAITS,
  playable: (m) => m.solids.length >= 3 && m.solids.length <= 8,
});

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
const gap = (a: Point, b: Point) => len(a[0] - b[0], a[1] - b[1]);

function toLine(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return len(x - ax - dx * t, y - ay - dy * t);
}

/** Whether a line keeps `r` from every obstacle, ends included, which `clear` forgives. */
function open(m: ArenaMap, ax: number, ay: number, bx: number, by: number, r: number) {
  const side = (x0: number, y0: number, x1: number, y1: number, x: number, y: number) =>
    (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0);
  for (const p of m.solids) {
    const need = r + p.r;
    if (Math.max(p.ax, p.bx) < Math.min(ax, bx) - need) continue;
    if (Math.min(p.ax, p.bx) > Math.max(ax, bx) + need) continue;
    if (Math.max(p.ay, p.by) < Math.min(ay, by) - need) continue;
    if (Math.min(p.ay, p.by) > Math.max(ay, by) + need) continue;
    if (
      side(ax, ay, bx, by, p.ax, p.ay) * side(ax, ay, bx, by, p.bx, p.by) < 0 &&
      side(p.ax, p.ay, p.bx, p.by, ax, ay) * side(p.ax, p.ay, p.bx, p.by, bx, by) < 0
    )
      return false;
    if (
      toLine(ax, ay, p.ax, p.ay, p.bx, p.by) < need ||
      toLine(bx, by, p.ax, p.ay, p.bx, p.by) < need ||
      toLine(p.ax, p.ay, ax, ay, bx, by) < need ||
      toLine(p.bx, p.by, ax, ay, bx, by) < need
    )
      return false;
  }
  return true;
}

/** The terrain of a garden, rebuilt from what state keeps. */
export function terrainOf(g: Garden): ArenaMap {
  const pieces: ArenaPiece[] = g.solids.map(([k, ax, ay, bx, by, r]) => ({
    kind: KINDS[k],
    ax,
    ay,
    bx,
    by,
    r,
  }));
  const maps = arenaMaps({
    court: { width: W, height: H },
    radius: R,
    symmetry: 'none',
    traits: TRAITS,
    fixed: { [g.style]: pieces },
  });
  return maps.of(maps.fixed(g.style));
}

const slopeOf = ([k, ax, ay, bx, by, r, fx, fy, s]: number[]): Slope => {
  const out: Slope = { shape: SHAPES[k], from: [ax, ay], to: [bx, by], r, steep: s / 100 };
  if (out.shape === 'ramp') out.fall = [fx / 100, fy / 100];
  return out;
};
export const slopesOf = (g: Garden) => g.slopes.map(slopeOf);

const packSlope = (s: Slope) => {
  const to = s.to ?? s.from;
  const f = s.fall ?? [0, 0];
  const l = len(f[0], f[1]) || 1;
  return [
    SHAPES.indexOf(s.shape),
    Math.round(s.from[0]),
    Math.round(s.from[1]),
    Math.round(to[0]),
    Math.round(to[1]),
    Math.round(s.r),
    Math.round((f[0] / l) * 100),
    Math.round((f[1] / l) * 100),
    Math.round((s.steep ?? 0.8) * 100),
  ];
};

type Site = [x: number, y: number, way: number];
const front = (h: Site, d = 110): Point => [h[0] - h[2] * d, h[1]];
const after = (h: Site, d = 70): Point => [h[0] + h[2] * d, h[1]];

/** Whether a hoop at (x, y) has room to be run from in front and rolled out behind. */
function roomy(m: ArenaMap, x: number, y: number, way: number, both: boolean) {
  const a = x - way * (both ? 110 : 130);
  const b = x + way * (both ? 110 : 80);
  if (Math.min(a, b) < 60 || Math.max(a, b) > W - 60) return false;
  return open(m, a, y, b, y, 38) && open(m, x - 30, y, x + 30, y, 56);
}

/** Whether four balls fit in a row in front of the first hoop, each with a line through it. */
function startable(m: ArenaMap, x: number, y: number) {
  const t = x - 150;
  if (t < 70 || y < 140 || y > H - 140) return false;
  return (
    open(m, t, y - 75, t, y + 75, 30) &&
    open(m, t, y - 70, x, y, 22) &&
    open(m, t, y + 70, x, y, 22)
  );
}

// Where each hoop would like to stand and which way it runs, for a lap that
// sets off along the top.
const PLAN: Record<number, Site[]> = {
  4: [
    [260, 170, 1],
    [680, 190, 1],
    [660, 430, -1],
    [300, 400, -1],
  ],
  6: [
    [250, 160, 1],
    [690, 160, 1],
    [700, 440, -1],
    [270, 440, -1],
    [330, 300, 1],
    [640, 300, -1],
  ],
};

interface Spot {
  x: number;
  y: number;
  /** Whether a hoop here can be run forward and back. */
  on: boolean;
  off: boolean;
  /** A little chance, so that courses differ. */
  luck: number;
}

function sites(m: ArenaMap, both: boolean, random: Random): Spot[] {
  const out: Spot[] = [];
  const ox = random.int(0, 20);
  const oy = random.int(0, 20);
  for (let x = 150 + ox; x <= W - 150; x += 30)
    for (let y = 95 + oy; y <= H - 95; y += 30) {
      if (m.room(x, y) < 56) continue;
      const on = roomy(m, x, y, 1, both);
      const off = both ? on : roomy(m, x, y, -1, both);
      if (on || off) out.push({ x, y, on, off, luck: random.next() * 60 });
    }
  return out;
}

/** Whether two hoops and the ground in front of them keep apart. */
function apart(a: Site, b: Site) {
  const dx = Math.abs(a[0] - b[0]);
  const dy = Math.abs(a[1] - b[1]);
  if (dy >= 120) return true;
  if (dx < 160) return false;
  // Neither stands in the other's run.
  const lo = (h: Site) => Math.min(front(h, 120)[0], after(h, 60)[0]);
  const hi = (h: Site) => Math.max(front(h, 120)[0], after(h, 60)[0]);
  return dy >= 100 || lo(a) > hi(b) + 30 || lo(b) > hi(a) + 30;
}

function lay(m: ArenaMap, count: number, both: boolean, random: Random): Garden | null {
  const all = sites(m, both, random);
  if (all.length < 20) return null;
  for (let k = 0; k < 6; k++) {
    const g = layOn(m, all, count, both, random);
    if (g) return g;
  }
  return null;
}

const nearRun = (p: Point, h: Site) => toLine(p[0], p[1], ...front(h, 130), ...after(h, 90)) < 80;

function layOn(
  m: ArenaMap,
  all: Spot[],
  count: number,
  both: boolean,
  random: Random,
): Garden | null {
  const flip = random.next() < 0.5;
  const plan = PLAN[count].map(([x, y, w]): Site => [x, flip ? H - y : y, w]);
  // Sometimes the lap comes home the other way round.
  if (count === 6 && random.next() < 0.4) {
    plan[4] = [600, 300, 1];
    plan[5] = [400, 300, -1];
  }
  // The stake stands in the open, not far from the middle.
  let stake: Point | null = null;
  let top = Infinity;
  const mid: Point = [W / 2 + random.int(-70, 70), H / 2 + random.int(-50, 50)];
  for (let x = 330; x <= 630; x += 30)
    for (let y = 180; y <= 420; y += 30) {
      if (m.room(x, y) < 75) continue;
      const cost = gap([x, y], mid);
      if (cost < top) {
        top = cost;
        stake = [x, y];
      }
    }
  if (!stake) return null;
  const post = stake;

  const hoops: Site[] = [];
  let total = 0;
  for (let i = 0; i < plan.length; i++) {
    const [px, py, pw] = plan[i];
    const want: Point = [px + random.int(-60, 60), py + random.int(-40, 40)];
    const prev = hoops[i - 1];
    const from = prev && after(prev);
    let best: Site | null = null;
    let low = Infinity;
    const turn = random.int(0, 59);
    for (const site of all) {
      const { x, y } = site;
      const off = gap([x, y], want) + ((site.luck + turn) % 60);
      if (off >= low) continue;
      for (const way of [1, -1]) {
        if (way > 0 ? !site.on : !site.off || i === 0) continue;
        const h: Site = [x, y, way];
        let cost = off + (way === pw ? 0 : 160);
        if (cost >= low) continue;
        if (prev) {
          const d = gap(from, front(h));
          if (d < 140) continue;
          cost += Math.max(0, d - 450) * 1.5;
          // A hoop straight ahead of the last is a gift.
          if (way === prev[2] && Math.abs(y - prev[1]) < 40 && (x - prev[0]) * way > 0) cost += 80;
          if (i === plan.length - 1) {
            const e = gap(after(h), post);
            if (e < 110) continue;
            cost += Math.max(0, e - 400);
          }
        }
        if (cost >= low) continue;
        if (nearRun(post, h) || !hoops.every((o) => apart(o, h))) continue;
        if (i === 0 && !startable(m, x, y)) continue;
        low = cost;
        best = h;
      }
    }
    if (!best) return null;
    if (prev) {
      const b = front(best);
      const far = m.route({ x: from[0], y: from[1] }, { x: b[0], y: b[1] }).far;
      if (far > 800 || far > gap(from, b) * 1.8 + 80) return null;
      total += far;
    }
    hoops.push(best);
  }
  if (total > (count - 1) * 560) return null;
  const end = after(hoops[hoops.length - 1]);
  if (m.route({ x: end[0], y: end[1] }, { x: post[0], y: post[1] }).far > 750) return null;

  const slopes = shape(m, hoops, post, both, random);
  if (slopes.length < 2) return null;
  return {
    style: m.style,
    solids: m.solids.map((p) => [KINDS.indexOf(p.kind), p.ax, p.ay, p.bx, p.by, p.r]),
    hoops,
    stake: post,
    slopes: slopes.map(packSlope),
  };
}

/** Distance from the middle line of a slope to a point. */
const offSlope = (s: Slope, p: Point) => {
  const b = s.to ?? s.from;
  return toLine(p[0], p[1], s.from[0], s.from[1], b[0], b[1]) - s.r;
};

function along(s: Slope, n = 4): Point[] {
  const b = s.to ?? s.from;
  return Array.from({ length: n + 1 }, (_, i) => [
    s.from[0] + ((b[0] - s.from[0]) * i) / n,
    s.from[1] + ((b[1] - s.from[1]) * i) / n,
  ]);
}

// Places along a hoop's run kept flat. The long course runs hoops both ways.
const ONE = [0, 40, 80];
const BOTH = [-80, -40, 0, 40, 80];

/** Lays slopes beside the ways between hoops. */
function shape(m: ArenaMap, hoops: Site[], stake: Point, both: boolean, random: Random): Slope[] {
  const out: Slope[] = [];
  const tee = front(hoops[0], 150);
  const fits = (s: Slope) => {
    const pts = along(s);
    for (const [x, y] of pts) {
      const edge = s.r * 0.6;
      if (x < edge || y < edge || x > W - edge || y > H - edge) return false;
      if (m.room(x, y) < s.r * 0.3) return false;
    }
    // The start stays flat, so every ball in the row has the same lie.
    for (const k of [-70, 0, 70])
      for (let i = 0; i <= 5; i++) {
        const p: Point = [tee[0] + 30 * i, tee[1] + k * (1 - i / 5)];
        if (offSlope(s, p) < 25) return false;
      }
    // A ball can wait in front of every hoop.
    for (const h of hoops)
      for (const d of both ? BOTH : ONE) if (offSlope(s, front(h, d)) < 12) return false;
    if (offSlope(s, stake) < 20) return false;
    for (const o of out) for (const p of pts) if (offSlope(o, p) < s.r + 15) return false;
    // Steep ground sheds balls onto open grass.
    if (s.shape === 'ramp' && s.fall) {
      const l = len(s.fall[0], s.fall[1]);
      const f: Point = [s.fall[0] / l, s.fall[1] / l];
      const [x, y] = pts[2];
      const fx = x + f[0] * s.r * 0.6;
      const fy = y + f[1] * s.r * 0.6;
      if (fx < 50 || fy < 50 || fx > W - 50 || fy > H - 50) return false;
      if (!open(m, x, y, fx, fy, R)) return false;
    }
    return true;
  };

  const legs: [Point, Point][] = hoops.map((h, i) => [
    after(h),
    i + 1 < hoops.length ? front(hoops[i + 1]) : stake,
  ]);
  // Ways an obstacle blocks come first, where a bank can carry a ball round.
  const blocked = (l: [Point, Point]) => !open(m, l[0][0], l[0][1], l[1][0], l[1][1], R);
  const order = random.shuffle(legs);
  order.sort((a, b) => Number(blocked(b)) - Number(blocked(a)));

  const bankFor = ([a, b]: [Point, Point]): Slope | null => {
    const d = gap(a, b);
    if (d < 220) return null;
    const u: Point = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    const side = random.next() < 0.5 ? 1 : -1;
    const across = blocked([a, b]);
    for (let i = 0; i < 24; i++) {
      const k = i % 2 ? -side : side;
      const n: Point = [-u[1] * k, u[0] * k];
      const r = i < 12 ? random.int(75, 90) : random.int(64, 76);
      const half = random.int(25, 60);
      const t = d * (0.38 + random.next() * 0.24);
      // Beside an obstacle the bank lies farther out, where a ball clears it.
      const off = (across ? 70 : 30) + random.next() * 50;
      const c: Point = [a[0] + u[0] * t + n[0] * off, a[1] + u[1] * t + n[1] * off];
      if (across && !open(m, a[0], a[1], c[0], c[1], R)) continue;
      if (across && !open(m, c[0], c[1], b[0], b[1], R)) continue;
      const s: Slope = {
        shape: 'ramp',
        from: [c[0] - u[0] * half, c[1] - u[1] * half],
        to: [c[0] + u[0] * half, c[1] + u[1] * half],
        r,
        fall: [-n[0], -n[1]],
        steep: 1.8,
      };
      if (fits(s)) return s;
    }
    return null;
  };

  const moundFor = ([a, b]: [Point, Point], kind: SlopeShape): Slope | null => {
    const d = gap(a, b) || 1;
    const u: Point = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    for (let i = 0; i < 14; i++) {
      const t = 0.3 + random.next() * 0.4;
      const off = (random.next() - 0.5) * 220;
      const c: Point = [a[0] + u[0] * d * t - u[1] * off, a[1] + u[1] * d * t + u[0] * off];
      const r = random.int(80, 105);
      const half = random.next() < 0.5 ? 0 : random.int(25, 55);
      const v: Point = random.next() < 0.5 ? u : [-u[1], u[0]];
      const s: Slope = {
        shape: kind,
        from: [c[0] - v[0] * half, c[1] - v[1] * half],
        to: [c[0] + v[0] * half, c[1] + v[1] * half],
        r,
        steep: kind === 'hill' ? 1.2 : 0.75,
      };
      if (fits(s)) return s;
    }
    return null;
  };

  const kinds: SlopeShape[] = ['ramp', random.pick(['hill', 'bowl'] as const), random.pick(SHAPES)];
  for (const kind of kinds) {
    let made: Slope | null = null;
    for (const leg of order) {
      made = kind === 'ramp' ? bankFor(leg) : moundFor(leg, kind);
      if (made) break;
    }
    if (!made && kind === 'ramp')
      for (const leg of order) {
        made = moundFor(leg, 'hill');
        if (made) break;
      }
    if (made) out.push(made);
  }
  return out;
}

// Generated layouts kept for when no try fits. The six-hoop one runs both ways.
export const FALLBACK: Record<number, Garden> = {
  4: {
    style: 'grove',
    solids: [
      [2, 215, 276, 215, 276, 26],
      [2, 458, 198, 489, 222, 21],
      [3, 749, 163, 749, 163, 26],
      [3, 549, 461, 549, 461, 26],
      [2, 379, 340, 410, 358, 21],
    ],
    hoops: [
      [222, 191, 1],
      [612, 131, 1],
      [702, 491, -1],
      [222, 401, -1],
    ],
    stake: [540, 330],
    slopes: [
      [0, 329, 93, 408, 70, 67, 27, 96, 140],
      [2, 310, 280, 310, 280, 83, 0, 0, 75],
      [2, 416, 512, 435, 449, 96, 0, 0, 75],
    ],
  },
  6: {
    style: 'grove',
    solids: [
      [3, 224, 276, 224, 276, 28],
      [2, 715, 323, 746, 357, 25],
      [2, 437, 184, 437, 184, 22],
      [3, 607, 455, 607, 455, 25],
      [3, 763, 162, 763, 162, 28],
    ],
    hoops: [
      [240, 168, 1],
      [660, 228, 1],
      [780, 438, -1],
      [210, 498, -1],
      [300, 348, 1],
      [570, 108, -1],
    ],
    stake: [480, 300],
    slopes: [
      [0, 516, 541, 425, 555, 72, -15, -99, 140],
      [2, 90, 377, 90, 377, 82, 0, 0, 75],
      [1, 878, 307, 878, 307, 81, 0, 0, 120],
    ],
  },
};

/** A new garden course with `count` hoops. `both` leaves room to run them either way. */
export function makeGarden(count: 4 | 6, random: Random, both = false): Garden {
  return generate<Garden>(random, {
    tries: 6,
    make: (r, attempt) => {
      // Later tries look for sparser ground.
      const m = MAPS.of(MAPS.draw(r, attempt >= 3 ? 'grove' : undefined));
      return m.style === 'open' ? null : lay(m, count, both, r);
    },
    fallback: FALLBACK[count],
  });
}
