import {
  budget,
  clampTo,
  type Point,
  type Random,
  type Spots,
  type Strength,
  sway,
  teamOf,
  toShot,
} from 'zolvery';
import { carryOf, GROUND, gap, H, JACK, len, play, powerOf, R, START, TOUCH, W } from './ground';
import { EACH, lane, nextBody, type State, sideLeft, sideOf, type Throw, tally } from './rules';

interface Level {
  /** Sideways error at the target, in court units. */
  aim: number;
  /** Error in distance, as a share of it. */
  power: number;
  tries: number;
  checks: number;
  work: number;
  care: number;
  /** Reluctance to throw hard. */
  calm: number;
}

const LEVEL: Record<Strength, Level> = {
  easy: { aim: 110, power: 0.45, tries: 4, checks: 0, work: 8000, care: 0, calm: 6 },
  medium: { aim: 90, power: 0.38, tries: 10, checks: 0, work: 20000, care: 1, calm: 7 },
  hard: { aim: 64, power: 0.27, tries: 18, checks: 4, work: 36000, care: 2, calm: 4.5 },
};

interface Plan {
  at: number;
  dx: number;
  dy: number;
  d: number;
  lob: boolean;
  /** A hard throw meant to knock something away. */
  hard?: boolean;
}

const throwOf = (p: Plan, turn = 0, k = 1): Throw => {
  const x = Math.max(50, p.dx - p.dy * turn);
  const y = clampTo(p.dy + p.dx * turn, -x * 1.4, x * 1.4);
  const s: Throw = { ...toShot(x, y, powerOf(p.d * k)), at: p.at };
  if (p.lob) s.lob = true;
  return s;
};

const inside = (x: number, y: number): Point => [
  clampTo(x, START + 150, W - R - 2),
  clampTo(y, R + 2, H - R - 2),
];

/** How good the court looks for `side`. */
function judge(spots: Spots, side: number, mine: number, theirs: number, care: number) {
  const t = tally(spots);
  const sign = t.side === side ? 1 : -1;
  if (!mine && !theirs) return sign * t.points * 10;
  const jack = spots[JACK]!;
  let v = sign * t.points * (theirs ? 6 : 10);
  // Holding the point with balls in hand is worth more.
  if (t.side === side && !theirs) v += 4;
  for (let i = 1; i < spots.length; i++) {
    const p = spots[i];
    if (!p) continue;
    const k = sideOf(i) === side ? 1 : -1;
    const d = gap(p, jack) - TOUCH;
    v += (k * 5) / (1 + d / 70);
    if (care > 1 && theirs && t.balls[0] === i && k > 0) {
      // A leading ball with cover in front is harder to knock away.
      for (let o = 1; o < spots.length; o++) {
        const q = spots[o];
        if (q && q[0] < p[0] - R * 2 && q[0] > p[0] - 260 && Math.abs(q[1] - p[1]) < R * 1.4) {
          v += 2;
          break;
        }
      }
    }
  }
  return v;
}

