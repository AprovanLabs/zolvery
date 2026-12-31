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
  CUSHION,
  dist,
  EACH,
  type Flick,
  first,
  fits,
  HI,
  judge,
  LO,
  left,
  lineY,
  MID,
  nearest,
  owner,
  POCKETS,
  QUEEN,
  R,
  SIZE,
  type State,
  TABLE,
} from './rules';

export interface Plan {
  at: number;
  dir: Point;
  power: number;
  score: number;
  disc: number;
}

const LEVEL = {
  easy: { aim: 0.09, power: 0.25, tries: 2, work: 20000, pick: 4 },
  medium: { aim: 0.055, power: 0.15, tries: 4, work: 40000, pick: 2 },
  hard: { aim: 0.028, power: 0.08, tries: 6, work: 60000, pick: 1 },
};

const clampX = (x: number) => Math.round(Math.max(LO, Math.min(HI, x)));

/** Power that carries the striker `d1` and then a disc `d2`. */
export function powerFor(d1: number, d2: number, cos: number) {
  const need = d1 + (d2 + 140) / Math.max(0.3, cos * cos);
  return Math.min(0.95, Math.max(0.25, TABLE.powerFor(need * 1.35) / 1000));
}

/** Whether a disc at `b` has a clear way into pocket `k`. */
function open(spots: readonly (Point | null)[], n: number, b: Point, m: Point, d: number) {
  const k = Math.max(0, d - R) / d;
  return TABLE.clear(spots, b, [b[0] + (m[0] - b[0]) * k, b[1] + (m[1] - b[1]) * k], [0, n]);
}

