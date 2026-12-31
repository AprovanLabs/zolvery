import {
  budget,
  type Point,
  type Random,
  type Shot,
  type Spots,
  type Strength,
  toShot,
  wobble,
} from 'zolvery';
import {
  after,
  atNear,
  BOARD,
  C,
  dealt,
  dist,
  type Flick,
  foes,
  fromMid,
  fromQuarter,
  INTO,
  type Judged,
  judge,
  LINE,
  MID,
  nextDisc,
  POST,
  POSTS,
  paceOf,
  pullFor,
  R,
  SPAN,
  type State,
  sideAt,
  sideLeft,
  sideOf,
  spin,
  spotAt,
  worth,
} from './board';

interface Level {
  aim: number;
  /** How far the aim strays on an open board. */
  open: number;
  power: number;
  /** Most plans tried. */
  tries: number;
  /** Plans tried again with a shaky hand. */
  checks: number;
  work: number;
  /** Whether hiding from the reply counts. */
  hide: boolean;
}

const LEVEL: Record<Strength, Level> = {
  easy: { aim: 0.12, open: 0.22, power: 0.32, tries: 6, checks: 0, work: 12000, hide: false },
  medium: { aim: 0.085, open: 0.15, power: 0.25, tries: 14, checks: 3, work: 30000, hide: true },
  hard: { aim: 0.045, open: 0.11, power: 0.16, tries: 20, checks: 4, work: 40000, hide: true },
};

const STARTS = [-100, -85, -70, -55, -40, -25, -10, 5, 20, 35, 50, 65, 80, 95];
const WATCH = [-95, -48, 0, 48, 95];

interface Plan {
  at: number;
  dx: number;
  dy: number;
  d: number;
}

const shotOf = (p: Plan, k = 1, turn = 0, pace = 100): Shot =>
  toShot(p.dx - p.dy * turn, p.dy + p.dx * turn, pullFor(p.d * k, pace) / 1000);

/** How readily `quarter` can knock disc `i` away, from 0 to 1. */
function exposure(spots: Spots, i: number, quarter: number) {
  const p = spots[i]!;
  let n = 0;
  for (const at of WATCH) {
    const o = spotAt(quarter, at);
    const d = dist(o, p);
    const k = (d - 2 * R) / d;
    const end: Point = [o[0] + (p[0] - o[0]) * k, o[1] + (p[1] - o[1]) * k];
    // A near disc has farther to go before it leaves the board.
    if (BOARD.clear(spots, o, end, [i])) n += 0.55 + (0.45 * Math.min(d, 700)) / 700;
  }
  return Math.min(1, n / 2.5);
}

function value(j: Judged, side: number, replies: number, mine: number, watch: number[] | null) {
  let v = 0;
  for (const i of j.twenties) v += sideOf(i) === side ? 20 : -20;
  for (let i = 0; i < j.spots.length; i++) {
    const p = j.spots[i];
    if (!p) continue;
    const own = sideOf(i) === side;
    let w = worth(p);
    if (replies > 0) {
      w += 1 + (LINE - fromMid(p)) / 200;
      // Discs left on the board are worth less while they can still be hit.
      if (watch) {
        if (own || mine > 0) w *= 1 - 0.5 * exposure(j.spots, i, watch[own ? 1 : 0]);
      } else w *= 0.6;
    }
    v += own ? w : -w;
  }
  return v;
}

function toward(at: number, quarter: number, to: Point, more = 0): Plan {
  const o = spotAt(quarter, at);
  return { at, dx: to[0] - o[0], dy: to[1] - o[1], d: dist(o, to) + more };
}

const sees = (spots: Spots, o: Point, to: Point, i = -1) => {
  const d = dist(o, to);
  if (i < 0) return BOARD.clear(spots, o, to);
  const k = Math.max(0, d - 2 * R) / d;
  return BOARD.clear(spots, o, [o[0] + (to[0] - o[0]) * k, o[1] + (to[1] - o[1]) * k], [i]);
};

/** The start that lines up disc `p` with `to`, or null. */
function behind(quarter: number, p: Point, to: Point): number | null {
  const d = dist(p, to) || 1;
  const ux = (p[0] - to[0]) / d;
  const uy = (p[1] - to[1]) / d;
  // Walk back from p to the starting line.
  const ox = p[0] - C;
  const oy = p[1] - C;
  const b = ox * ux + oy * uy;
  const t = -b + Math.sqrt(Math.max(0, b * b - (ox * ox + oy * oy) + LINE * LINE));
  const q: Point = [p[0] + ux * t, p[1] + uy * t];
  const at = atNear(quarter, q);
  return dist(spotAt(quarter, at), q) < 12 ? at : null;
}

const clampAt = (at: number) => Math.max(-SPAN, Math.min(SPAN, Math.round(at)));

