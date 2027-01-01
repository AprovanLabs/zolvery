import { gapBetween as gap, type SportSkill, toPad } from 'zolvery';
import { discAt } from './flight';
import {
  CUT,
  flying,
  guardSpot,
  meetAt,
  members,
  type Option,
  options,
  RATE,
  type State,
  shared,
  sport,
  target,
  WRONG,
  wantsDive,
} from './play';

interface Skill extends SportSkill {
  /** Seconds of safety a throw needs early in the count. */
  care: number;
  /** Chance of seeing the curved throw. */
  curve: number;
  /** Steps before reacting to a throw. */
  react: number;
  /** Chance of laying out for a disc. */
  lay: number;
  /** How far a throw strays. */
  err: number;
}

export const choose = sport.bot<Skill>({
  skill: {
    easy: {
      speed: 0.82,
      chase: 0.77,
      think: 1.5,
      smart: 0.4,
      guard: 30,
      care: -0.02,
      curve: 0.3,
      react: 22,
      lay: 0.15,
      err: 40,
    },
    medium: {
      speed: 0.9,
      chase: 0.86,
      think: 1.1,
      smart: 0.7,
      guard: 14,
      care: 0.1,
      curve: 0.7,
      react: 15,
      lay: 0.4,
      err: 32,
    },
    hard: {
      speed: 0.97,
      chase: 0.94,
      think: 0.85,
      smart: 0.95,
      guard: 4,
      care: 0.16,
      curve: 1,
      react: 8,
      lay: 0.7,
      err: 20,
    },
  },
  first(s: State, h) {
    const { seat, side, me: p, skill: k, smart } = h;
    const t = s.seats[seat];
    const b = s.ball;
    const [miss, choice, urge] = s.luck;
    if (s.dead > 0) return h.stay();

    if (b.has === t.on) {
      if (b.age < k.think || b.age % 8 !== 0) return h.stay();
      const list = options(s, (choice * 7.3) % 1 < k.curve);
      let best: Option | null = null;
      let top = -Infinity;
      for (const o of list) {
        // A careless look misjudges how open a teammate is.
        const noise = smart
          ? 0
          : (((o.to * 0.37 + urge * 3.1 + (o.curved ? 0.5 : 0)) % 1) - 0.5) * 500;
        const v = o.worth + noise;
        if (v > top) {
          top = v;
          best = o;
        }
      }
      if (!best) return h.stay();
      const waited = b.age / RATE;
      const need = k.care - Math.max(0, waited - 1) * 0.12;
      const asked = shared(s) && !!s.seats[sport.seatOf(s, best.to)]?.ask;
      const gain = (best.at.x - p.x) * sport.court.way(side);
      const eager = gain > 60 || asked || waited > 2.6 || best.safe > 0.5;
      if ((best.safe > need && eager) || (asked && best.safe > -0.1) || s.stall < 0.7 * RATE) {
        const x = best.at.x + miss * k.err;
        const y = best.at.y + (urge - 0.5) * 2 * k.err;
        return toPad({
          x,
          y,
          pointing: true,
          taps: t.taps + (best.curved ? 0 : 1),
          altTaps: t.alts + (best.curved ? 1 : 0),
          swapTaps: t.swaps + 1,
          pick: best.to,
        });
      }
      return h.stay();
    }

    if (sport.attacking(s, side)) {
      if (b.recv === t.on) {
        const m = meetAt(s, t.on);
        const lay = m.t === 9 && s.next === 0 && wantsDive(s, t.on) && urge < k.lay + 0.2;
        return lay ? h.go(p.x, p.y, 0, 'main') : h.stay();
      }
      // Off the disc on a shared side, follow the cut laid out for this runner.
      const pl = s.plans[t.on];
      return h.go(pl[1], pl[2], pl[0] === CUT ? Math.min(1, k.speed + 0.1) : k.speed * 0.7);
    }

    // Take the defender best placed, now and then.
    if (t.lock === 0 && s.dive[t.on] === 0) {
      const look = flying(s) ? target(s) : b;
      if (flying(s) ? b.age === k.react : b.age === 20) {
        const n = flying(s) ? s.who : sport.nearest(s, side, look);
        if (
          n >= 0 &&
          n !== t.on &&
          sport.free(s, seat).includes(n) &&
          gap(s.p[n], look) + 80 < gap(p, look) &&
          (flying(s) || members(side).filter((j) => sport.seatOf(s, j) >= 0).length === 1)
        )
          return toPad({ taps: t.taps, altTaps: t.alts, swapTaps: t.swaps + 1, pick: n });
      }
    }

    if (s.plans[t.on][0] === WRONG) return h.go(p.x + p.vx * 0.3, p.y + p.vy * 0.3, k.chase * 0.8);
    if (flying(s)) {
      if (b.age < k.react) return h.go(p.x + p.vx * 0.2, p.y + p.vy * 0.2, k.chase);
      if (s.who === t.on || gap(p, target(s)) < 130) {
        const m = meetAt(s, t.on, 20);
        const lay = b.age % 4 === 0 && urge < k.lay && wantsDive(s, t.on);
        if (lay) return h.go(p.x, p.y, 0, 'main');
        const to = smart || m.t < 9 ? m : discAt(s.air, s.air[5]);
        return h.go(to.x, to.y + (smart ? 0 : miss * k.guard * 0.5), k.chase);
      }
    }
    const g = guardSpot(s, t.on, k.guard);
    return h.go(g.x, g.y + miss * k.guard * 0.5, k.chase);
  },
});
