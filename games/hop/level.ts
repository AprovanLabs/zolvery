// Generates a whole course from the match seed. A course is three stretches,
// each with its own scenery and favorite pieces. Every piece is drawn at
// random and kept only when the runner can get through it with room to spare.
import {
  alongPath,
  distanceToPath,
  generate,
  type Point,
  type Random,
  reachFrom,
  scatter,
  splitEdge,
} from 'zolvery';
import {
  BOUNCE,
  COURSE,
  distAt,
  GLIDE,
  JUMP,
  SIZE,
  SPRING,
  speedBy,
  trace,
  ZONE,
  ZONES,
} from './body';

export const ROCK = 0;
export const THORN = 1;
export const LEDGE = 2;
export const BEE = 3;
export const GAP = 4;
export const PAD = 5;
export const BUG = 6;
export const BUBBLE = 7;

/** [kind, x, y, width, height]. Bubbles use x and y as their middle. */
export type Thing = [kind: number, x: number, y: number, w: number, h: number];
/** [x, y, group]. Stars of one group build a combo together. */
export type Star = [x: number, y: number, group: number];

export const THORN_H = 24;
export const LEDGE_H = 14;
export const BEE_W = 40;
export const BEE_H = 30;
export const BUG_W = 38;
export const BUG_H = 28;
export const PAD_W = 56;
export const PAD_H = 22;
/** A pad throws anyone passing over it below this height. */
export const PAD_REACH = 60;

export type Land = 'meadow' | 'woods' | 'dunes' | 'peaks';
export const LANDS: Land[] = ['meadow', 'woods', 'dunes', 'peaks'];

export type Twist = 'none' | 'bouncy' | 'breezy' | 'buggy' | 'starry';
export const TWISTS: Twist[] = ['bouncy', 'breezy', 'buggy', 'starry'];

export interface Level {
  lands: Land[];
  things: Thing[];
  stars: Star[];
}

export interface Piece {
  things: Thing[];
  stars: Point[][];
  /** Where the piece ends, back on low ground. */
  end: number;
  start: number;
  v: number;
  /** Steps of clear ground wanted after it. */
  rest: number;
}

type Family =
  | 'hurdles'
  | 'steps'
  | 'isles'
  | 'fork'
  | 'fling'
  | 'bubbles'
  | 'swarm'
  | 'cliff'
  | 'march'
  | 'bridge';

const FAVORS: Record<Land, Family[]> = {
  meadow: ['hurdles', 'fling', 'march', 'fork', 'hurdles', 'steps'],
  woods: ['steps', 'fling', 'swarm', 'march', 'bridge', 'steps'],
  dunes: ['isles', 'bubbles', 'hurdles', 'cliff', 'swarm', 'bridge'],
  peaks: ['cliff', 'isles', 'steps', 'bubbles', 'bridge', 'swarm'],
};
const TWISTED: Record<Twist, Family[]> = {
  none: [],
  bouncy: ['fling', 'fling', 'cliff'],
  breezy: ['cliff', 'bubbles', 'isles'],
  buggy: ['march', 'march', 'hurdles'],
  starry: ['fork', 'fork', 'fling'],
};
/** How far along the course each family first appears. */
const FROM: Record<Family, number> = {
  hurdles: 0,
  fling: 0,
  fork: 0.03,
  steps: 0.05,
  march: 0.08,
  bridge: 0.2,
  isles: 0.12,
  swarm: 0.15,
  cliff: 0.25,
  bubbles: 0.3,
};

export const glideOf = (t: Twist) => (t === 'breezy' ? GLIDE + 30 : GLIDE);

// Reach, in steps, for rises in steps of 20 from -160 to 160.
const RISES = 17;
let reaches: number[][] | null = null;
function table() {
  if (reaches) return reaches;
  const one: number[] = [];
  const two: number[] = [];
  const far: number[] = [];
  for (let i = 0; i < RISES; i++) {
    const d = i * 20 - 160;
    one.push(d > 80 ? 0 : trace(JUMP, true, 0, d).length - 1);
    two.push(trace(JUMP, true, 0, d, 20).length - 1);
    far.push(trace(JUMP, true, 0, d, 20, GLIDE).length - 1);
  }
  reaches = [one, two, far];
  return reaches;
}
/** Steps the runner can stay up before landing `rise` higher. 0 one jump, 1 two, 2 two and a glide. */
export function reach(rise: number, how = 0) {
  const i = Math.max(0, Math.ceil((rise + 160) / 20));
  return i >= RISES ? 0 : table()[how][i];
}