function openPlans(s: State, random: Random, friends: number[]): Plan[] {
  const quarter = s.quarter;
  const plans: Plan[] = [];
  const starts = random.shuffle([-80, -40, 0, 40, 80]);
  let sinks = 0;
  for (const at of starts) {
    if (sinks < 2 && sees(s.spots, spotAt(quarter, at), MID)) {
      plans.push(toward(at, quarter, MID, INTO));
      sinks++;
    }
  }
  // Shelter behind a post from whoever shoots next.
  const spotsIn: Point[] = [];
  const them = spotAt(after(s.seats, quarter), 0);
  for (const post of POSTS) {
    const d = dist(post, them);
    const ux = (post[0] - them[0]) / d;
    const uy = (post[1] - them[1]) / d;
    for (const k of [POST + R + 8, POST + R + 60])
      spotsIn.push([post[0] + ux * k, post[1] + uy * k]);
  }
  const inside: Point[] = [
    [70, -60],
    [-70, -60],
    [60, 90],
    [-60, 90],
  ];
  for (const q of inside) spotsIn.push(fromQuarter(quarter, q));
  for (const q of random.shuffle(spotsIn)) {
    if (plans.length > 12) break;
    if (!BOARD.free(s.spots, q)) continue;
    for (const at of random.shuffle([-95, -70, -45, -20, 0, 20, 45, 70, 95])) {
      if (sees(s.spots, spotAt(quarter, at), q)) {
        plans.push(toward(at, quarter, q));
        break;
      }
    }
  }
  // Push one of our own into the hole.
  for (const i of friends.slice(0, 2)) {
    const p = s.spots[i]!;
    const at = behind(quarter, p, MID);
    if (at !== null) plans.unshift(toward(at, quarter, p, fromMid(p) + INTO));
  }
  return plans;
}

function hitPlans(s: State, random: Random, enemies: number[], friends: number[]): Plan[] {
  const quarter = s.quarter;
  const plans: Plan[] = [];
  const targets = enemies.slice().sort((a, b) => fromMid(s.spots[a]!) - fromMid(s.spots[b]!));
  for (const i of targets.slice(0, 3)) {
    const p = s.spots[i]!;
    const straight = atNear(
      quarter,
      fromQuarter(quarter, [spin([p[0] - C, p[1] - C], -quarter)[0], 400]),
    );
    const starts = [straight, ...random.shuffle(STARTS)];
    let found = 0;
    let prev = 999;
    // Follow through into the hole.
    const line = behind(quarter, p, MID);
    if (line !== null && sees(s.spots, spotAt(quarter, line), p, i)) {
      plans.push(toward(line, quarter, p, 900));
      plans.push(toward(clampAt(line + 8), quarter, p, 700));
    }
    for (const at of starts) {
      if (found >= 3) break;
      if (Math.abs(at - prev) < 25) continue;
      const o = spotAt(quarter, at);
      if (!sees(s.spots, o, p, i)) continue;
      found++;
      prev = at;
      const d = dist(o, p);
      const ux = (p[0] - o[0]) / d;
      const uy = (p[1] - o[1]) / d;
      plans.push(toward(at, quarter, p, 1400));
      if (found === 1) plans.push(toward(at, quarter, p, 500));
      for (const off of found === 1 ? [1, -1] : [random.next() < 0.5 ? 1 : -1]) {
        const q: Point = [p[0] - uy * off * R * 0.9, p[1] + ux * off * R * 0.9];
        plans.push(toward(at, quarter, q, 1000));
      }
    }
    // Hidden behind a post: clip its edge.
    if (!found)
      for (const at of starts) {
        if (found >= 3) break;
        const o = spotAt(quarter, at);
        const d = dist(o, p);
        const ux = (p[0] - o[0]) / d;
        const uy = (p[1] - o[1]) / d;
        for (const off of [1.3, -1.3, 1.7, -1.7]) {
          const q: Point = [p[0] - uy * off * R, p[1] + ux * off * R];
          if (BOARD.cast(s.spots, -1, q[0] - o[0], q[1] - o[1], o).body !== i) continue;
          plans.push(toward(at, quarter, q, 1400));
          found++;
          break;
        }
      }
    // Send one of our own into it.
    for (const f of friends.slice(0, 2)) {
      const q = s.spots[f]!;
      const at = behind(quarter, q, p);
      if (at !== null && sees(s.spots, spotAt(quarter, at), q, f))
        plans.unshift(toward(at, quarter, q, dist(q, p) + 700));
    }
  }
  return plans;
}

/** Shots to fall back on when nothing has a clear way. */
function wildPlans(s: State, random: Random, enemies: number[]): Plan[] {
  const quarter = s.quarter;
  const plans: Plan[] = [];
  for (let k = 0; k < 10; k++) {
    const at = random.int(-SPAN, SPAN);
    const p = enemies.length ? s.spots[random.pick(enemies)]! : MID;
    const off = enemies.length ? 1.6 * R : 120;
    const q: Point = [p[0] + (random.next() * 2 - 1) * off, p[1] + (random.next() * 2 - 1) * off];
    plans.push(toward(at, quarter, q, enemies.length ? 1200 : 150));
  }
  return plans;
}

