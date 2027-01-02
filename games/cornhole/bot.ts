import { budget, type Point, type Random, type Spots, type Strength, sway, toShot } from 'zolvery';
import {
  aimAt,
  fly,
  HAND,
  HOLE,
  L,
  lobAt,
  nextBag,
  owner,
  R,
  type State,
  type Throw,
  tally,
  throwTo,
  W,
} from './board';

/** `aim` turns a throw and `power` shifts it along the power scale, both at most. */
const LEVEL = {
  easy: { aim: 0.1, power: 0.34, plans: 4, work: 12000, care: 0 },
  medium: { aim: 0.075, power: 0.24, plans: 8, work: 30000, care: 1 },
  hard: { aim: 0.058, power: 0.185, plans: 12, work: 50000, care: 2 },
};

function shift(t: Throw, turn: number, more: number): Throw {
  const out: Throw = toShot(t.x - t.y * turn, t.y + t.x * turn, t.power / 1000 + more);
  if (t.lob) out.lob = true;
  return out;
}

/** A point `d` beyond `p`, away from the hand. */
function beyond(p: Point, d: number): Point {
  const dx = p[0] - HAND[0];
  const dy = p[1] - HAND[1];
  const k = 1 + d / Math.sqrt(dx * dx + dy * dy);
  return [HAND[0] + dx * k, HAND[1] + dy * k];
}

function judge(spots: Spots, sunk: number[], seat: number, last: boolean) {
  const t = tally(spots, sunk);
  let v = t.totals[seat] - t.totals[1 - seat];
  if (last) return v;
  // Points in the hole are safe, and more fun to go for.
  v += sunk[seat] * 0.6;
  spots.forEach((p, i) => {
    if (!p) return;
    const k = owner(i) === seat ? 1 : -1;
    const dx = Math.abs(p[0] - HOLE[0]);
    const dy = p[1] - HOLE[1];
    // A bag waiting in front of the hole is easy to push in.
    if (dx < R * 1.5 && dy > 0 && dy < 200) v += k * 0.5;
    // Bags near an edge are easy to lose.
    if (p[1] < R * 1.5 || p[0] < R || p[0] > W - R) v -= k * 0.25;
  });
  return v;
}

export function choose(s: State, strength: Strength, random: Random): Throw {
  const L0 = LEVEL[strength] ?? LEVEL.medium;
  const seat = s.turn;
  const body = nextBag(s);
  const last = s.left[0] + s.left[1] === 1;
  const work = budget(L0.work);

  const trial = (t: Throw) => {
    const r = fly(s.spots, body, t);
    work.spend(r.cost);
    const sunk = s.sunk.slice();
    for (const d of r.drops) if (d.hole >= 0) sunk[owner(d.body)]++;
    return judge(r.spots, sunk, seat, last);
  };

  const plans: Throw[] = [aimAt(HOLE, 'slide'), aimAt(HOLE, 'lob')];
  const knocks = new Set<Throw>();
  const foes: Point[] = [];
  const friends: Point[] = [];
  s.spots.forEach((p, i) => {
    if (p) (owner(i) === seat ? friends : foes).push(p);
  });
  const gap = (p: Point) => Math.abs(p[0] - HOLE[0]) + Math.abs(p[1] - HOLE[1]);
  foes.sort((a, b) => gap(a) - gap(b));
  friends.sort((a, b) => gap(a) - gap(b));

  if (L0.care) {
    for (const p of friends.slice(0, L0.care))
      if (p[1] > HOLE[1]) plans.push(throwTo(beyond(p, 150), 'slide'));
    for (const p of foes.slice(0, L0.care)) {
      const t = throwTo(beyond(p, 260), 'slide');
      knocks.add(t);
      plans.push(t);
    }
  }
  plans.push(throwTo([W / 2, 210], 'slide'));
  plans.push(throwTo([W / 2 - 60, 170], 'slide'), throwTo([W / 2 + 60, 170], 'slide'));
  if (L0.care) {
    plans.push(lobAt([W / 2 - 70, 200]), lobAt([W / 2 + 70, 200]), lobAt([W / 2, L - 150]));
    if (L0.care > 1) {
      plans.push(throwTo([W / 2, 260], 'slide'));
      plans.push(lobAt([W / 2 - 60, 300]), lobAt([W / 2 + 60, 300]));
    }
  }

  const scored: { t: Throw; v: number }[] = [];
  for (const t of plans.slice(0, L0.plans)) {
    if (work.done && scored.length) break;
    scored.push({ t, v: trial(t) + random.next() * 0.4 - (knocks.has(t) ? 0.8 : 0) });
  }
  scored.sort((a, b) => b.v - a.v);
  let best = scored[0].t;
  if (L0.care) {
    // Prefer a throw that still pays when the hand slips.
    let top = -Infinity;
    const a = L0.aim * 0.45;
    const k = L0.power * 0.45;
    for (const c of scored.slice(0, 2 + L0.care)) {
      if (work.done && top > -Infinity) break;
      const v =
        c.v +
        trial(shift(c.t, 0, k)) +
        trial(shift(c.t, 0, -k)) +
        trial(shift(c.t, a, 0)) +
        trial(shift(c.t, -a, 0));
      if (v > top) {
        top = v;
        best = c.t;
      }
    }
  }
  return shift(best, sway(random) * L0.aim, sway(random) * L0.power);
}
