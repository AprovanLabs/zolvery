import { clampTo, gapBetween as gap, type PadInput, type PlaySkill, toPad } from 'zolvery';
import {
  advise,
  aloft,
  BASES,
  batting,
  bestBase,
  carryTo,
  fielding,
  goalOf,
  legsOf,
  loose,
  meet,
  meter,
  PICK_BASE,
  post,
  REACH,
  reach,
  spare,
  sport,
  sweet,
} from './play';

/** `err` is the most seconds a pitch release strays. */
interface Skill extends PlaySkill {
  /** Most steps a swing strays. */
  mistime: number;
  /** How near the edges it pitches. */
  edge: number;
  /** Chance of letting a first pitch go by. */
  look: number;
  /** Seconds to spare it wants before taking another base. */
  safe: number;
}

/** Another steady number from -1 to 1, drawn from the state's luck. */
function again(a: number, b: number) {
  let h = Math.imul(Math.round((a + 1) * 100) * 211 + Math.round((b + 1) * 100) + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

export const choose = sport.bot<Skill>({
  skill: {
    easy: {
      speed: 0.85,
      chase: 0.8,
      think: 0.55,
      smart: 0.5,
      check: 0.1,
      mistime: 11,
      err: 0.18,
      edge: 0.5,
      look: 0.1,
      safe: 0.1,
    },
    medium: {
      speed: 0.9,
      chase: 0.85,
      think: 0.48,
      smart: 0.75,
      check: 0.2,
      mistime: 10,
      err: 0.15,
      edge: 0.8,
      look: 0.08,
      safe: 0.3,
    },
    hard: {
      speed: 0.95,
      chase: 0.92,
      think: 0.38,
      smart: 0.92,
      check: 0.3,
      mistime: 9,
      err: 0.11,
      edge: 0.9,
      look: 0.04,
      safe: 0.3,
    },
  },
  first(s, h): PadInput {
    const { seat, side, me: p, skill: k } = h;
    const t = s.seats[seat];
    const b = s.ball;
    const press = (a?: 'main' | 'alt', x = 0) =>
      toPad({
        x,
        taps: a === 'main' ? t.taps + 1 : t.taps,
        altTaps: a === 'alt' ? t.alts + 1 : t.alts,
      });
    const pickOne = (pick: number) =>
      toPad({ taps: t.taps, altTaps: t.alts, swapTaps: t.swaps + 1, pick });

    if (side === batting(s)) {
      const [miss, pick, urge] = s.lk;
      if (s.st === 'pitch') {
        if (seat !== s.bs || s.swung) return press();
        if (urge < k.look && s.strikes === 0) return press();
        // Hard pitches and changes of speed throw timing off.
        const spread = k.mistime * (0.7 + s.q * 0.6);
        const lean = s.cv ? -spread * 0.25 : spread * 0.1;
        const noise = (miss + again(pick, urge)) / 2;
        let e = noise * spread * 1.4 + lean;
        // A sharp batter aims for the gaps.
        if (pick < k.smart && Math.abs(e) < sweet(s) + 3)
          e += (urge < 0.5 ? -1 : 1) * sweet(s) * 0.8;
        e = clampTo(e, -reach(s) - 5, REACH - 1);
        return press(s.k + 1 >= s.due + Math.round(e) ? 'main' : undefined);
      }
      if (s.st !== 'live' || s.k < 20 || s.k % 6 !== seat % 6 || aloft(s)) return press();
      return press(advise(s, legsOf(s, seat), pick < k.smart, k.safe));
    }

    const [miss, pick, urge] = s.luck;
    if (s.st === 'set') {
      if (seat !== s.ps) return press();
      if (s.m.rise > 0) {
        const hold = meter.holds(s.m, miss, k.err);
        return s.m.latch ? press(hold ? undefined : 'main') : h.hold(hold);
      }
      if (s.k < 40 + Math.round(pick * 30)) {
        const target = (again(miss, pick) < 0 ? -1 : 1) * k.edge * (0.4 + ((urge * 7) % 1) * 0.6);
        return press(undefined, clampTo((target - s.aim) * 10, -1, 1));
      }
      if (urge < 0.35) return press('alt');
      return h.hold(true, true);
    }
    if (s.st !== 'live') return press();

    if (b.has === t.on) {
      if (b.age < k.think * (b.fed ? 0.4 : 0.7)) return press();
      let n = bestBase(s);
      if (n < 0) return press();
      const l = s.legs.find((o) => goalOf(o) === n && (o.d !== o.to || o.f));
      const m = l ? spare(s, l) : 0;
      if (!h.smart && s.legs.length > 1) {
        const other = s.legs[Math.floor(urge * 97) % s.legs.length];
        if (other.d !== other.to) n = goalOf(other);
      }
      // Hold a hopeless throw unless a run is coming.
      if (m < -0.5 && n < 4 && h.smart) return press();
      if (s.carry) return press();
      if (gap(p, BASES[n]) < 80 || gap(p, carryTo(s)) < 60) return press('alt');
      return pickOne(PICK_BASE + n);
    }
    if (b.flight === 'pass' && b.recv === t.on) return press();
    if (loose(s)) {
      const best = s.ch;
      if (
        best >= 0 &&
        best !== t.on &&
        t.lock === 0 &&
        s.k > k.think * 0.6 &&
        sport.free(s, seat).includes(best) &&
        sport.nearest(s, fielding(s), s.p[best], (i) => sport.seatOf(s, i) >= 0) === t.on
      )
        return pickOne(best);
      const m = meet(s, p);
      const d = gap(p, m);
      if (best === t.on || d < 100) {
        if (s.k < k.think * (aloft(s) ? 0.7 : 0.4)) return press();
        const dive =
          p.rest === 0 &&
          urge < k.check &&
          (aloft(s) ? b.due < 10 && d > 35 && d < 90 : gap(p, b) < 80 && gap(p, b) > 40);
        const off = aloft(s) && b.due > 30 ? miss * k.guard : 0;
        return h.go(m.x + off, m.y, k.chase, dive ? 'main' : undefined);
      }
    }
    const to = post(s, t.on);
    return h.go(to.x, to.y, k.speed);
  },
});
