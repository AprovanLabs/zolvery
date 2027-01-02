import { budget, clampTo, type Point, type Random, type Strength, toShot, wobble } from 'zolvery';
import {
  type Course,
  courseOf,
  dist,
  frontOf,
  goalOf,
  type Hoop,
  inside,
  judge,
  type Kind,
  type Outcome,
  R,
  ready,
  type State,
  type Stroke,
  targetOf,
} from './lawn';

interface Level {
  aim: number;
  power: number;
  tries: number;
  work: number;
  /** How much other balls' positions matter. */
  care: number;
  /** How much a chance to hit another ball is worth. */
  chase: number;
  /** Farthest a ball is chased. */
  far: number;
  /** Noise in judging plans. */
  loose: number;
}

const LEVEL: Record<Strength, Level> = {
  easy: { aim: 0.15, power: 0.4, tries: 5, work: 8000, care: 0, chase: 0.5, far: 200, loose: 50 },
  medium: {
    aim: 0.1,
    power: 0.28,
    tries: 9,
    work: 16000,
    care: 0.5,
    chase: 0.9,
    far: 340,
    loose: 15,
  },
  hard: {
    aim: 0.065,
    power: 0.18,
    tries: 14,
    work: 26000,
    care: 1,
    chase: 1.1,
    far: 460,
    loose: 0,
  },
};

type Field = readonly (Point | null)[];

/** Chance, roughly 0 to 1, that ball i at p runs hoop h next. */
export function chanceAt(c: Course, spots: Field, i: number, p: Point, h: Hoop) {
  const ahead = (h.x - p[0]) * h.way;
  const off = Math.abs(p[1] - h.y);
  if (ahead < 8) return 0;
  const d = Math.sqrt(ahead * ahead + off * off);
  const square = ahead / d;
  if (square < 0.6) return 0;
  if (!c.lawn.clear(spots, p, [h.x, h.y], [i])) return 0;
  return clampTo((square - 0.5) * 2 * (1.15 - d / 600), 0.05, 1);
}

/** How well placed ball i is, from 0 to 100. */
export function lie(c: Course, spots: Field, i: number, score: number) {
  const p = spots[i]!;
  const h = c.route[score];
  if (!h) {
    const d = dist(p, c.stake) || 1;
    const near: Point = [
      c.stake[0] + ((p[0] - c.stake[0]) * 32) / d,
      c.stake[1] + ((p[1] - c.stake[1]) * 32) / d,
    ];
    return clampTo(100 - d / 7, 20, 100) * (c.lawn.clear(spots, p, near, [i]) ? 1 : 0.6);
  }
  const near = clampTo(55 - dist(p, frontOf(h)) / 12, 0, 55);
  const ch = chanceAt(c, spots, i, p, h);
  return ch ? Math.max(near, 40 + 60 * ch) : near;
}

/** Where to go next from p to get in front of hoop h. */
export function wayTo(c: Course, spots: Field, i: number, p: Point, h: Hoop): Point {
  const front = frontOf(h, 120);
  const ahead = (h.x - p[0]) * h.way;
  if (ahead >= 20 && c.lawn.clear(spots, p, front, [i])) return front;
  let best = front;
  let low = Infinity;
  for (const k of [1, -1]) {
    const q = inside([h.x - h.way * 70, h.y + k * 100]);
    const d = dist(p, q);
    if (d < 40) continue;
    const cost = d + dist(q, front) + (c.lawn.clear(spots, p, q, [i]) ? 0 : 400);
    if (cost < low) {
      low = cost;
      best = q;
    }
  }
  return best;
}

interface Plan {
  dir: Point;
  d: number;
  kind?: Kind;
  /** Rough promise, for ordering. */
  guess: number;
}

/** How much farther a rolling pair must be struck for the striker to arrive. */
const CARRY = 2.2;

