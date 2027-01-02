import type { Seat, StepSounds } from 'zolvery';
import { CALM, EV, RATE, type State } from './play';

/** What a match sounds like to the player in seat `me`. */
export function lawnSounds(me: Seat | null): { sounds: StepSounds<State> } {
  /** How loud event `e` is: full for this player, softer for others. */
  const hear = (now: State, e: number, others = 0.4) => {
    let most = 0;
    now.h.forEach((h, i) => {
      if (h.e === e) most = Math.max(most, i === me ? 1 : others);
    });
    return most;
  };
  const bonked = (now: State) => me !== null && now.h[me]?.e === EV.bonk;
  const scored = (was: State, now: State) =>
    now.scores.some((n, i) => n > was.scores[i] && (me === null || i === me));
  const ended = (was: State, now: State) => was.phase === 'play' && now.phase === 'pause';
  return {
    sounds: {
      whistle: (was, now) => was.phase === 'ready' && now.phase === 'play' && 0.5,
      throw: (_, now) => hear(now, EV.throw) * 0.8,
      whoosh: (_, now) => hear(now, EV.quick) * 0.9,
      knockLight: (_, now) => hear(now, EV.catch, 0.25) * 0.8,
      twang: (_, now) => hear(now, EV.recall, 0.25) * 0.5,
      swish: (was, now) =>
        Math.max(
          hear(now, EV.swat, 0.3) * 0.7,
          ...now.p.map((p, i) => (p.dash > (was.p[i]?.dash ?? 0) ? (i === me ? 0.65 : 0.3) : 0)),
        ),
      snap: (_, now) => hear(now, EV.zip, 0.6) * 0.7,
      flutter: (_, now) => {
        const f = hear(now, EV.zip, 0.5) * 0.75;
        return f > 0 && { force: f, delay: 60 };
      },
      boing: (_, now) => hear(now, EV.bump, 0.5) * 0.8,
      clack: (_, now) => Math.max(hear(now, EV.block, 0.5), hear(now, EV.clash, 0.5) * 0.8),
      brush: (_, now) => hear(now, EV.hedge, 0.3) * 0.6,
      smack: (_, now) => hear(now, EV.bonk, 0.7),
      puff: (_, now) => hear(now, EV.burst, 0.7),
      pop: (_, now) => hear(now, EV.pop, 0.6),
      collect: (_, now) => hear(now, EV.gift, 0.3) * 0.8,
      oops: (_, now) => bonked(now) && { force: 0.6, delay: 120 },
      score: (was, now) => scored(was, now) && { force: 0.6, delay: 80 },
      cheer: (was, now) =>
        ended(was, now) && now.last >= 0 && (me === null || now.last === me) && 0.6,
      alert: (was, now) => was.rt < CALM && now.rt >= CALM && 0.6,
      gong: (was, now) => !was.extra && now.extra,
      tick: (was, now) =>
        now.clock < was.clock && now.clock > 0 && now.clock <= 5 * RATE && now.clock % RATE === 0,
    },
  };
}