const mid = SIZE / 2;

class Draft {
  p: Piece;
  x: number;
  h = 0;
  constructor(
    readonly r: Random,
    x: number,
    readonly hard: number,
    readonly twist: Twist,
  ) {
    this.x = x;
    this.p = { things: [], stars: [], start: x, end: x, v: speedBy(x), rest: 0 };
  }
  /** Distance covered in `steps`. */
  d(steps: number) {
    return Math.round(steps * this.p.v);
  }
  mix(a: number, b: number) {
    return Math.round(a + (b - a) * Math.min(1, this.hard));
  }
  add(kind: number, x: number, y: number, w: number, h: number) {
    this.p.things.push([kind, Math.round(x), Math.round(y), Math.round(w), h]);
  }
  rock(w: number, h: number) {
    if (h > 0) this.add(ROCK, this.x, 0, w, h);
    this.h = h;
    this.x += Math.round(w);
  }
  gap(w: number) {
    this.add(GAP, this.x, 0, w, 0);
    this.x += Math.round(w);
  }
  ledge(x: number, top: number, w: number) {
    this.add(LEDGE, x, top - LEDGE_H, w, LEDGE_H);
  }
  bee(x: number, y: number) {
    this.add(BEE, x, y, BEE_W, BEE_H);
  }
  /** An obstacle standing on the ground at `x`. Returns its width. */
  hazard(kind: number, x: number, size = 1) {
    const y = this.h;
    if (kind === THORN) {
      const w = 24 * (size + 1);
      this.add(THORN, x, y, w, THORN_H);
      return w;
    }
    if (kind === BUG) {
      this.add(BUG, x, y, BUG_W, BUG_H);
      return BUG_W;
    }
    if (kind === BEE) {
      this.bee(x, y + 12);
      return BEE_W;
    }
    this.add(ROCK, x, y, 40, size > 1 ? 64 : 40);
    return 40;
  }
  pickHazard(): number {
    if (this.twist === 'buggy' && this.r.next() < 0.5) return BUG;
    const kinds = this.hard < 0.1 ? [ROCK, THORN] : [ROCK, THORN, BUG, THORN];
    return this.r.pick(kinds);
  }
  /** Stars spread along a path. */
  along(path: Point[], n: number, from = 0, to = 1) {
    const out: Point[] = [];
    for (let i = 0; i < n; i++)
      out.push(alongPath(path, n > 1 ? from + ((to - from) * i) / (n - 1) : from));
    this.p.stars.push(out);
  }
  line(x0: number, x1: number, y: number, n: number) {
    this.p.stars.push(splitEdge([x0, y + mid + 4], [x1, y + mid + 4], n - 1));
  }
  /** Stars riding a flight that starts at (x, y). */
  ride(x: number, heights: number[], n: number, from = 0.25, to = 0.75) {
    const path: Point[] = [];
    for (let i = 0; i < heights.length; i += 3) path.push([x + i * this.p.v, heights[i] + mid]);
    this.along(path, n, from, to);
  }
  /** Stars over an obstacle centered on `cx`. */
  over(cx: number, n = 3, held = false) {
    const a = trace(JUMP, held, this.h);
    this.ride(cx - this.d((a.length - 1) / 2), a, n, n > 1 ? 0.3 : 0.5, 0.7);
  }
  done(rest = 0) {
    if (this.h > 0) rest += 10;
    this.p.end = this.x;
    this.p.rest = rest;
    return this.p;
  }
}

