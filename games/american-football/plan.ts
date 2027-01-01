// Sketched plays: what a drawn line means, how plans counter each other, and
// how a plan travels in one short input. Places are whole yards past the line
// of scrimmage and yards across the field. No DOM.

export const WIDE = 36;
export const MID = WIDE / 2;
export type Spot = readonly [number, number];

export const QB = 0;
export const BACK = 1;
export const SIDE = 5;
export const ALL = 10;

/** Quarterback, back, three receivers, then five defenders. */
export const LINEUP: readonly Spot[] = [
  [-6, 18],
  [-6, 23],
  [-2, 5],
  [-2, 31],
  [-2, 11],
  [2, 18],
  [4, 25],
  [5, 5],
  [5, 31],
  [13, 16],
];
export const ROLES = [
  'Passer',
  'Back',
  'Wing',
  'Wing',
  'Slot',
  'Rusher',
  'Rover',
  'Corner',
  'Corner',
  'Safety',
];

export const NEAR = -8;
export const FAR = 30;
export const MOST_POINTS = 4;
/** A route ending this far downfield or nearer is quick. */
export const QUICK = 11;

// Assignments. Offense: `none` blocks, `path` runs a route.
export const NONE = 0;
export const PATH = 1;
export const RUSH = 2;
export const GUARD = 3;
export const ZONE = 4;

export interface Job {
  kind: number;
  /** The receiver guarded. */
  on: number;
  pts: Spot[];
}

export interface Plan {
  /** One job per player of the side, 0 to 4. */
  jobs: Job[];
  /** The player who takes a handoff, or 0 for a pass. */
  run: number;
  /** The player this seat controls, or -1 to watch. */
  ctrl: number;
  kick: boolean;
}

export const job = (kind = NONE, pts: readonly Spot[] = [], on = 0): Job => ({
  kind,
  on,
  pts: pts.slice(0, MOST_POINTS),
});

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const snapSpot = (x: number, y: number): Spot => [
  clamp(Math.round(x), NEAR, FAR) + 0,
  clamp(Math.round(y), 2, WIDE - 2),
];

// Reading a sketch

export type Attack = 'run' | 'quick' | 'deep';
export type Cover = 'blitz' | 'man' | 'zone';
export const ATTACKS: readonly Attack[] = ['run', 'quick', 'deep'];
export const COVERS: readonly Cover[] = ['blitz', 'man', 'zone'];

export const NAMES: Record<Attack | Cover, string> = {
  run: 'Run',
  quick: 'Quick',
  deep: 'Deep',
  blitz: 'Blitz',
  man: 'Man',
  zone: 'Zone',
};

/** What each attack beats and what beats it. The third meeting is even. */
export const BEATS: Record<Attack, Cover> = { run: 'zone', quick: 'blitz', deep: 'man' };
export const LOSES: Record<Attack, Cover> = { run: 'man', quick: 'zone', deep: 'blitz' };
export const WHY: Record<string, string> = {
  'run-zone': 'Defenders dropped back and left room to run',
  'quick-blitz': 'The blitz left the short field open',
  'deep-man': 'Deep routes burned single coverage',
  'run-man': 'Tight coverage swarmed the run',
  'quick-zone': 'Defenders sat in the short windows',
  'deep-blitz': 'The blitz arrived before deep routes opened',
};

export const edgeOf = (a: Attack, c: Cover) => (BEATS[a] === c ? 1 : LOSES[a] === c ? -1 : 0);
export const beatenBy = (c: Cover) => ATTACKS.find((a) => BEATS[a] === c)!;
export const stoppedBy = (c: Cover) => ATTACKS.find((a) => LOSES[a] === c)!;

export const isDeep = (j: Job) => j.kind === PATH && j.pts[j.pts.length - 1][0] > QUICK;

export function attackOf(p: Plan): Attack {
  if (p.run) return 'run';
  let deep = 0;
  let quick = 0;
  for (let i = 1; i < SIDE; i++) {
    const j = p.jobs[i];
    if (j.kind !== PATH) continue;
    if (isDeep(j)) deep++;
    else quick++;
  }
  return deep > 0 && deep >= quick ? 'deep' : 'quick';
}

export function coverOf(p: Plan): Cover {
  let rush = 0;
  let man = 0;
  let zone = 0;
  for (const j of p.jobs) {
    if (j.kind === RUSH) rush++;
    else if (j.kind === GUARD) man++;
    else zone++;
  }
  if (rush >= 2) return 'blitz';
  return man > zone ? 'man' : 'zone';
}