export function choose(s: State, strength: Strength, random: Random): Throw {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const body = nextBody(s);
  const side = teamOf(s.turn);
  const mine = sideLeft(s.left, side) - 1;
  const theirs = sideLeft(s.left, 1 - side);
  const jack = s.spots[JACK]!;
  const now = tally(s.spots);
  const work = budget(L.work);
  const from = s.spots.slice();
  const balls = s.spots.map((p, i) => (i === JACK ? null : p));

  const plans: Plan[] = [];
  const add = (at: number, to: Point, extra = 0, lob = false) => {
    const a = lane(at);
    const dx = to[0] - START;
    const dy = to[1] - a;
    plans.push({ at: a, dx, dy, d: len(dx, dy) + extra, lob, hard: extra > 200 });
  };
  const open = (at: number, to: Point) => GROUND.clear(balls, [START, lane(at)], to);
  const lanes = [lane(jack[1]), lane(H / 2), lane(H * 0.2), lane(H * 0.8)];
  const laneTo = (to: Point) => lanes.find((a) => open(a, to));
  const draw = (to: Point) => {
    const a = laneTo(to);
    if (a !== undefined) add(a, to);
    else if (L.care && plans.filter((p) => p.lob).length < 2) add(lanes[0], to, 0, true);
    else add(lanes[1], to);
  };

  // Settle beside the pallino.
  const g = TOUCH + 6;
  draw(inside(jack[0] - g, jack[1]));
  draw(inside(jack[0] - 8, jack[1] - g));
  draw(inside(jack[0] - 8, jack[1] + g));
  if (L.care) {
    draw(inside(jack[0] + g * 0.8, jack[1] - g * 0.8));
    draw(inside(jack[0] + g * 0.8, jack[1] + g * 0.8));
    // Nudge the pallino along.
    add(lanes[0], jack, 90);
  } else add(lanes[1], inside(jack[0] - 20, jack[1] + sway(random) * 60));

  const foes: number[] = [];
  const friends: number[] = [];
  for (let i = 1; i <= EACH * 2; i++) if (s.spots[i]) (sideOf(i) === side ? friends : foes).push(i);
  const order = (a: number, b: number) => gap(s.spots[a]!, jack) - gap(s.spots[b]!, jack);
  foes.sort(order);
  friends.sort(order);

  if (now.points && now.side !== side) {
    const f = s.spots[foes[0]]!;
    // Knock the leader away.
    add(f[1], f, 450);
    add(f[1] < H / 2 ? H * 0.8 : H * 0.2, f, 420);
    if (L.care) {
      add(f[1], f, 260);
      add(f[1], [f[0], f[1] + (f[1] < jack[1] ? 14 : -14)], 380);
      if (!open(f[1], [f[0] - 2 * R - 2, f[1]])) add(f[1], f, 60, true);
      // Bank off a side board.
      const wall = f[1] < H / 2 ? H - R : R;
      const a = lane(f[1]);
      const my = 2 * wall - f[1];
      add(a, [f[0], my], 500);
      // Move the pallino toward a friend.
      const pal = friends[0] !== undefined ? s.spots[friends[0]]! : null;
      if (pal && pal[0] > jack[0] + 30)
        add(jack[1] - (pal[1] - jack[1]) * 3, jack, 120 + (pal[0] - jack[0]) * 1.5);
      if (L.care > 1 && foes[1] !== undefined && now.points > 1) {
        const f2 = s.spots[foes[1]]!;
        add(f2[1], f2, 420);
        add(jack[1], jack, 380);
      }
    }
  } else if (now.points && L.care && theirs) {
    // Guard the leader.
    const lead = s.spots[friends[0]]!;
    if (lead[0] > 420) draw(inside(lead[0] - 150, lead[1]));
    if (foes[0] !== undefined) add(s.spots[foes[0]]![1], s.spots[foes[0]]!, 420);
  }

  const trial = (p: Plan, turn = 0, k = 1) => {
    from[body] = [START, p.at];
    const r = play(from, body, throwOf(p, turn, k));
    work.spend(r.cost);
    const v = judge(r.spots, side, mine, theirs, L.care);
    // Hard throws are risky, more so early in a round.
    if (p.lob) return v - 2;
    if (!p.hard) return v;
    return v - L.calm * (0.5 + mine / EACH) + (now.points > 1 ? 2 : 0);
  };

  const list = plans.slice(0, Math.max(L.tries, 1));
  // Keep a knock in the short list of a weak player.
  if (!L.care && now.points && now.side !== side && random.next() < 0.5)
    list[list.length - 1] = plans[4];
  const scored: { p: Plan; v: number }[] = [];
  for (const p of list) {
    if (work.done && scored.length >= 3) break;
    scored.push({ p, v: trial(p) + random.next() });
  }
  scored.sort((a, b) => b.v - a.v);
  let best = scored[0].p;
  if (L.checks) {
    let top = -Infinity;
    for (const c of scored.slice(0, L.checks)) {
      if (work.done && top > -Infinity) break;
      const k = L.power * (c.p.lob ? 0.7 : 0.45);
      const turn = (L.aim * (c.p.hard || c.p.lob ? 0.8 : 0.5)) / Math.min(c.p.d, 800);
      const v =
        c.v * 1.5 +
        trial(c.p, 0, 1 + k) +
        trial(c.p, 0, 1 - k) +
        trial(c.p, turn) +
        trial(c.p, -turn);
      if (v > top) {
        top = v;
        best = c.p;
      }
    }
  }
  const reach = Math.max(300, carryOf(powerOf(best.d) * 1000));
  const wild = best.lob ? 1.5 : best.hard ? 1.5 : 1;
  return throwOf(
    best,
    (sway(random) * L.aim * wild) / Math.min(reach, 800),
    1 + sway(random) * L.power * wild,
  );
}