const BUILD: Record<Family, (k: Draft) => void> = {
  hurdles(k) {
    const { r } = k;
    const n = r.int(1, k.hard < 0.15 ? 2 : 3);
    const same = r.next() < 0.6;
    const first = k.pickHazard();
    const beat = k.d(r.int(k.mix(58, 46), k.mix(66, 54)));
    for (let i = 0; i < n; i++) {
      const kind = same ? first : k.pickHazard();
      const size = r.int(1, k.hard < 0.3 ? 1 : 2);
      const x = k.x + i * beat;
      const w = k.hazard(kind, x, size);
      k.over(x + w / 2, n > 2 ? 1 : 3, size > 1 && kind === ROCK);
      k.p.end = x + w;
    }
    k.x = k.p.end;
    k.p.rest = 8;
  },

  steps(k) {
    const { r } = k;
    const n = r.int(2, k.hard < 0.3 ? 3 : 5);
    // A skyline: climbing, falling away, or rolling.
    const shape = r.int(0, 2);
    let h = shape === 1 ? r.pick([60, 70]) : r.pick([40, 50, 60]);
    if (shape === 1) {
      k.rock(k.d(r.int(30, 36)), h);
      h += r.pick([50, 60]);
    }
    for (let i = 0; i < n; i++) {
      const long = r.next() < 0.4;
      const w = k.d(long ? r.int(84, 96) : r.int(k.mix(40, 32), 50));
      const x = k.x;
      k.rock(w, h);
      if (long) {
        const kind = k.twist !== 'buggy' && r.next() < 0.55 ? THORN : BUG;
        const at = x + Math.round(w * 0.55) - 20;
        const hw = k.hazard(kind, at, kind === THORN && k.hard > 0.4 ? r.int(1, 2) : 1);
        k.over(at + hw / 2, 3);
      } else if (h <= 80 && r.next() < 0.3) {
        // A perch above the step, for those who look up.
        k.ledge(x + 20, h + 80, w - 40);
        k.line(x + 50, x + w - 50, h + 80, 2);
      } else k.line(x + w * 0.35, x + w * 0.65, h, 2);
      if (i === n - 1) break;
      const up =
        shape === 0 ? h < 110 : shape === 1 ? false : h < 60 || (h < 110 && r.next() < 0.6);
      let next = up ? h + r.pick([30, 40, 50]) : h - r.pick([30, 40, 60]);
      if (next < 30) next = h + 40;
      if (next > 150) next = h - 50;
      if (k.hard > 0.2 && r.next() < 0.4) {
        const g = k.d(r.int(12, k.mix(15, 19)));
        k.gap(g);
      }
      h = next;
    }
  },

  isles(k) {
    const { r } = k;
    const n = r.int(1, k.hard < 0.4 ? 2 : 4);
    let wideBefore = false;
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      const wide: boolean = !wideBefore && r.next() < 0.2 + k.hard * 0.3;
      wideBefore = wide;
      const to = last ? 0 : r.pick([0, 0, 30, 50, 70]);
      const g = k.d(wide ? r.int(30, k.mix(34, 39)) : r.int(13, k.mix(17, 20)));
      const a = wide ? trace(JUMP, true, k.h, to, 20) : trace(JUMP, true, k.h, to);
      const lead = Math.max(3, Math.min(10, (a.length - 1 - g / k.p.v) / 2));
      k.ride(k.x - k.d(lead), a, wide ? 4 : 3, 0.25, wide ? 0.7 : 0.6);
      k.gap(g);
      k.p.rest = wide ? 16 : 6;
      if (!last) k.rock(k.d(r.int(k.mix(46, 36), 54) + (wide ? 16 : 0)), to);
    }
  },

  fork(k) {
    const { r } = k;
    const n = r.int(2, 3);
    let top = r.pick([70, 80]);
    let x = k.x + k.d(8);
    // Either the low road is rough and the high road calm, or the reverse.
    const rough = r.next() < 0.6;
    for (let i = 0; i < n; i++) {
      const w = k.d(r.int(34, 46));
      k.ledge(x, top, w);
      k.line(x + k.d(10), x + w - 24, top, k.twist === 'starry' ? 4 : 3);
      if (rough) {
        const roll = r.int(0, k.hard > 0.2 ? 2 : 1);
        if (roll === 2) k.add(GAP, x + 20, 0, Math.min(w - 40, k.d(r.int(14, 20))), 0);
        else k.hazard(roll ? BUG : THORN, x + w / 2 - 20, roll ? 1 : r.int(1, 2));
      } else if (i === n - 1) k.hazard(THORN, x + w / 2, 1);
      x += w;
      if (i < n - 1) {
        x += k.d(r.int(10, 16));
        top = Math.max(80, Math.min(150, top + r.pick([-30, 30, 40])));
      }
    }
    k.x = x;
    k.p.rest = 20;
  },

  fling(k) {
    const { r } = k;
    const chain = k.hard > 0.2 && r.next() < (k.twist === 'bouncy' ? 0.7 : 0.4);
    if (chain) {
      // Pad after pad, each throwing the runner onto the next.
      const n = r.int(2, 3);
      const a = trace(SPRING, false, 0, 0, 0, 0, false);
      const beat = k.d(a.length - 1);
      let x = k.x;
      for (let i = 0; i < n; i++) {
        k.add(PAD, x, 0, PAD_W, PAD_H);
        k.ride(x + 6, a, 3, 0.3, 0.7);
        const g = k.d(r.int(16, 22));
        k.add(GAP, x + PAD_W + Math.round((beat - PAD_W - g) / 2), 0, g, 0);
        x += beat;
      }
      k.x = x;
      k.p.rest = 10;
      return;
    }
    const x = k.x;
    k.add(PAD, x, 0, PAD_W, PAD_H);
    const from = x + 6;
    const top = r.pick([120, 140, 150]);
    const a = trace(SPRING, false, 0, top, 0, 0, false);
    const land = from + k.d(a.length - 1);
    k.ride(from, a, 4, 0.3, 0.8);
    const lx = land - k.d(12);
    const w = k.d(r.int(48, 64));
    const solid = r.next() < 0.4;
    // Below, a crossing that two hops also clear.
    const gx = x + PAD_W + k.d(10);
    if (solid) {
      // A mesa: whoever misses the pad climbs it in two hops.
      const mx = land - k.d(6);
      k.add(ROCK, mx, 0, w, Math.min(top, 130));
      k.p.stars.pop();
      const b = trace(SPRING, false, 0, Math.min(top, 130), 0, 0, false);
      k.ride(from, b, 4, 0.3, 0.8);
      k.line(from + k.d(b.length + 8), mx + w - 24, Math.min(top, 130), 3);
      k.x = mx + w;
      k.p.rest = 8;
      return;
    }
    k.ledge(lx, top, w);
    k.line(land + k.d(8), lx + w - 20, top, 3);
    const g = k.d(r.int(22, 30));
    if (r.next() < 0.6) k.add(GAP, gx, 0, g, 0);
    else k.add(THORN, gx + 10, 0, 72, THORN_H);
    k.x = lx + w;
    k.p.rest = 16;
  },

  bubbles(k) {
    const { r } = k;
    const n = r.int(1, k.hard < 0.6 ? 2 : 3);
    const x0 = k.x;
    // Each bubble sits where a jump from the one before comes down.
    let a = trace(JUMP, true, 0, -200);
    let x = x0 - k.d(4);
    const pts: Point[] = [];
    const mark = (i: number) => pts.push([x + k.d(i), a[i] + mid]);
    for (let i = 0; i < n; i++) {
      const at = i ? r.int(28, 33) : r.int(27, 31);
      mark(at - 16);
      mark(at - 8);
      x += k.d(at);
      const by = Math.round(Math.max(50, Math.min(110, a[at])));
      k.add(BUBBLE, x, by + mid, 0, 0);
      a = trace(JUMP, true, by, -200);
    }
    mark(10);
    mark(18);
    k.p.stars.push(pts);
    k.gap(x - x0 + k.d(r.int(22, 28)));
    k.p.rest = 16;
  },

  swarm(k) {
    const { r } = k;
    const n = r.int(2, k.hard < 0.5 ? 3 : 4);
    const span = k.d(n * 34);
    const x0 = k.x;
    const spots = scatter<number>(r, n, {
      from: (q) => q.int(x0, x0 + span),
      gap: k.d(30),
      apart: (a, b) => Math.abs(a - b),
    }).sort((a, b) => a - b);
    let lowAt = -1e9;
    let highAt = -1e9;
    for (const x of spots) {
      const low = k.hard > 0.25 && x - highAt > k.d(50) && x - lowAt > k.d(50) && r.next() < 0.4;
      if (!low && x - lowAt < k.d(56)) continue;
      if (low) {
        k.bee(x, 12);
        lowAt = x;
      } else {
        k.bee(x, r.int(78, 120));
        highAt = x;
      }
    }
    k.x = x0 + span + BEE_W;
    const way = laneOf({ ...k.p, end: k.x }, true);
    if (way && way.length > 1) k.along(way, 5, 0.15, 0.85);
    k.p.rest = 6;
  },

  cliff(k) {
    const { r } = k;
    const top = r.pick([100, 120, 140]);
    if (r.next() < 0.5) k.rock(k.d(r.int(32, 38)), top / 2);
    else {
      k.add(PAD, k.x, 0, PAD_W, PAD_H);
      k.x += k.d(24);
    }
    const w = k.d(r.int(40, 50));
    k.line(k.x + k.d(22), k.x + w - 30, top, 2);
    k.rock(w, top);
    const g = k.d(r.int(44, k.mix(50, 58)));
    const low = top >= 120 && r.next() < 0.4 ? 40 : 0;
    // The trail follows an easy glide down.
    const a = trace(JUMP, true, top, low, 24, glideOf(k.twist));
    k.ride(k.x - k.d(4), a, 5, 0.35, 0.7);
    k.gap(g);
    if (low) k.rock(k.d(60), low);
    k.p.rest = 36;
  },

  bridge(k) {
    const { r } = k;
    // A bed of thorns too wide to jump, crossed on stepping stones.
    const n = r.int(2, 3);
    let x = k.x + k.d(12);
    const x0 = x + 30;
    let top = r.pick([60, 70]);
    for (let i = 0; i < n; i++) {
      const w = k.d(r.int(k.mix(30, 24), 36));
      k.ledge(x, top, w);
      k.line(x + w * 0.35, x + w * 0.7, top, 2);
      x += w;
      if (i < n - 1) {
        x += k.d(r.int(11, k.mix(14, 18)));
        top = Math.max(60, Math.min(130, top + r.pick([-20, 0, 30, 40])));
      }
    }
    const bed = Math.floor((x - 30 - x0) / 24) * 24;
    k.add(THORN, x0, 0, bed, THORN_H);
    k.x = x;
    k.p.rest = 14;
  },

  march(k) {
    const { r } = k;
    const n = r.int(2, k.hard < 0.4 ? 3 : 4);
    const a = trace(BOUNCE, false, BUG_H, BUG_H, 0, 0, false);
    const beat = k.d(a.length - 1 + r.int(0, 3));
    const x0 = k.x;
    const pts: Point[] = [];
    for (let i = 0; i < n; i++) {
      const x = x0 + i * beat;
      k.add(BUG, x, 0, BUG_W, BUG_H);
      if (i < n - 1) pts.push([x + BUG_W / 2 + beat / 2, a[a.length >> 1] + mid]);
    }
    k.p.stars.push(pts);
    k.x = x0 + (n - 1) * beat + BUG_W;
    k.p.rest = 16;
  },
};

