import type { Seat, StepSounds } from 'zolvery';
import { RATE, type State } from './page';

/** What a race sounds like to the player in seat `me`. */
export function raceSounds(me: Seat | null): StepSounds<State> {
  const mine = (s: State) => (me === null ? null : s.p[me]);
  const gained = (was: State, now: State) =>
    now.p.findIndex((p, i) => i !== me && p.got > was.p[i].got);
  return {
    plop: (was, now) => {
      const a = mine(was);
      const b = mine(now);
      return !!a && !!b && b.got > a.got && { pitch: b.got * 2 - 2 };
    },
    knockLight: (was, now) => gained(was, now) >= 0 && { force: 0.4 },
    alert: (was, now) => {
      const i = gained(was, now);
      return i >= 0 && now.p[i].got === now.blots.length - 1 && { force: 0.4, delay: 150 };
    },
    tok: (was, now) => {
      const a = mine(was);
      const b = mine(now);
      return !!a && !!b && b.hand.length > a.hand.length;
    },
    swish: (was, now) => {
      const a = mine(was);
      const b = mine(now);
      return !!a && !!b && b.wait > a.wait;
    },
    pluck: (was, now) => {
      const b = mine(now);
      return !!b && b.wait > 0 && was.t < b.wait && now.t >= b.wait && { force: 0.6 };
    },
    tick: (_, now) => {
      const left = now.end - now.t;
      return left > 0 && left <= 10 * RATE && left % RATE === 0 && { force: 0.7 };
    },
  };
}
