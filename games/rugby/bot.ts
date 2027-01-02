import { gapBetween as gap, type SportSkill, toPad } from 'zolvery';
import { closer, guard, leader, plan, reading, sport, support, way } from './pitch';

interface Skill extends SportSkill {
  /** How readily it sidesteps. */
  dodge: number;
  /** How readily it passes under pressure. */
  share: number;
}

export const choose = sport.bot<Skill>({
  skill: {
    easy: {
      speed: 0.92,
      chase: 0.84,
      think: 0.6,
      check: 0.15,
      smart: 0.35,
      guard: 45,
      dodge: 0.2,
      share: 0.6,
    },
    medium: {
      speed: 0.97,
      chase: 0.88,
      think: 0.42,
      check: 0.3,
      smart: 0.65,
      guard: 26,
      dodge: 0.35,
      share: 0.7,
    },
    hard: {
      speed: 1,
      chase: 0.96,
      think: 0.3,
      check: 0.5,
      smart: 0.95,
      guard: 14,
      dodge: 0.5,
      share: 0.82,
    },
  },
  first(s, h) {
    const { seat, side, me: p, skill: k, smart } = h;
    const t = s.seats[seat];
    const b = s.ball;
    const [miss, , urge] = s.luck;
    const pick = (i: number) =>
      toPad({ taps: t.taps, altTaps: t.alts, swapTaps: t.swaps + 1, pick: i });

    if (b.has === t.on) {
      const m = plan(s, k.think, smart, k.dodge, k.share);
      if (m.to >= 0) return pick(m.to);
      return h.go(m.x, m.y, k.speed, m.burst ? 'main' : undefined);
    }
    if (b.side === side) {
      if (b.recv === t.on) return h.go(p.x + way(side) * 100, p.y);
      const [x, y] = support(s, t.on);
      return h.go(x, y, k.speed);
    }

    const c = s.p[leader(s)];
    const d = gap(p, c);
    const [x, y] = guard(s, t.on);
    if (s.set > 0) return h.go(x, y, k.chase);
    const on = closer(s);
    if (
      on !== t.on &&
      t.lock === 0 &&
      !p.dash &&
      gap(s.p[on], c) + 60 < d &&
      sport.free(s, seat).includes(on)
    )
      return pick(on);
    if (b.has < 0) return h.go(x, y + miss * k.guard, k.chase * 0.7);
    const lunge =
      d < 115 &&
      d > 60 &&
      p.rest === 0 &&
      b.safe === 0 &&
      h.every(0.25) &&
      (urge + b.age / 89) % 1 < k.check;
    const act = lunge ? 'main' : undefined;
    const solo =
      !sport.crowded(s, side) && sport.nearest(s, side, c, (i) => sport.seatOf(s, i) >= 0) === t.on;
    if (on !== t.on && !solo) return h.go(x, y + miss * k.guard, k.chase, act);
    // Close the carrier down at full pace.
    const lead = Math.min(0.35, d / 600);
    const tx = c.x + c.vx * lead - p.x;
    const ty = c.y + c.vy * lead + miss * k.guard * 0.6 - p.y;
    const e = Math.sqrt(tx * tx + ty * ty) || 1;
    const pace = k.chase * (reading(s) ? 0.55 : 1);
    return h.go(p.x + (tx / e) * 100, p.y + (ty / e) * 100, pace, act);
  },
});