/** Direct shots that pocket one of `discs` from `seat`'s baseline, best first. */
export function plans(spots: readonly (Point | null)[], seat: number, discs: number[]): Plan[] {
  const out: Plan[] = [];
  const y = lineY(seat);
  const ahead = seat === 0 ? -1 : 1;
  for (const n of discs) {
    const b = spots[n]!;
    for (const h of POCKETS) {
      const m = h.at;
      const d2 = dist(b, m);
      const ux = (m[0] - b[0]) / d2;
      const uy = (m[1] - b[1]) / d2;
      const gx = b[0] - ux * 2 * R;
      const gy = b[1] - uy * 2 * R;
      if (gx < R || gy < R || gx > SIZE - R || gy > SIZE - R) continue;
      if (!open(spots, n, b, m, d2)) continue;
      const xs: number[] = [];
      const t = (y - gy) / uy;
      if (t < 0) {
        const straight = gx + ux * t;
        for (const off of [0, 50, -50, 120, -120]) xs.push(clampX(straight + off));
      }
      xs.push(LO, HI, clampX(gx));
      for (let i = 0; i < xs.length; i++) {
        const at = xs[i];
        if (xs.indexOf(at) < i || !fits(spots, seat, at)) continue;
        const d1 = dist([at, y], [gx, gy]);
        if (d1 < 4) continue;
        const dir: Point = [(gx - at) / d1, (gy - y) / d1];
        const cos = dir[0] * ux + dir[1] * uy;
        if (cos < 0.4) continue;
        if (!TABLE.clear(spots, [at, y], [gx, gy], [0, n])) continue;
        const back = dir[1] * ahead < 0 ? 0.3 : 0;
        const score = (cos * cos * cos * 1000) / (200 + d1 * 0.7 + d2) - back;
        out.push({ at, dir, power: powerFor(d1, d2, cos), score, disc: n });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Where to aim so the striker rebounds off wall `w` toward `p`. Walls slow only the part of the motion into them. */
export function mirror(p: Point, axis: number, w: number): Point {
  const q: Point = [p[0], p[1]];
  q[axis] = w - (p[axis] - w) / CUSHION;
  return q;
}

/** Shots off a wall that pocket one of `discs`. */
export function banks(spots: readonly (Point | null)[], seat: number, discs: number[]): Plan[] {
  const out: Plan[] = [];
  const y = lineY(seat);
  const far = SIZE - R;
  for (const n of discs) {
    const b = spots[n]!;
    for (const h of POCKETS) {
      const m = h.at;
      const d2 = dist(b, m);
      const ux = (m[0] - b[0]) / d2;
      const uy = (m[1] - b[1]) / d2;
      const g: Point = [b[0] - ux * 2 * R, b[1] - uy * 2 * R];
      if (g[0] < R || g[1] < R || g[0] > far || g[1] > far) continue;
      if (!open(spots, n, b, m, d2)) continue;
      for (const [axis, w] of [
        [0, R],
        [0, far],
        [1, seat === 0 ? R : far],
      ]) {
        const img = mirror(g, axis, w);
        // The way in that leaves the wall heading along (ux, uy).
        const into: Point = [ux, uy];
        into[axis] = -into[axis] / CUSHION;
        const xs: number[] = [LO, MID, HI];
        const t = (y - img[1]) / into[1];
        if (t < 0) xs.unshift(clampX(img[0] + into[0] * t));
        for (const at of xs) {
          if (!fits(spots, seat, at)) continue;
          const o: Point = [at, y];
          const da = dist(o, img);
          const dir: Point = [(img[0] - at) / da, (img[1] - y) / da];
          if (Math.abs(dir[axis]) < 0.15) continue;
          const k = (w - o[axis]) / dir[axis];
          const hit: Point = [at + dir[0] * k, y + dir[1] * k];
          if (hit[1 - axis] < 90 || hit[1 - axis] > SIZE - 90) continue;
          const k2 = dist(hit, g) || 1;
          const cos = ((g[0] - hit[0]) * ux + (g[1] - hit[1]) * uy) / k2;
          if (cos < 0.6) continue;
          if (!TABLE.clear(spots, o, hit, [0]) || !TABLE.clear(spots, hit, g, [0, n])) continue;
          const d1 = k + k2;
          const need = d1 + (d2 + 160) / (cos * cos);
          const power = Math.min(1, TABLE.powerFor(need * 1.7) / 1000);
          const score = (cos * cos * 1000) / (200 + d1 * 0.7 + d2);
          out.push({ at, dir, power, score, disc: n });
        }
      }
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Shots that drive another disc straight into `n` and on to a pocket. */
function pairs(spots: readonly (Point | null)[], seat: number, n: number): Plan[] {
  const out: Plan[] = [];
  const y = lineY(seat);
  const b = spots[n]!;
  for (let j = 1; j < spots.length; j++) {
    const q = spots[j];
    if (!q || j === n || dist(q, b) > 4 * R) continue;
    const dq = dist(q, b);
    const vx = (b[0] - q[0]) / dq;
    const vy = (b[1] - q[1]) / dq;
    for (const h of POCKETS) {
      const d2 = dist(b, h.at);
      if ((vx * (h.at[0] - b[0]) + vy * (h.at[1] - b[1])) / d2 < 0.97) continue;
      if (!open(spots, n, b, h.at, d2)) continue;
      const g: Point = [q[0] - vx * 2 * R, q[1] - vy * 2 * R];
      const t = (y - g[1]) / vy;
      if (t >= 0) continue;
      const at = clampX(g[0] + vx * t);
      if (!fits(spots, seat, at) || !TABLE.clear(spots, [at, y], g, [0, j])) continue;
      const d1 = dist([at, y], g);
      const dir: Point = [(g[0] - at) / d1, (g[1] - y) / d1];
      const cos = dir[0] * vx + dir[1] * vy;
      if (cos < 0.7) continue;
      out.push({ at, dir, power: powerFor(d1, d2 + 200, cos), score: 3 * cos, disc: n });
    }
  }
  return out;
}

/** Discs worth aiming at now. */
export function targets(s: State): number[] {
  if (s.solo) return [first(0)];
  const out: number[] = [];
  const queenOut = !!s.spots[QUEEN];
  if (queenOut) out.push(QUEEN);
  if (queenOut && left(s.spots, s.turn) === 1) return out;
  for (let n = first(s.turn); n < first(s.turn) + EACH; n++) if (s.spots[n]) out.push(n);
  return out;
}

function worth(s: State, from: Spots, p: Plan, power: number, work: { spend(n: number): boolean }) {
  from[0] = [p.at, lineY(s.turn)];
  const roll = TABLE.roll(from, 0, toShot(p.dir[0], p.dir[1], power));
  work.spend(roll.cost);
  const seat = s.turn;
  if (s.solo) {
    if (roll.drops.some((d) => d.body === 0)) return -100;
    return roll.spots[first(0)] ? 0 : 100;
  }
  const o = judge({ ...s, spots: from }, roll);
  if (o.winner !== null) return o.winner === seat ? 1000 : -1000;
  let v = o.foul ? -100 : 0;
  for (const n of o.sunk) v += owner(n) === seat ? 100 : -70;
  if (o.news === 'kept') v += 80;
  if (o.news === 'cover') v += 70;
  if (o.news === 'back' && s.cover) v -= 40;
  // Reward moving one's own discs toward pockets.
  for (let n = first(seat); n < first(seat) + EACH; n++) {
    const a = from[n];
    const b = o.spots[n];
    if (!a || !b || o.back.includes(n)) continue;
    let was = Infinity;
    let now = Infinity;
    for (const h of POCKETS) {
      was = Math.min(was, dist(a, h.at));
      now = Math.min(now, dist(b, h.at));
    }
    v += (was - now) / 20;
  }
  return v;
}

/** Where a player might look first. */
export function opening(s: State): Point {
  const o = s.spots[0];
  const ahead: Point = [0, s.turn === 0 ? -1 : 1];
  if (!o) return ahead;
  if (!s.solo && s.shots[0] + s.shots[1] === 0) return ahead;
  const list = s.solo?.tricks[s.solo.at].kind === 'pair' ? [first(1)] : targets(s);
  let best: Point | null = null;
  let near = Infinity;
  for (const n of list) {
    const b = s.spots[n]!;
    const d = dist(o, b) - (TABLE.cast(s.spots, 0, b[0] - o[0], b[1] - o[1]).body === n ? 1000 : 0);
    if (d < near) {
      near = d;
      best = b;
    }
  }
  return best ? [best[0] - o[0], best[1] - o[1]] : ahead;
}

export function choose(s: State, strength: Strength, random: Random): Flick {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const seat = s.turn;
  const y = lineY(seat);
  const done = (at: number, dir: Point, power: number, steady = 1): Flick => ({
    ...wobble(toShot(dir[0], dir[1], power), random, L.aim * steady, L.power),
    at,
  });

  if (!s.solo && s.shots[0] + s.shots[1] === 0) {
    const at = MID + random.int(-120, 120);
    return done(at, [MID - at + random.int(-15, 15), MID - y], 1, 0.3);
  }

  const discs = targets(s);
  const from = s.spots.slice();
  const work = budget(L.work);
  let best: { plan: Plan; power: number; value: number } | null = null;
  let tries = 0;
  const attempt = (plan: Plan, power: number) => {
    tries++;
    const value = worth(s, from, plan, power, work) + plan.score;
    if (!best || value > best.value) best = { plan, power, value };
    return value;
  };
  const found = () => best as { plan: Plan; power: number; value: number } | null;

  // The best start for each disc and pocket, so trials differ.
  const all = plans(s.spots, seat, discs);
  if (s.solo) all.unshift(...pairs(s.spots, seat, discs[0]));
  const picks: Plan[] = [];
  for (const p of all) {
    if (picks.some((q) => q.disc === p.disc && Math.abs(q.at - p.at) < 100)) continue;
    picks.push(p);
    if (picks.length >= 5) break;
  }
  if (L.pick > 1 && picks.length > 1) {
    const i = random.int(0, Math.min(L.pick, picks.length) - 1);
    picks.unshift(picks.splice(i, 1)[0]);
  }
  for (const p of picks) {
    for (const k of strength === 'easy' ? [1] : [1, 1.3]) {
      if (tries >= L.tries || (work.done && tries)) break;
      if (attempt(p, Math.min(1, p.power * k)) >= 60) break;
    }
    if ((found()?.value ?? 0) >= 60 && strength !== 'hard') break;
    if (tries >= L.tries || work.done) break;
  }
  if ((found()?.value ?? 0) >= 60) {
    const b = found()!;
    return done(b.plan.at, b.plan.dir, b.power);
  }

  if (strength === 'hard' || s.solo) {
    for (const p of banks(s.spots, seat, discs).slice(0, 2)) {
      if (work.spent > L.work * 1.5 && tries) break;
      if (attempt(p, p.power) >= 60) break;
    }
    if ((found()?.value ?? 0) >= 60) {
      const b = found()!;
      return done(b.plan.at, b.plan.dir, b.power);
    }
  }

  // Nothing clean: knock a disc about and hope.
  const order = random.shuffle(discs);
  let extra = 0;
  for (let i = 0; i < 24 && extra < 4; i++) {
    if (extra && work.spent > L.work * 2) break;
    const n = order[i % order.length];
    const b = s.spots[n]!;
    const at = nearest(s.spots, seat, i < 2 ? b[0] + random.int(-80, 80) : random.int(LO, HI));
    const off = (random.next() - 0.5) * 2 * R;
    const dir: Point = [b[0] - at + off, b[1] - y];
    const c = TABLE.cast(s.spots, 0, dir[0], dir[1], [at, y]);
    if (c.body < 0 || (c.body !== n && i < 16)) continue;
    extra++;
    const power = Math.min(1, TABLE.powerFor(c.distance + 900) / 1000);
    if (attempt({ at, dir, power, score: 0, disc: n }, power) >= 60) break;
    if (extra >= 2 && (found()?.value ?? -1) >= 0) break;
  }
  const b = found();
  if (b) return done(b.plan.at, b.plan.dir, b.power, 0.6);
  const at = s.spots[0]![0];
  return done(at, [0, seat === 0 ? -1 : 1], 0.6);
}