/** How sharply a route bends at its sharpest point, from 0 (straight) to 2. */
export function bend(from: Spot, pts: readonly Spot[]) {
  let most = 0;
  let a = from;
  for (let k = 0; k + 1 < pts.length; k++) {
    const b = pts[k];
    const c = pts[k + 1];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const vx = c[0] - b[0];
    const vy = c[1] - b[1];
    const n = len(ux, uy) * len(vx, vy);
    if (n > 0) most = Math.max(most, 1 - (ux * vx + uy * vy) / n);
    a = b;
  }
  return most;
}

/** Thins a freehand stroke to a few corners. */
export function thin(stroke: readonly Spot[], most = MOST_POINTS): Spot[] {
  if (stroke.length < 2) return [];
  const keep = (tol: number) => {
    const out = [0];
    const split = (a: number, b: number) => {
      const [ax, ay] = stroke[a];
      const dx = stroke[b][0] - ax;
      const dy = stroke[b][1] - ay;
      const n = len(dx, dy) || 1;
      let far = 0;
      let at = -1;
      for (let i = a + 1; i < b; i++) {
        const px = stroke[i][0] - ax;
        const py = stroke[i][1] - ay;
        const d = n < 1.5 ? len(px, py) : Math.abs(px * dy - py * dx) / n;
        if (d > far) {
          far = d;
          at = i;
        }
      }
      if (at > 0 && far > tol) {
        split(a, at);
        out.push(at);
        split(at, b);
      }
    };
    split(0, stroke.length - 1);
    out.push(stroke.length - 1);
    return out;
  };
  let tol = 1.6;
  let idx = keep(tol);
  while (idx.length - 1 > most) {
    tol *= 1.4;
    idx = keep(tol);
    if (tol > 60) idx = [0, stroke.length - 1];
  }
  const pts: Spot[] = [];
  let last = stroke[0];
  idx.slice(1).forEach((i, k) => {
    const p = snapSpot(stroke[i][0], stroke[i][1]);
    const end = k === idx.length - 2;
    if (len(p[0] - last[0], p[1] - last[1]) >= (end ? 1 : 2.5)) {
      pts.push(p);
      last = p;
    }
  });
  return pts;
}

