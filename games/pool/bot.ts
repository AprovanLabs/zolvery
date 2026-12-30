import {
  budget,
  type Point,
  type Random,
  type Spots,
  type Strength,
  toShot,
  wobble,
} from 'zolvery';
import {
  canPlace,
  H,
  HEAD,
  judge,
  MOUTHS,
  R,
  type State,
  type Stroke,
  TABLE,
  targets,
  W,
} from './table';

interface Plan {
  from: Point;
  dir: Point;
  power: number;
  score: number;
  ball: number;
}

const LEVEL = {
  easy: { aim: 0.04, power: 0.25, tries: 2, work: 30000, pick: 4 },
  medium: { aim: 0.018, power: 0.15, tries: 6, work: 70000, pick: 2 },
  hard: { aim: 0.006, power: 0.06, tries: 14, work: 140000, pick: 1 },
};

const dist = (a: Point, b: Point) =>
  Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

/** Whether a ball heading along (ux, uy) enters pocket k cleanly. */
function enters(k: number, ux: number, uy: number) {
  if (k === 1 || k === 4) return (k === 1 ? -uy : uy) > 0.55;
  const cx = k % 3 === 0 ? -Math.SQRT1_2 : Math.SQRT1_2;
  const cy = k < 3 ? -Math.SQRT1_2 : Math.SQRT1_2;
  return ux * cx + uy * cy > 0.72;
}

/** Whether ball n has a clear way to a pocket. */
function open(spots: readonly (Point | null)[], b: Point, m: Point, d: number, n: number) {
  const k = Math.max(0, d - 3 * R) / d;
  const stop: Point = [b[0] + (m[0] - b[0]) * k, b[1] + (m[1] - b[1]) * k];
  if (!TABLE.clear(spots, b, stop, [0, n])) return false;
  for (let j = 1; j < spots.length; j++) {
    const q = spots[j];
    if (!q || j === n) continue;
    const t = Math.max(
      0,
      Math.min(d, ((q[0] - b[0]) * (m[0] - b[0]) + (q[1] - b[1]) * (m[1] - b[1])) / d),
    );
    if (dist(q, [b[0] + ((m[0] - b[0]) * t) / d, b[1] + ((m[1] - b[1]) * t) / d]) < 2 * R)
      return false;
  }
  return true;
}