export function choose(s: State, strength: Strength, random: Random): Flick {
  return plan(s, LEVEL[strength] ?? LEVEL.medium, random);
}

function plan(s: State, L: Level, random: Random): Flick {
  const quarter = s.quarter;
  const body = nextDisc(s);
  const side = sideAt(s.seats, quarter);
  const replies = sideLeft(s, 1 - side);
  const mine = sideLeft(s, side) - 1;
  const reply = after(s.seats, quarter);
  const watch = L.hide ? [after(s.seats, reply), reply] : null;
  const work = budget(L.work);
  const from = s.spots.slice();
  const enemies = foes(s.spots, side);
  const friends: number[] = [];
  s.spots.forEach((p, i) => {
    if (p && sideOf(i) === side) friends.push(i);
  });

  const trial = (p: Plan, k = 1, turn = 0) => {
    from[body] = spotAt(quarter, p.at);
    const r = BOARD.roll(from, body, shotOf(p, k, turn));
    work.spend(r.cost);
    const j = judge(from, body, r);
    return value(j, side, replies, mine, watch) - (j.foul ? 3 : 0);
  };

  let plans = enemies.length
    ? hitPlans(s, random, enemies, friends)
    : openPlans(s, random, friends);
  if (plans.length < 4) plans = plans.concat(wildPlans(s, random, enemies));
  if (plans.length > L.tries) {
    const head = plans.slice(0, 2);
    plans = head.concat(random.shuffle(plans.slice(2)).slice(0, L.tries - 2));
  }

  const scored: { p: Plan; v: number }[] = [];
  for (const p of plans) {
    if (work.done && scored.length) break;
    scored.push({ p, v: trial(p) + random.next() });
  }
  scored.sort((a, b) => b.v - a.v);
  let best = scored[0].p;
  // Prefer a plan that survives a shaky hand.
  let top = -Infinity;
  const aim = enemies.length ? L.aim : L.open;
  const turn = aim * 0.4;
  const k = L.power * 0.4;
  for (const c of scored.slice(0, L.checks)) {
    if (work.spent > L.work * 1.6 && top > -Infinity) break;
    const v =
      c.v * 0.5 +
      trial(c.p, 1 + k * 0.5, turn) +
      trial(c.p, 1 - k * 0.5, -turn) +
      trial(c.p, 1 + k, -turn * 0.5) +
      trial(c.p, 1 - k, turn * 0.5);
    if (v > top) {
      top = v;
      best = c.p;
    }
  }
  return { ...wobble(shotOf(best, 1, 0, paceOf(s)), random, aim, L.power), at: best.at };
}

/**
 * Where a player would likely start and aim. On an open board the aim starts
 * beside the center and `d` is the pull's plain reach, whatever the pace.
 */
export function opening(s: State): { at: number; to: Point; d: number } {
  const quarter = s.quarter;
  const enemies = foes(s.spots, sideAt(s.seats, quarter));
  const starts = [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100];
  if (!enemies.length) {
    const d = LINE - 30;
    const deal = dealt(s);
    const beside = (at: number, off: number): Point => {
      const o = spotAt(quarter, at);
      const ux = (C - o[0]) / LINE;
      const uy = (C - o[1]) / LINE;
      return [C - uy * off, C + ux * off];
    };
    for (const at of [deal.at, 0, 95, -95, ...starts]) {
      const o = spotAt(quarter, at);
      if (!sees(s.spots, o, MID)) continue;
      for (const off of [deal.off, -deal.off, deal.off * 0.75, -deal.off * 0.75]) {
        const to = beside(at, off);
        if (sees(s.spots, o, to)) return { at, to, d };
      }
    }
    return { at: deal.at, to: beside(deal.at, deal.off), d };
  }
  const targets = enemies.slice().sort((a, b) => fromMid(s.spots[a]!) - fromMid(s.spots[b]!));
  for (const i of targets) {
    const p = s.spots[i]!;
    for (const at of starts) {
      const o = spotAt(quarter, at);
      if (sees(s.spots, o, p, i)) return { at, to: p, d: dist(o, p) + 900 };
    }
  }
  // Every target is hidden: clip an edge if one shows.
  for (const i of targets.slice(0, 2)) {
    const p = s.spots[i]!;
    for (const at of starts) {
      const o = spotAt(quarter, at);
      const d = dist(o, p);
      const ux = (p[0] - o[0]) / d;
      const uy = (p[1] - o[1]) / d;
      for (const off of [1.3, -1.3, 1.7, -1.7]) {
        const q: Point = [p[0] - uy * off * R, p[1] + ux * off * R];
        if (BOARD.cast(s.spots, -1, q[0] - o[0], q[1] - o[1], o).body === i)
          return { at, to: q, d: d + 900 };
      }
    }
  }
  const p = s.spots[targets[0]]!;
  return { at: 0, to: p, d: dist(spotAt(quarter, 0), p) + 900 };
}
