import { gapBetween as gap, type PlayHand, type PlaySkill, toPad, yieldsSeat } from 'zolvery';
import {
  action,
  airOf,
  anySpot,
  attacking,
  blockNow,
  FRONT,
  landOf,
  meter,
  off,
  openSpot,
  post,
  REACH,
  type State,
  serving,
  setting,
  sport,
  swinging,
} from './play';

interface Skill extends PlaySkill {
  /** Chance of a lob when a blocker waits. */
  lob: number;
  /** Seconds before reacting to an attack. */
  react: number;
}

type Hand = PlayHand<Skill>;

function swing(s: State, h: Hand) {
  return swinging(s) ? h.hold(meter.holds(s.swing, s.luck[0], h.skill.err)) : h.hold(true, true);
}

/** Points at a spot to aim there. */
const pointAt = (s: State, h: Hand, at: { x: number; y: number }, alt = false) => {
  const t = s.seats[h.seat];
  return toPad({
    x: at.x,
    y: at.y,
    pointing: true,
    taps: t.taps,
    altTaps: alt ? t.alts + 1 : t.alts,
  });
};

const swapTo = (s: State, h: Hand, i: number) => {
  const t = s.seats[h.seat];
  return toPad({ taps: t.taps, altTaps: t.alts, swapTaps: t.swaps + 1, pick: i });
};

function target(s: State, h: Hand, kind: 'spike' | 'lob' | 'serve') {
  const [miss, , urge] = s.luck;
  if (!h.smart) return anySpot(h.side, urge, miss);
  return openSpot(s, h.side, kind === 'serve' ? s.ball : landOf(s), kind, miss * 10);
}

export const choose = sport.bot<Skill>({
  skill: {
    easy: { speed: 0.8, chase: 0.7, smart: 0.25, err: 0.33, block: 0.2, lob: 0.2, react: 0.32 },
    medium: { speed: 0.9, chase: 0.85, smart: 0.6, err: 0.22, block: 0.5, lob: 0.5, react: 0.24 },
    hard: { speed: 1, chase: 1, smart: 0.9, err: 0.13, block: 0.75, lob: 0.8, react: 0.16 },
  },
  first(s, h) {
    const { seat, side, me: p, skill: k, smart } = h;
    const t = s.seats[seat];
    const i = t.on;
    const b = s.ball;
    const [miss, choice, urge] = s.luck;
    const free = yieldsSeat(s, seat) ? [] : sport.free(s, seat);

    if (b.has === i) {
      if (swinging(s)) return swing(s, h);
      if (b.age < 30) return h.stay();
      if (!s.aimed) return pointAt(s, h, target(s, h, 'serve'));
      return swing(s, h);
    }
    if (serving(s)) return h.stay();

    if (attacking(s, side)) {
      if (b.recv !== i) {
        const at = post(s, i);
        return h.go(at.x, at.y, 0.8);
      }
      if (!setting(s)) {
        // Answer a friend who calls for the ball.
        for (const q of s.seats)
          if (q.ask && q.side === side && q.on !== i && s.mate !== q.on && !s.chosen)
            return swapTo(s, h, q.on);
        return h.go(
          p.x,
          p.y,
          0,
          !s.want[seat] && s.ball.due <= (smart ? 15 : 45) ? 'main' : undefined,
        );
      }
      if (swinging(s)) return swing(s, h);
      if (s.want[seat]) return h.stay();
      if (!s.aimed) {
        const walled = sport
          .members(1 - side)
          .some((j) => off(1 - side, s.p[j].x) < FRONT && Math.abs(s.p[j].y - landOf(s).y) < 80);
        const lobs = urge < (walled ? k.lob * 0.5 : 0.06);
        if (lobs && b.age > 20) return pointAt(s, h, target(s, h, 'lob'), true);
        if (lobs) return h.stay();
        return pointAt(s, h, target(s, h, 'spike'));
      }
      return s.ball.due <= 24 ? swing(s, h) : h.stay();
    }

    // Defense.
    if (attacking(s, 1 - side)) {
      const guard = s.wall[side];
      const wants = choice < k.block;
      if (setting(s) && wants && guard !== i && free.includes(guard) && b.age === 6)
        return swapTo(s, h, guard);
      const at = post(s, i);
      const up = (wants || !smart) && urge < k.block + 0.2 && blockNow(s, i);
      return h.go(at.x, at.y + miss * k.guard * 0.4, k.speed, up ? 'main' : undefined);
    }

    if (s.to === side && b.recv >= 0) {
      const late = b.age < (k.react + (b.flight === 'lob' ? 0.22 : 0)) * sport.rate;
      if (b.recv !== i && free.includes(b.recv) && !late && s.down[i] === 0 && airOf(s)[i] === 0) {
        // Only the nearest seat on a shared side takes over.
        const mine = gap(p, landOf(s));
        const nearer = s.seats.some(
          (q, n) => n !== seat && q.side === side && gap(s.p[q.on], landOf(s)) < mine,
        );
        if (!nearer) return swapTo(s, h, b.recv);
      }
      if (b.recv === i) {
        if (late) return h.stay();
        const d = gap(p, landOf(s));
        const press =
          !s.want[seat] &&
          action(s, seat) !== 'Block' &&
          (s.ball.due <= (smart ? 16 : 60) || (smart && d > REACH && s.ball.due <= 14));
        const x = landOf(s).x;
        const y = landOf(s).y + (smart ? 0 : miss * k.guard * 0.6);
        return h.go(x, y, k.chase, press ? 'main' : undefined);
      }
    }
    const at = post(s, i);
    return h.go(at.x, at.y, 0.8);
  },
});