/** Direct pots from `from`, best first. */
export function plans(spots: readonly (Point | null)[], from: Point, legal: number[]): Plan[] {
  const out: Plan[] = [];
  for (const n of legal) {
    const b = spots[n]!;
    for (let k = 0; k < 6; k++) {
      const m = MOUTHS[k];
      const d2 = dist(b, m);
      const ux = (m[0] - b[0]) / d2;
      const uy = (m[1] - b[1]) / d2;
      if (!enters(k, ux, uy)) continue;
      const ghost: Point = [b[0] - ux * 2 * R, b[1] - uy * 2 * R];
      const d1 = dist(from, ghost);
      if (d1 < 1) continue;
      const dir: Point = [(ghost[0] - from[0]) / d1, (ghost[1] - from[1]) / d1];
      const cos = dir[0] * ux + dir[1] * uy;
      if (cos < 0.3) continue;
      if (!TABLE.clear(spots, from, ghost, [0, n])) continue;
      if (!open(spots, b, m, d2, n)) continue;
      // Distance the cue ball would need to carry the object ball home.
      const need = d1 + (d2 + 120) / (cos * cos);
      const power = Math.min(0.85, Math.max(0.22, TABLE.powerFor(need * 1.5) / 1000));
      const score = (cos * cos * 1000) / (150 + d1 * 0.6 + d2) - (k === 1 || k === 4 ? 0.2 : 0);
      out.push({ from, dir, power, score, ball: n });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function placements(s: State, legal: number[]): Point[] {
  const out: Point[] = [s.spots[0]!];
  for (const n of legal.slice(0, 8)) {
    const b = s.spots[n]!;
    for (let k = 0; k < 6; k++) {
      const m = MOUTHS[k];
      const d = dist(b, m);
      const ux = (m[0] - b[0]) / d;
      const uy = (m[1] - b[1]) / d;
      if (!enters(k, ux, uy) || !open(s.spots, b, m, d, n)) continue;
      for (const lean of [0.15, -0.15]) {
        const p: Point = [
          Math.round((b[0] - (ux - uy * lean) * 150) * 10) / 10,
          Math.round((b[1] - (uy + ux * lean) * 150) * 10) / 10,
        ];
        if (canPlace(s, p)) out.push(p);
      }
    }
  }
  return out;
}

function worth(
  s: State,
  from: Spots,
  stroke: Stroke,
  work: { spend(n: number): boolean },
  look: boolean,
) {
  const roll = TABLE.roll(from, 0, stroke);
  work.spend(roll.cost);
  const v = judge({ ...s, spots: from }, roll);
  if (v.end) return v.end * 1000;
  if (v.foul) return -100;
  if (!v.again) return 0;
  let score = 100 + v.potted.length * 5;
  if (look && roll.spots[0]) {
    const next = plans(roll.spots, roll.spots[0], targets(s.kind, roll.spots, v.group));
    score += next.length ? Math.min(30, next[0].score * 10) : 0;
  }
  return score;
}

/** Where a player would look first. */
export function opening(s: State): Point {
  const cue = s.spots[0] ?? [HEAD, H / 2];
  const legal = targets(s.kind, s.spots, s.groups[s.turn]);
  if (!legal.length) return [1, 0];
  const seen = legal.filter((n) => {
    const b = s.spots[n]!;
    return TABLE.cast(s.spots, 0, b[0] - cue[0], b[1] - cue[1]).body === n;
  });
  const best = s.breaking ? undefined : plans(s.spots, cue, seen)[0];
  if (best) {
    const b = s.spots[best.ball]!;
    return [b[0] - cue[0], b[1] - cue[1]];
  }
  const near = (seen.length ? seen : legal)
    .map((n) => s.spots[n]!)
    .sort((a, b) => dist(cue, a) - dist(cue, b))[0];
  return [near[0] - cue[0], near[1] - cue[1]];
}

export function choose(s: State, strength: Strength, random: Random): Stroke {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const cue = s.spots[0]!;
  const done = (from: Point, dir: Point, power: number, spin = 0, steady = 1): Stroke => {
    const st: Stroke = wobble(toShot(dir[0], dir[1], power, spin), random, L.aim * steady, L.power);
    if (s.hand && (from[0] !== cue[0] || from[1] !== cue[1])) st.at = from;
    return st;
  };

  if (s.breaking) {
    const at: Point = [HEAD - 20, H / 2 + random.int(-60, 60)];
    let apex = s.spots[1]!;
    for (const p of s.spots.slice(1)) if (p && p[0] < apex[0]) apex = p;
    return done(at, [apex[0] - at[0], apex[1] - at[1] + random.int(-3, 3)], 1, 0, 0.2);
  }

  const legal = targets(s.kind, s.spots, s.groups[s.turn]);
  const starts = s.hand === 'table' ? placements(s, legal) : [cue];
  let all: Plan[] = [];
  for (const p of starts) all = all.concat(plans(s.spots, p, legal));
  all.sort((a, b) => b.score - a.score);
  if (L.pick > 1 && all.length > 1) {
    const i = random.int(0, Math.min(L.pick, all.length) - 1);
    all.unshift(all.splice(i, 1)[0]);
  }

  const work = budget(L.work);
  let best: { plan: Plan; power: number; spin: number; value: number } | null = null;
  let tries = 0;
  const variants: [number, number][] =
    strength === 'hard'
      ? [
          [1, 0],
          [1.35, 0],
          [1.1, -0.8],
          [1, 0.8],
        ]
      : [
          [1, 0],
          [1.4, 0],
        ];
  for (const plan of all.slice(0, strength === 'hard' ? 5 : 3)) {
    const from = s.spots.slice();
    from[0] = plan.from;
    for (const [k, spin] of variants) {
      if (tries >= L.tries || work.done) break;
      tries++;
      const power = Math.min(1, plan.power * k);
      const value =
        worth(s, from, toShot(plan.dir[0], plan.dir[1], power, spin), work, strength === 'hard') +
        plan.score;
      if (!best || value > best.value) best = { plan, power, spin, value };
      if (value >= 100 && strength !== 'hard') break;
    }
    if (best && best.value >= 100 && strength !== 'hard') break;
  }
  if (best && best.value >= 100) return done(best.plan.from, best.plan.dir, best.power, best.spin);

  // No pot on: find a safe, legal contact.
  let safe: { from: Point; dir: Point; power: number; value: number } | null = null;
  const origins = s.hand === 'table' ? [cue, ...starts.slice(1, 3)] : [cue];
  const consider = (o: Point, dir: Point, power: number) => {
    const from = s.spots.slice();
    from[0] = o;
    const value = worth(s, from, toShot(dir[0], dir[1], power), work, false);
    if (!safe || value > safe.value) safe = { from: o, dir, power, value };
    return value;
  };
  const near = legal.slice().sort((a, b) => dist(cue, s.spots[a]!) - dist(cue, s.spots[b]!));
  outer: for (const o of origins)
    for (const n of near.slice(0, 4)) {
      const b = s.spots[n]!;
      const d = dist(o, b);
      const ux = (b[0] - o[0]) / d;
      const uy = (b[1] - o[1]) / d;
      for (const off of [0, 0.9, -0.9]) {
        const t: Point = [b[0] - uy * off * R, b[1] + ux * off * R];
        const dir: Point = [t[0] - o[0], t[1] - o[1]];
        if (TABLE.cast(s.spots, 0, dir[0], dir[1], o).body !== n) continue;
        const power = Math.min(0.7, TABLE.powerFor(d + 500) / 1000);
        if (consider(o, dir, power) >= 0) break outer;
        if (work.spent > L.work * 1.5) break outer;
      }
    }
  if (!safe || (safe as { value: number }).value < 0) {
    // Snookered: try kicking off each cushion.
    const b = s.spots[near[0]]!;
    const mirrors: Point[] = [
      [2 * R - b[0], b[1]],
      [2 * (W - R) - b[0], b[1]],
      [b[0], 2 * R - b[1]],
      [b[0], 2 * (H - R) - b[1]],
    ];
    for (const m of mirrors) {
      if (work.spent > L.work * 2) break;
      if (consider(cue, [m[0] - cue[0], m[1] - cue[1]], 0.6) >= 0) break;
    }
    if (!safe) {
      for (let i = 0; i < 6 && work.spent < L.work * 2.5; i++)
        if (consider(cue, [random.next() - 0.5, random.next() - 0.5], 0.6) >= 0) break;
    }
  }
  const pick = safe as { from: Point; dir: Point; power: number; value: number } | null;
  if (pick) return done(pick.from, pick.dir, pick.power, 0, 0.5);
  const b = s.spots[near[0]]!;
  return done(cue, [b[0] - cue[0], b[1] - cue[1]], 0.5);
}
