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
  H,
  LINES,
  lane,
  nextPuck,
  owner,
  R,
  type Slide,
  START,
  type State,
  TABLE,
  tally,
  W,
} from './table';

const LEVEL = {
  easy: { aim: 0.12, power: 0.16, lanes: 2, work: 30000, care: 0 },
  medium: { aim: 0.08, power: 0.11, lanes: 3, work: 80000, care: 1 },
  hard: { aim: 0.045, power: 0.07, lanes: 4, work: 160000, care: 2 },
};

const LANES = [0.5, 0.3, 0.7, 0.4, 0.6, 0.2, 0.8].map((k) => lane(H * k));

interface Plan {
  at: number;
  dx: number;
  dy: number;
  d: number;
}

function judge(spots: Spots, seat: number, last: boolean) {
  const t = tally(spots);
  let v = (t.seat === seat ? 1 : -1) * t.points * 10;
  if (last) return v;
  v *= 0.5;
  // Before the end, depth and numbers both count.
  for (let i = 0; i < spots.length; i++) {
    const p = spots[i];
    if (!p) continue;
    const k = owner(i) === seat ? 1 : -1;
    v += k * (5 + ((p[0] - LINES[0]) / (W - LINES[0])) * 6);
    // A puck in front shelters the one behind.
    for (let j = 0; j < spots.length; j++) {
      const q = spots[j];
      if (q && q[0] < p[0] - 3 * R && Math.abs(q[1] - p[1]) < R * 1.5) {
        v += k * 4;
        break;
      }
    }
  }
  return v;
}

export function choose(s: State, strength: Strength, random: Random): Slide {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const seat = s.turn;
  const body = nextPuck(s);
  const last = s.left[0] + s.left[1] === 1;
  const work = budget(L.work);
  const from = s.spots.slice();

  const trial = (p: Plan, k = 1, turn = 0) => {
    from[body] = [START, p.at];
    const shot = toShot(p.dx - p.dy * turn, p.dy + p.dx * turn, TABLE.powerFor(p.d * k) / 1000);
    const r = TABLE.roll(from, body, shot);
    work.spend(r.cost);
    return judge(
      r.spots.map((q) => (q && q[0] - R >= LINES[0] ? q : null)),
      seat,
      last,
    );
  };

  const plans: Plan[] = [];
  const draw = (at: number, x: number, y: number) => {
    const dx = x - START;
    const dy = y - at;
    plans.push({ at, dx, dy, d: Math.sqrt(dx * dx + dy * dy) });
  };
  const hit = (at: number, f: Point, off: number, d: number) =>
    plans.push({ at, dx: f[0] - START, dy: f[1] - at + off, d });

  const foes: Point[] = [];
  const friends: Point[] = [];
  s.spots.forEach((p, i) => {
    if (p) (owner(i) === seat ? friends : foes).push(p);
  });
  foes.sort((a, b) => b[0] - a[0]);
  friends.sort((a, b) => b[0] - a[0]);
  const lanes = random.shuffle(LANES).slice(0, L.lanes);
  const foe = foes[0];
  const lead = friends[0];

  // Knock the farthest opponents off.
  for (const f of foes.slice(0, L.care ? 2 : 1)) {
    hit(lane(f[1]), f, 0, 1400);
    hit(lanes[0], f, 0, 1400);
    if (L.care > 1) {
      hit(lanes[1], f, 0, 1400);
      hit(lane(f[1]), f, R * 0.8, 1300);
      hit(lane(f[1]), f, -R * 0.8, 1300);
    }
  }
  // Draw past everything.
  const deep = foe ? Math.min(W - 30, Math.max(LINES[2] + R + 30, foe[0] + 45)) : 900;
  for (const at of lanes) {
    draw(at, deep, at);
    if (!foe || foe[0] < 760) draw(at, 770, at);
    if (L.care) {
      draw(at, deep, lane(at < H / 2 ? at + 110 : at - 110));
      if (L.care > 1) draw(at, deep, lane(at < H / 2 ? at + 200 : at - 200));
    }
  }
  if (L.care && lead) {
    if (!last && (!foe || lead[0] > foe[0])) draw(lane(lead[1]), LINES[0] + R + 60, lead[1]);
    if (lead[0] < LINES[2] + R) draw(lane(lead[1]), lead[0] + 240, lead[1]);
  }

  const scored: { p: Plan; v: number }[] = [];
  for (const p of plans) {
    if (work.done && scored.length) break;
    scored.push({ p, v: trial(p) + random.next() * 2 });
  }
  scored.sort((a, b) => b.v - a.v);
  let best = scored[0].p;
  if (L.care) {
    // Prefer a plan that survives a shaky hand.
    let top = -Infinity;
    const k = L.power * 0.7;
    for (const c of scored.slice(0, 3 + L.care * 2)) {
      if (work.done && top > -Infinity) break;
      let v = c.v + trial(c.p, 1 + k) + trial(c.p, 1 - k);
      v += (trial(c.p, 1, L.aim * 0.5) + trial(c.p, 1, -L.aim * 0.5)) * 0.7;
      if (v > top) {
        top = v;
        best = c.p;
      }
    }
  }
  const shot = wobble(
    toShot(best.dx, best.dy, TABLE.powerFor(best.d) / 1000),
    random,
    L.aim,
    L.power,
  );
  return { ...shot, at: best.at };
}
