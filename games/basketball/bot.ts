import { gapBetween as gap, type SportSide, type SportSkill, toPad } from 'zolvery';
import {
  ARC,
  action,
  CLOSE,
  chaser,
  contest,
  cover,
  crash,
  H,
  inAir,
  isFresh,
  MID,
  meet,
  odds,
  PEAK,
  type State,
  sport,
  spread,
  steadiness,
  toHoop,
} from './play';

interface Skill extends SportSkill {
  /** Most steps a release strays from the peak. */
  err: number;
  /** Points a shot must be worth to take it. */
  want: number;
  /** Chance of jumping to block. */
  block: number;
  /** How near the dribbler a set defender stands. */
  tight: number;
  /** How steady, from 0 to 1, to get before a shot with room. */
  plant: number;
}

const RATE = sport.rate;

/** Points a shot by runner `i` is worth on average. */
function worth(s: State, side: SportSide, i: number, bonus: number) {
  const d = toHoop(side, s.p[i]);
  if (d > ARC + 50) return 0;
  const c = contest(s, i) * (d < CLOSE ? 0.5 : 0.28);
  return (odds(d) + bonus - c) * (d > ARC ? 3 : 2);
}

/** What a computer does off the ball when seats share a side, unless it goes after the ball. */
function offBall(s: State, i: number): [number, number, number, boolean] | null {
  const b = s.ball;
  const p = s.p[i];
  const side = sport.sideOf(i);
  if (inAir(s) || (b.flight === 'pass' && b.recv === i)) return null;
  if (sport.attacking(s, side)) return [...spread(s, i), 0.85, false];
  if (b.has < 0 && b.flight !== 'pass') {
    const m = meet(s, p);
    if (chaser(s, side, m) === i || gap(p, m) < 160) return null;
    return [sport.court.home(side).x + sport.court.way(side) * 300, MID, 0.7, false];
  }
  const on = chaser(s, side);
  if (on === i) return null;
  const jump =
    b.has >= 0 &&
    s.rise === PEAK - 12 &&
    gap(p, s.p[b.has]) < 80 &&
    action(s, sport.seatOf(s, i)) === 'Block';
  return [...cover(s, i, on), 0.85, jump];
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
      err: 22,
      want: 0.85,
      block: 0.15,
      tight: 62,
      plant: 0.4,
    },
    medium: {
      speed: 0.88,
      chase: 0.82,
      think: 0.5,
      check: 0.2,
      smart: 0.7,
      guard: 32,
      err: 14,
      want: 1.15,
      block: 0.35,
      tight: 50,
      plant: 0.6,
    },
    hard: {
      speed: 0.96,
      chase: 0.94,
      think: 0.37,
      check: 0.25,
      smart: 0.95,
      guard: 14,
      err: 9,
      want: 1.15,
      block: 0.5,
      tight: 36,
      plant: 0.75,
    },
  },
  follow(s, h) {
    if (s.seats.length > 2 && s.seats[h.seat].on !== s.ball.by) return crash(s, s.seats[h.seat].on);
    const side = s.ball.side;
    const back = side === h.side ? 110 : 95;
    return [sport.court.goal(side).x - sport.court.way(side) * back, MID + s.luck[0] * 60];
  },
  first(s, h) {
    const { seat, side, me: p, skill: k, smart } = h;
    const t = s.seats[seat];
    const b = s.ball;
    const [miss, , urge] = s.luck;
    const way = sport.court.way(side);
    const g = sport.court.goal(side);
    const home = sport.court.home(side);
    const hold = (held: boolean, press = false) =>
      toPad({ held, taps: press ? t.taps + 1 : t.taps, altTaps: t.alts });
    const fire = () => hold(true, true);
    const act = (on: boolean) => (on ? 'main' : undefined);

    if (b.has === t.on) {
      if (s.rise > 0) return hold(s.rise + 1 < Math.max(13, PEAK + Math.round(miss * k.err)));
      const far = gap(p, g);
      const c = contest(s, t.on);
      const now = worth(s, side, t.on, isFresh(s) ? 0.12 : 0);
      // Answer a teammate who calls for the ball.
      if (s.seats.length > 2 && b.age >= k.think / 2)
        for (const q of s.seats)
          if (q.ask && q.side === side && sport.lane(s, side, p, s.p[q.on]) > 25)
            return h.aim(s.p[q.on].x, s.p[q.on].y, 'alt');
      const late = s.shot < 2.5 * RATE || s.clock < 1.5 * RATE;
      if (late && b.age > 6) return fire();
      if (far < CLOSE - 15 && b.age > 4 && (c < 0.6 || !smart || b.age > 60)) return fire();
      // With room, plant the feet for a moment before shooting.
      const set = steadiness(s);
      const shoot = () =>
        far >= CLOSE && c < (set > 0 ? 0.35 : 0.2) && set < (smart ? k.plant : k.plant / 2)
          ? h.stay()
          : fire();
      if (isFresh(s) && b.age >= k.think / 2 && urge < 0.7) {
        // Having planted, follow through even as a defender closes in.
        const planted = far >= CLOSE && set > 0 && b.age > k.think / 2 + 1;
        if (planted || now > k.want + 0.1) return shoot();
      }
      const want = k.want - Math.max(0, b.age - 120) * 0.004 - Math.max(0, s.poss - 300) * 0.0015;
      const ready = now > want && (urge > 0.3 || !smart || b.age > 120);
      if (far >= CLOSE && far <= ARC + 50 && b.age > k.think && set > 0) return shoot();

      if (b.age >= k.think && h.every(1 / 6)) {
        let mate = -1;
        let top = now;
        for (const i of sport.members(side)) {
          if (i === t.on) continue;
          const q = s.p[i];
          if (sport.lane(s, side, p, q) < (smart ? 45 : 30)) continue;
          const v = worth(s, side, i, 0.12) + Math.min(150, sport.space(s, side, q)) * 0.002;
          if (v > top) {
            top = v;
            mate = i;
          }
        }
        if (ready) return shoot();
        if (mate >= 0 && s.poss < 600 && top > now + (c > 0.5 ? 0.2 : 0.4))
          return h.aim(s.p[mate].x, s.p[mate].y, 'alt');
      }

      // Drive at the rim, or pull up outside the arc, bending around defenders.
      let x = g.x - way * 40;
      let y = MID + miss * 30;
      if (urge < 0.3 && s.poss < 240 && b.age < 150) {
        x = g.x - way * (ARC + 15) * 0.85;
        y = MID + miss * 200;
      }
      let near = 110;
      for (const i of sport.members(1 - side)) {
        const q = s.p[i];
        const d = gap(p, q);
        if (!q.stun && d < near && (q.x - p.x) * way > -10) {
          near = d;
          const away = p.y < q.y ? -1 : 1;
          const turn = p.y < 90 ? 1 : p.y > H - 90 ? -1 : away;
          y = p.y + turn * 100;
          x = p.x + way * 110;
        }
      }
      return h.go(x, y);
    }

    if (s.seats.length > 2) {
      const shared = offBall(s, t.on);
      if (shared) return h.go(shared[0], shared[1], shared[2], act(shared[3]));
    }

    if (b.has >= 0) {
      const c = s.p[b.has];
      const d = gap(p, c);
      const e = gap(c, home) || 1;
      if (b.age < k.think / 3) return h.stay();
      let on = false;
      if (action(s, seat) === 'Block') {
        if (d < 100 && urge < k.block)
          on = s.rise > 0 ? s.rise === Math.round(PEAK - 12 + miss * 8) : d < 75 && e < CLOSE + 30;
      } else if (d < 75 && p.rest === 0 && b.safe === 0 && h.every(2 / 3)) {
        on = (urge + b.age / 97) % 1 < k.check || b.age > 300;
      }
      // Pick the dribbler up near the arc and hold ground in front of them.
      const mine = gap(p, home);
      const set = d < 90 && mine < e - 20;
      const back = b.age > 240 ? 30 : e > 330 ? e - 280 : Math.min(e * 0.8, set ? k.tight : 48);
      const lead = set ? 0 : 0.15;
      const x = c.x + c.vx * lead + ((home.x - c.x) / e) * back;
      const y = c.y + c.vy * 0.15 + ((home.y - c.y) / e) * back + miss * k.guard;
      // Reach a little past a nearby spot to keep pace.
      const f = gap(p, { x, y }) < 30 ? 1.7 : 1;
      return h.go(p.x + (x - p.x) * f, p.y + (y - p.y) * f, k.chase, act(on));
    }
    if (b.flight === 'pass') {
      if (b.side === side)
        return h.go(
          p.x,
          p.y,
          0,
          act(b.age === 3 && gap(p, g) < CLOSE + 30 && urge < k.smart * 0.6),
        );
      const q = s.p[b.recv];
      return h.go(q.x + (home.x - q.x) * 0.25, q.y + (home.y - q.y) * 0.25, k.chase);
    }
    if (inAir(s)) return null;
    const m = meet(s, p);
    return h.go(
      m.x,
      m.y,
      k.speed,
      act(b.flight === 'board' && b.age === 28 && gap(p, m) < 80 && urge < k.smart),
    );
  },
});