const box = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** The open way through a piece with bees in it, found on a side view. */
function laneOf(p: Piece, route: boolean): Point[] | null {
  const l = p.start - 80;
  const r = p.end + 80;
  const blocks = p.things
    .filter((t) => t[0] === BEE || t[0] === THORN || t[0] === ROCK)
    .map((t) => box(t[1], t[2], t[3], t[4]));
  const got = reachFrom(
    {
      outline: box(l, -20, r - l, 190),
      blocks,
      slow: [{ outline: box(l, 60, r - l, 120), cost: 3 }],
      radius: 16,
      cell: 20,
    },
    [l + 30, 20],
  );
  const goal: Point = [r - 30, 20];
  if (!got.has(goal, 30)) return null;
  return route ? got.route(goal, 30) : [goal];
}

/** Height of the ground at `x`, or -1 over a gap. */
function groundAt(p: Piece, x: number) {
  let h = 0;
  for (const t of p.things) {
    if (x < t[1] || x >= t[1] + t[3]) continue;
    if (t[0] === GAP) return -1;
    if (t[0] === ROCK && t[2] === 0 && t[3] > 40 && t[4] > h) h = t[4];
  }
  return h;
}
const terrain = (t: Thing) => t[0] === ROCK && t[3] > 40;

/** Whether a piece can be run with room for imperfect timing. */
export function playable(p: Piece): boolean {
  const { v, things } = p;
  const steps = (d: number) => d / v;
  /** Places that ask for a jump, as [from, to]. */
  const asks: [number, number][] = [];
  const bubbles = things.filter((t) => t[0] === BUBBLE);
  const ledges = things.filter((t) => t[0] === LEDGE);
  const pad = things.find((t) => t[0] === PAD);

  for (const t of things) {
    const [kind, x, y, w, h] = t;
    if (kind === GAP) {
      const a = groundAt(p, x - 1);
      const b = groundAt(p, x + w + 1);
      if (a < 0 || b < 0) return false;
      const rise = b - a;
      let span = steps(w);
      if (bubbles.length) {
        // Each hop between bubbles must be an easy one.
        let px = x;
        let py = a;
        for (const q of bubbles) {
          if (steps(q[1] - px) > 35 || q[2] - mid < 30 || q[2] - mid - py > 110) return false;
          px = q[1];
          py = q[2] - mid;
        }
        span = steps(x + w - px);
        if (span > reach(b - py, 0) * 0.85) return false;
      } else if (span > reach(rise, 0) * 0.62) {
        const most = rise <= -80 ? reach(rise, 2) * 0.62 : reach(rise, 1) * 0.66;
        if (span > most) return false;
      }
      asks.push([x, x + w]);
    } else if (terrain(t)) {
      const before = groundAt(p, x - 1);
      if (before >= 0 && h > before) {
        if (h - before > (pad && x - pad[1] < 40 * v ? 140 : 70)) return false;
        asks.push([x, x]);
      }
      if (h > 160 || steps(w) < 28) return false;
    } else if (kind === THORN || kind === BUG || kind === ROCK || (kind === BEE && y < 40)) {
      if (groundAt(p, x) !== (kind === BEE ? 0 : y)) return false;
      if (groundAt(p, x + w - 1) !== (kind === BEE ? 0 : y)) return false;
      if (steps(w + 20) > reach(0, 0) * 0.7) {
        // Only a bed bridged by ledges from end to end may be this wide.
        const end = ledges[ledges.length - 1];
        if (kind !== THORN || !end || ledges[0][1] > x || end[1] + end[3] < x + w) return false;
        asks.push([ledges[0][1], end[1] + end[3]]);
        continue;
      }
      asks.push([x, x + w]);
    } else if (kind === BEE) {
      if (y < 74) return false;
    }
  }
  asks.sort((m, n) => m[0] - n[0]);
  const bugs = things.every((t) => t[0] === BUG);
  for (let i = 1; i < asks.length; i++) {
    const [from, to] = [asks[i - 1][1], asks[i][0]];
    // A pad between two crossings does the jumping.
    const helped = things.some((t) => t[0] === PAD && t[1] >= from && t[1] < to);
    if (steps(to - from) < (bugs ? 18 : helped ? 20 : 26)) return false;
  }

  // Ledges must be within reach of the ground or the ledge before.
  for (let i = 0; i < ledges.length; i++) {
    const [, x, y, w, h] = ledges[i];
    const top = y + h;
    if (top > 170) return false;
    const under = groundAt(p, x + 1);
    if (i === 0 || (under > 0 && top - under <= 90)) {
      if (!pad && top - Math.max(0, under) > 90) return false;
    } else {
      const q = ledges[i - 1];
      const rise = top - (q[2] + q[4]);
      if (steps(x - (q[1] + q[3])) > reach(rise, 0) * 0.6) return false;
    }
    if (w < 100) return false;
  }

  for (const group of p.stars)
    for (const s of group) {
      if (s[1] > 400) return false;
      for (const t of things) {
        if (t[0] !== THORN && t[0] !== BEE && t[0] !== ROCK && t[0] !== BUG) continue;
        if (s[0] < t[1] - 30 || s[0] > t[1] + t[3] + 30) continue;
        if (s[0] > t[1] && s[0] < t[1] + t[3] && s[1] > t[2] && s[1] < t[2] + t[4]) return false;
        if (distanceToPath(s, box(t[1], t[2], t[3], t[4])) < (t[0] === ROCK ? 12 : 18))
          return false;
      }
    }
  if (things.some((t) => t[0] === BEE) && !laneOf(p, false)) return false;
  return true;
}

