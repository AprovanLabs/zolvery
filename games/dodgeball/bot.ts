import { type PadInput, type Seat, type SportSkill, toPad, yieldsSeat } from 'zolvery';
import { type Brain, frozen, held, nextFor, pull, type State, sport, think, threat } from './play';

type Skill = SportSkill & Brain;

/** The runner a computer seat would rather steer, or -1. */
function better(s: State, seat: Seat) {
  const t = s.seats[seat];
  const p = s.p[t.on];
  if (yieldsSeat(s, seat) || t.lock > 0 || p.dash > 0 || s.grab[t.on] > 0 || held(s, t.on))
    return -1;
  if (!frozen(s, t.on) && threat(s, t.on)) return -1;
  let best = -1;
  let top = pull(s, t.on) + 150;
  for (const i of sport.free(s, seat)) {
    const v = pull(s, i);
    if (v > top) {
      top = v;
      best = i;
    }
  }
  return best >= 0 && nextFor(s, seat) >= 0 ? best : -1;
}

export const choose = sport.bot<Skill>({
  skill: {
    easy: {
      speed: 0.78,
      think: 1.5,
      react: 18,
      catch: 0.08,
      dodge: 0.38,
      err: 0.36,
      smart: 0.3,
      push: 240,
    },
    medium: {
      speed: 0.88,
      think: 1.1,
      react: 14,
      catch: 0.18,
      dodge: 0.58,
      err: 0.24,
      smart: 0.65,
      push: 290,
    },
    hard: {
      speed: 0.97,
      think: 0.8,
      react: 11,
      catch: 0.28,
      dodge: 0.62,
      err: 0.16,
      smart: 0.9,
      push: 320,
    },
  },
  first(s, h): PadInput {
    const t = s.seats[h.seat];
    const swap = better(s, h.seat);
    if (swap >= 0)
      return toPad({ taps: t.taps, altTaps: t.alts, swapTaps: t.swaps + 1, pick: swap });
    const m = think(s, t.on, h.skill);
    const b = held(s, t.on);
    let { dx, dy } = m;
    let k = m.k;
    // Pushing toward a runner while winding up aims at them.
    if (b && (b.m.rise > 0 || m.main) && m.aim !== undefined && m.aim >= 0 && !m.alt) {
      const q = s.p[m.aim];
      const d = Math.sqrt((q.x - h.me.x) ** 2 + (q.y - h.me.y) ** 2) || 1;
      dx = (q.x - h.me.x) / d;
      dy = (q.y - h.me.y) / d;
      k = 1;
    }
    return toPad({
      x: dx * k,
      y: dy * k,
      held: !!m.down,
      taps: m.main ? t.taps + 1 : t.taps,
      altTaps: m.alt ? t.alts + 1 : t.alts,
    });
  },
});