function plans(s: State, L: Level, random: Random): Plan[] {
  const me = s.turn;
  const c = courseOf(s);
  const score = s.scores[me];
  const h = c.route[score];
  const out: Plan[] = [];
  const goal = h ? frontOf(h, 110) : c.stake;
  const add = (o: Point, to: Point, d: number, guess: number, kind?: Kind) =>
    out.push({ dir: [to[0] - o[0], to[1] - o[1]], d, guess, kind });

  if (s.beside >= 0) {
    const o = s.spots[s.beside]!;
    const d = dist(o, goal);
    if (h && chanceAt(c, s.spots, s.beside, o, h) > 0.2) {
      const at: Point = [h.x, h.y];
      add(o, at, dist(o, at) + 90, 110, 'slip');
    }
    if (!h) add(o, c.stake, d + 150, 130, 'slip');
    const way = h ? wayTo(c, s.spots, s.beside, o, h) : c.stake;
    const w = Math.max(40, dist(o, way));
    add(o, way, w, 80, 'slip');
    add(o, way, w * CARRY, 75, 'roll');
    const theirs = targetOf(c, s.scores[s.beside]);
    const away: Point = [o[0] * 2 - theirs[0], o[1] * 2 - theirs[1] + 1];
    add(o, away, 900, 60 + (d < 160 ? 30 : 0), 'knock');
    if (L.care) {
      add(o, way, w * CARRY * 1.3, 70, 'roll');
      if (h) {
        const deep = frontOf(h, 170);
        add(o, deep, dist(o, deep), 65, 'slip');
      }
      // Carry the pair toward another ball to keep the turn alive.
      s.spots.forEach((q, j) => {
        if (!q || j === me || s.used.includes(j)) return;
        const e = dist(o, q);
        if (e < 120 || e > 500) return;
        const stop: Point = [q[0] + ((o[0] - q[0]) * 80) / e, q[1] + ((o[1] - q[1]) * 80) / e];
        add(o, stop, (e - 80) * CARRY, 62, 'roll');
      });
    }
    return out;
  }

  const p = s.spots[me]!;
  if (h) {
    const ch = chanceAt(c, s.spots, me, p, h);
    const at: Point = [h.x, h.y];
    const d = dist(p, at);
    if (ch > 0.08) {
      const next = c.route[score + 1];
      const after = next ? frontOf(next) : c.stake;
      const carry = clampTo((after[0] - h.x) * h.way, 70, 360);
      add(p, at, d + carry, 100 + ch * 50);
      add(p, at, d + 80, 95 + ch * 50);
      if (L.care) add(p, at, d + 200, 90 + ch * 50);
    }
    if (ch < 0.75) {
      const way = wayTo(c, s.spots, me, p, h);
      add(p, way, Math.max(40, dist(p, way)), 60);
      if (L.care)
        for (const [f, k] of [
          [170, 0],
          [120, 45],
          [120, -45],
        ]) {
          const q = inside([h.x - h.way * f, h.y + k]);
          if (c.lawn.clear(s.spots, p, q, [me])) add(p, q, Math.max(40, dist(p, q)), 50);
        }
    }
  } else {
    const d = dist(p, c.stake);
    add(p, c.stake, d + 200, 200);
    add(p, c.stake, d + 600, 150);
  }

  s.spots.forEach((q, j) => {
    if (!q || j === me || s.used.includes(j)) return;
    const d = dist(p, q);
    if (d > L.far) return;
    if (c.lawn.cast(s.spots, me, q[0] - p[0], q[1] - p[1]).body !== j) return;
    const near = dist(q, goal);
    add(p, q, d + 200, 40 + 60 * L.chase * (1 - d / 700) + (near < 220 ? 30 : 0));
  });

  // Ways out when hemmed in.
  const base = out[0]?.dir ?? [1, 0];
  for (const k of [0.7, -0.7, 2, -2])
    out.push({ dir: [base[0] - base[1] * k, base[1] + base[0] * k], d: 180, guess: 5 });
  out.push({
    dir: [-base[0], -base[1] + 0.01],
    d: 150 + random.int(0, 100),
    guess: 1,
  });
  return out;
}

function worth(s: State, o: Outcome, L: Level) {
  const me = s.turn;
  const c = courseOf(s);
  const goal = goalOf(c);
  if (o.home >= 0) return o.home === me ? 5000 : -5000;
  let v = (o.scores[me] - s.scores[me]) * 160;
  const here = lie(c, o.spots, me, o.scores[me]);
  if (o.hit >= 0) {
    const q = o.spots[o.hit]!;
    const h = c.route[o.scores[me]];
    const reach = h ? dist(q, frontOf(h)) : dist(q, c.stake);
    v += 70 * L.chase + clampTo(90 - reach / 6, 20, 90);
  } else {
    v += here;
    if (o.left > 0) {
      v += 40 + here * 0.5;
      if (L.care) {
        let best = 0;
        o.spots.forEach((q, j) => {
          if (!q || j === me || o.used.includes(j)) return;
          best = Math.max(best, 50 - dist(q, o.spots[me]!) / 6);
        });
        v += best * L.care;
      }
    }
  }
  for (let j = 0; j < o.scores.length; j++) {
    if (j === me) continue;
    const gained = o.scores[j] - s.scores[j];
    v -= gained * 150;
    if (L.care) v -= lie(c, o.spots, j, o.scores[j]) * (0.2 + (0.6 * o.scores[j]) / goal) * L.care;
  }
  return v;
}

const strokeOf = (c: Course, plan: Plan): Stroke =>
  toShot(plan.dir[0], plan.dir[1], c.lawn.powerFor(Math.max(R, plan.d)) / 1000);

export function choose(s: State, strength: Strength, random: Random): Stroke {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const c = courseOf(s);
  const list = plans(s, L, random)
    .map((p) => ({ ...p, guess: p.guess + random.next() * L.loose }))
    .sort((a, b) => b.guess - a.guess);
  const work = budget(L.work);
  let best = list[0];
  let top = -Infinity;
  for (let i = 0; i < list.length && i < L.tries; i++) {
    if (work.done && i >= 3) break;
    const plan = list[i];
    const o = judge(s, ready(s, strokeOf(c, plan), plan.kind));
    work.spend(o.roll.cost + 200);
    const v = worth(s, o, L) + random.next() * L.loose;
    if (v > top) {
      top = v;
      best = plan;
    }
  }
  const out: Stroke = wobble(strokeOf(c, best), random, L.aim, L.power);
  if (s.beside >= 0) out.kind = best.kind ?? 'roll';
  return out;
}

/** The kind of stroke from beside a ball that suits the moment. */
export function likelyKind(s: State): Kind {
  const c = courseOf(s);
  if (s.beside < 0) return 'roll';
  const h = c.route[s.scores[s.turn]];
  const o = s.spots[s.beside]!;
  if (!h || chanceAt(c, s.spots, s.beside, o, h) > 0.3) return 'slip';
  return 'roll';
}

/** Where a player would look first. Judging the power is left to them. */
export function opening(s: State, kind: Kind = 'roll'): Point {
  const c = courseOf(s);
  const o = s.spots[s.beside >= 0 ? s.beside : s.turn]!;
  let to = targetOf(c, s.scores[s.turn]);
  if (s.beside >= 0 && kind === 'knock') {
    const theirs = targetOf(c, s.scores[s.beside]);
    to = [o[0] * 2 - theirs[0], o[1] * 2 - theirs[1] + 1];
  }
  return [to[0] - o[0], to[1] - o[1]];
}