function draft(r: Random, f: Family, x: number, hard: number, twist: Twist): Piece {
  const k = new Draft(r, x, hard, twist);
  BUILD[f](k);
  return k.done(k.p.rest);
}

/** One plain rock, for when nothing drawn is fair. */
export function spare(x: number): Piece {
  const v = speedBy(x);
  const a = trace(JUMP, false);
  const x0 = x + 20 - ((a.length - 1) / 2) * v;
  const stars = [9, 15, 21].map((i): Point => [x0 + i * v, a[i] + mid]);
  return { things: [[ROCK, x, 0, 40, 40]], stars: [stars], start: x, end: x + 40, v, rest: 8 };
}

export function makePiece(r: Random, f: Family, x: number, hard: number, twist: Twist) {
  return generate(r, {
    make: (q) => draft(q, f, x, hard, twist),
    playable,
    tries: 8,
    fallback: () => spare(x),
  });
}
export const FAMILIES = Object.keys(FROM) as Family[];

/** Where each stretch begins. */
export const zoneStart = (i: number) => Math.round(distAt(i * ZONE));

export function makeLevel(r: Random, twist: Twist): Level {
  const lands = r.shuffle(LANDS).slice(0, ZONES);
  // The gentlest land on offer comes first.
  lands.sort((a, b) => LANDS.indexOf(a) - LANDS.indexOf(b));
  const things: Thing[] = [];
  const stars: Star[] = [];
  let group = 0;
  const put = (pts: Point[]) => {
    if (!pts.length) return;
    for (const [x, y] of pts) stars.push([Math.round(x), Math.round(y), group]);
    group++;
  };
  put(splitEdge([170, mid + 4], [270, mid + 4], 2));

  let x = 520;
  let count = 0;
  const recent: Family[] = [];
  const limit = COURSE - 700;
  while (x < limit) {
    let zone = 0;
    while (zone < ZONES - 1 && x >= zoneStart(zone + 1)) zone++;
    const hard = Math.min(1, x / COURSE);
    const v = speedBy(x);
    let piece: Piece;
    if (count === 0) piece = spare(x);
    else {
      const open = [...FAVORS[lands[zone]], ...TWISTED[twist], 'hurdles' as Family].filter(
        (f) => FROM[f] <= hard,
      );
      let fresh = open.filter((f) => !recent.includes(f));
      if (!fresh.length) fresh = open.filter((f) => f !== recent[0]);
      if (!fresh.length) fresh = open;
      // Early on, something must stand in the way.
      const f = count === 2 ? 'hurdles' : r.pick(fresh);
      recent.unshift(f);
      if (recent.length > 2) recent.pop();
      piece = makePiece(r, f, x, hard, twist);
    }
    if (piece.end > limit) break;
    count++;
    for (const t of piece.things) things.push(t);
    for (const g of piece.stars) put(g);
    // A breather where one stretch meets the next.
    const rest = r.int(40, 54) - Math.round(hard * 8) + piece.rest;
    let next = piece.end + Math.round(rest * v);
    const edge = zone < ZONES - 1 ? zoneStart(zone + 1) : Infinity;
    if (next > edge - 300 && next < edge + 300) {
      const from = Math.max(piece.end + 200, edge - 100);
      put(splitEdge([from, mid + 4], [from + 150, mid + 4], 3));
      next = Math.max(next, from + 150 + Math.round(50 * v));
    }
    x = next;
  }
  things.sort((a, b) => a[1] - b[1]);
  stars.sort((a, b) => a[0] - b[0]);
  return { lands, things, stars };
}
