import { gapBetween as gap, type PlaySkill, type SportSide } from 'zolvery';
import {
  CLOSE,
  FAR,
  H,
  inBox,
  isShot,
  LINE,
  MID,
  odds,
  type State,
  sport,
  toGoal,
  way,
} from './pitch';

interface Skill extends PlaySkill {
  /** How good a chance must be to shoot. */
  want: number;
  /** How near the dribbler a set defender stands. */
  tight: number;
}

const { court } = sport;
const RATE = sport.rate;

/** How promising a shot by runner `i` looks. */
function chance(s: State, side: SportSide, i: number, bonus = 0) {
  const p = s.p[i];
  const far = toGoal(side, p);
  if (far > FAR + 60) return 0;
  const out = Math.max(60, court.depth(1 - side, p.x) - LINE);
  const steep = Math.max(0, Math.abs(p.y - MID) / out - 1) * 0.25;
  const shut = sport.lane(s, side, p, court.goal(side)) < 25 ? 0.12 : 0;
  return odds(far) + bonus - steep - shut - sport.pressure(s, i) * (far < CLOSE ? 0.35 : 0.25);
}

/** The steered runner of `side` who goes after the ball. */
function chaser(s: State, side: SportSide) {
  const home = court.home(side);
  const b = s.ball;
  let best = -1;
  let top = Infinity;
  for (const t of s.seats) {
    if (t.side !== side) continue;
    const p = s.p[t.on];
    const d = gap(p, b) + (gap(p, home) > gap(b, home) + 20 ? 60 : 0);
    if (d < top) {
      top = d;
      best = t.on;
    }
  }
  return best;
}