const nearestFoe = (x: number, y: number, within: number) => {
  let best = -1;
  let near = within;
  for (let i = 0; i < SIDE; i++) {
    const d = len(LINEUP[i][0] - x, LINEUP[i][1] - y);
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return best;
};

/** What a line drawn from defender `d` asks of them. */
export function assign(d: number, stroke: readonly Spot[]): Job | null {
  const end = stroke[stroke.length - 1];
  const from = LINEUP[SIDE + d];
  if (!end || len(end[0] - from[0], end[1] - from[1]) < 2) return null;
  const foe = nearestFoe(end[0], end[1], 3.2);
  if (foe === QB || (foe < 0 && end[0] < -1)) return job(RUSH, [LINEUP[QB]]);
  if (foe > 0) return job(GUARD, [LINEUP[foe]], foe);
  const [x, y] = snapSpot(end[0], end[1]);
  return job(ZONE, [[clamp(x, 2, FAR), y]]);
}

/** Applies a line drawn from offensive player `i`. A line from the passer is a run. */
export function draw(p: Plan, i: number, stroke: readonly Spot[]): Plan {
  const pts = thin(stroke);
  if (!pts.length) return p;
  const jobs = p.jobs.slice();
  if (i === QB) {
    jobs[BACK] = job(PATH, pts);
    return { ...p, jobs, run: BACK };
  }
  jobs[i] = job(PATH, pts);
  return { ...p, jobs };
}

// Wire format: one character per number.

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const ch = (n: number) => ABC[clamp(Math.round(n), 0, 63)];
const num = (s: string, i: number) => (i < s.length ? ABC.indexOf(s[i]) : -1);

/** Packs a plan into at most 60 characters. `mask` names the players it speaks for. */
export function pack(p: Plan, mask = 31): string {
  let out = ch(mask) + ch(p.run + (p.kick ? 8 : 0)) + ch(p.ctrl + 1);
  for (let i = 0; i < SIDE; i++) {
    if (!(mask & (1 << i))) continue;
    const j = p.jobs[i];
    const pts = j.pts.slice(0, MOST_POINTS);
    out += ch(j.kind * 8 + pts.length) + ch(j.on);
    for (const [x, y] of pts) out += ch(x - NEAR) + ch(y);
  }
  return out;
}

export function unpack(s: unknown): { plan: Plan; mask: number } | null {
  if (typeof s !== 'string' || s.length < 3 || s.length > 70) return null;
  const mask = num(s, 0);
  const head = num(s, 1);
  const ctrl = num(s, 2) - 1;
  if (mask < 0 || mask > 31 || head < 0 || ctrl < -1 || ctrl >= SIDE) return null;
  const run = head & 7;
  if (run >= SIDE) return null;
  const jobs = [job(), job(), job(), job(), job()];
  let at = 3;
  for (let i = 0; i < SIDE; i++) {
    if (!(mask & (1 << i))) continue;
    const h = num(s, at);
    const on = num(s, at + 1);
    at += 2;
    if (h < 0 || on < 0 || on >= SIDE) return null;
    const kind = h >> 3;
    const n = h & 7;
    if (kind > ZONE || n > MOST_POINTS || (kind !== NONE && n === 0)) return null;
    if (kind === GUARD && on === QB) return null;
    const pts: Spot[] = [];
    for (let k = 0; k < n; k++) {
      const x = num(s, at);
      const y = num(s, at + 1);
      at += 2;
      if (x < 0 || y < 0) return null;
      pts.push(snapSpot(x + NEAR, y));
    }
    jobs[i] = job(kind, pts, on);
  }
  return { plan: { jobs, run, ctrl, kick: (head & 8) !== 0 }, mask };
}

// Ready-made sketches to start from.

const R = (...pts: Spot[]) => job(PATH, pts);
const B = job();
const rush = () => job(RUSH, [LINEUP[QB]]);
const guard = (on: number) => job(GUARD, [LINEUP[on]], on);
const zone = (x: number, y: number) => job(ZONE, [[x, y]]);
const attack = (run: number, ...jobs: Job[]): Plan => ({
  jobs: [job(), ...jobs],
  run,
  ctrl: QB,
  kick: false,
});
const cover = (...jobs: Job[]): Plan => ({ jobs, run: 0, ctrl: 4, kick: false });

export const BOOK: Record<Attack | Cover, Plan[]> = {
  run: [
    attack(BACK, R([-2, 20], [6, 21], [16, 22]), R([8, 6]), R([8, 30]), B),
    attack(BACK, R([-5, 28], [2, 30], [14, 29]), R([8, 6]), B, R([6, 14])),
    attack(BACK, R([-4, 16], [2, 13], [14, 12]), B, R([8, 30]), B),
  ],
  quick: [
    attack(0, R([-3, 28], [2, 31]), R([2, 5], [7, 12]), R([2, 31], [7, 24]), R([5, 11], [6, 5])),
    attack(0, B, R([5, 5], [5, 2]), R([6, 31], [7, 20]), R([4, 12], [8, 22])),
    attack(0, R([-1, 24], [5, 22]), R([7, 5], [6, 8]), R([8, 31], [7, 28]), R([3, 14], [6, 24])),
  ],
  deep: [
    attack(0, B, R([24, 5]), R([10, 31], [22, 20]), R([8, 11], [20, 4])),
    attack(0, R([0, 25], [6, 26]), R([10, 5], [22, 15]), R([24, 31]), R([9, 12], [18, 24])),
    attack(0, B, R([12, 6], [14, 18], [22, 22]), R([9, 30], [20, 33]), R([24, 13])),
  ],
  blitz: [
    cover(rush(), rush(), guard(2), guard(3), zone(17, 16)),
    cover(rush(), rush(), rush(), guard(3), zone(16, 14)),
  ],
  man: [
    cover(rush(), guard(1), guard(2), guard(3), guard(4)),
    cover(rush(), guard(4), guard(2), guard(3), zone(17, 18)),
  ],
  zone: [
    cover(rush(), zone(7, 26), zone(8, 8), zone(16, 27), zone(17, 10)),
    cover(rush(), zone(6, 20), zone(7, 9), zone(7, 29), zone(17, 18)),
  ],
};

/** A ready-made play by number: its style times 4, plus its place in the book. */
export function bookPlay(offense: boolean, code: number): Plan | null {
  const style = (offense ? ATTACKS : COVERS)[code >> 2];
  return style ? (BOOK[style][code & 3] ?? null) : null;
}

export const copyPlan = (p: Plan): Plan => ({
  ...p,
  jobs: p.jobs.map((j) => job(j.kind, j.pts, j.on)),
});