export const choose = sport.bot<Skill>({
  skill: {
    easy: {
      speed: 0.8,
      chase: 0.72,
      think: 0.75,
      check: 0.12,
      smart: 0.4,
      guard: 55,
      range: FAR,
      want: 0.25,
      tight: 64,
    },
    medium: {
      speed: 0.88,
      chase: 0.82,
      think: 0.5,
      check: 0.2,
      smart: 0.7,
      guard: 32,
      range: FAR,
      want: 0.38,
      tight: 52,
    },
    hard: {
      speed: 0.96,
      chase: 0.94,
      think: 0.37,
      check: 0.28,
      smart: 0.95,
      guard: 14,
      range: FAR,
      want: 0.4,
      tight: 40,
    },
  },
  follow(s, h) {
    const side = s.ball.side;
    const back = side === h.side ? 180 : 150;
    const off = ((s.seats[h.seat].on % 3) - 1) * 110 + s.luck[0] * 30;
    return [court.goal(side).x - way(side) * back, MID + off];
  },
  first(s, h) {
    const { seat, side, me: p, skill: k, smart } = h;
    const t = s.seats[seat];
    const b = s.ball;
    const [miss, , urge] = s.luck;
    const dir = way(side);
    const g = court.goal(side);
    const home = court.home(side);
    const act = (on: boolean) => (on ? 'main' : undefined);
    const meter = sport.meter!;
    const m = sport.meterOf(s, seat)!;

    if (b.has === t.on) {
      if (m.rise > 0) return h.time();
      const far = gap(p, g);
      const c = sport.pressure(s, t.on);
      const fresh = sport.quick(s);
      const now = chance(s, side, t.on, fresh ? 0.1 : 0);
      if (s.seats.length > 2 && b.age >= k.think / 2)
        for (const q of s.seats)
          if (q.ask && q.side === side && sport.lane(s, side, p, s.p[q.on]) > 25)
            return h.aim(s.p[q.on].x, s.p[q.on].y, 'alt');
      const left = s.kit.hold!.left;
      if ((left < 2.5 * RATE || (s.clock >= 0 && s.clock < 1.5 * RATE)) && b.age > 6)
        return h.time();
      if (far < CLOSE - 8 && b.age > 4 && (c < 0.7 || !smart || b.age > 50)) return h.time();
      const set = meter.steady(m);
      const shoot = () =>
        c < (set > 0 ? 0.35 : 0.2) && set < (smart ? k.plant : k.plant / 2) ? h.stay() : h.time();
      const used = s.kit.used;
      const planted = set > 0 && far <= FAR + 60 && far >= CLOSE;
      if (fresh && b.age >= k.think / 2 && urge < 0.7 && far >= CLOSE) {
        if ((planted && b.age > k.think / 2 + 1) || now > k.want + 0.05) return shoot();
      }
      if (planted && b.age > k.think) return shoot();
      const want = k.want - Math.max(0, b.age - 120) * 0.002 - Math.max(0, used - 400) * 0.0008;
      const ready = now > want && (urge > 0.3 || !smart || b.age > 120);

      if (b.age >= k.think && h.every(1 / 6)) {
        if (ready && far >= CLOSE) return shoot();
        let mate = -1;
        let top = 0;
        const room = Math.min(180, sport.space(s, side, p));
        for (const i of sport.members(side)) {
          if (i === t.on) continue;
          const q = s.p[i];
          const cross = inBox(side, q) && Math.abs(p.y - MID) > 130;
          if (cross ? sport.space(s, side, q) < 50 : sport.lane(s, side, p, q) < (smart ? 45 : 30))
            continue;
          const v =
            (chance(s, side, i, inBox(side, q) ? 0.22 : 0.15) - now) * 600 +
            (q.x - p.x) * dir * 0.4 +
            Math.min(180, sport.space(s, side, q)) -
            room;
          if (v > top) {
            top = v;
            mate = i;
          }
        }
        const need = c > 0.5 ? 40 : b.age > 100 ? 70 : 150;
        if (mate >= 0 && used < 14 * RATE && top > need)
          return h.aim(s.p[mate].x, s.p[mate].y, 'alt');
      }

      let x = g.x - dir * 90;
      let y = MID + miss * 60;
      if (urge < 0.3 && used < 300 && b.age < 150) {
        x = g.x - dir * 250;
        y = MID + miss * 180;
      }
      let near = 120;
      for (const i of sport.members(1 - side)) {
        const q = s.p[i];
        const d = gap(p, q);
        if (!q.stun && d < near && (q.x - p.x) * dir > -10) {
          near = d;
          const away = p.y < q.y ? -1 : 1;
          const turn = p.y < 100 ? 1 : p.y > H - 100 ? -1 : away;
          y = p.y + turn * 110;
          x = p.x + dir * 110;
        }
      }
      return h.go(x, y);
    }

    if (b.flight === 'pass' && b.recv === t.on)
      return h.go(p.x, p.y, 0, act(b.age === 3 && inBox(side, p) && urge < k.smart * 0.6));
    if (isShot(s)) return null;
    if (s.seats.length > 2 && sport.attacking(s, side)) return null;
    if (b.has < 0 && b.flight !== 'pass') {
      if (b.flight === 'rebound') return null;
      if (s.seats.length > 2 && chaser(s, side) !== t.on) return null;
      const to = sport.meetAt(p, b);
      return h.go(to.x, to.y);
    }
    if (s.seats.length > 2 && chaser(s, side) !== t.on) return null;

    if (b.flight === 'pass') {
      const q = s.p[b.recv];
      if (!q) return null;
      return h.go(q.x + (home.x - q.x) * 0.2, q.y + (home.y - q.y) * 0.2, k.chase);
    }
    const c = s.p[b.has];
    const d = gap(p, c);
    const e = gap(c, home) || 1;
    if (b.age < k.think / 3) return h.stay();
    let on = false;
    if (sport.action(s, seat) === 'block') {
      const rise = s.kit.meters![sport.seatOf(s, b.has)]?.rise ?? 0;
      if (d < 110 && urge < k.block)
        on = rise > 0 ? rise === Math.round(meter.peak - 10 + miss * 8) : d < 75 && e < CLOSE + 30;
    } else if (d < 75 && p.rest === 0 && b.safe === 0 && h.every(0.6)) {
      on = (urge + b.age / 97) % 1 < k.check || b.age > 300;
    }
    // Pick the dribbler up around halfway and hold ground in front of them.
    const set = d < 90 && gap(p, home) < e - 20;
    const back = b.age > 240 ? 30 : e > 520 ? e - 460 : Math.min(e * 0.8, set ? k.tight : 48);
    const lead = set ? 0 : 0.15;
    const x = c.x + c.vx * lead + ((home.x - c.x) / e) * back;
    const y = c.y + c.vy * 0.15 + ((home.y - c.y) / e) * back + miss * k.guard;
    const f = gap(p, { x, y }) < 30 ? 1.7 : 1;
    return h.go(p.x + (x - p.x) * f, p.y + (y - p.y) * f, k.chase, act(on));
  },
});
