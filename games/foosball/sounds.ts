import type { Seat, StepLoops, StepSounds } from 'zolvery';
import { RATE, type State, staleLeft, table } from './table';

const live = (was: State, now: State) => was.phase === 'play' && now.phase === 'play';
const scorer = (was: State, now: State) => now.scores.findIndex((n, i) => n > was.scores[i]);
const kicked = (was: State, now: State, flow: number) =>
  live(was, now) && now.kicked && now.ball.flow === flow ? now.hit / 100 : 0;
const blocked = (was: State, now: State) =>
  live(was, now) && !now.kicked && now.hit > 0 && (now.ball.by !== was.ball.by || was.ball.age > 6)
    ? now.hit / 100
    : 0;

/** What a match sounds like to the player in seat `me`. */
export function tableSounds(me: Seat | null): {
  sounds: StepSounds<State>;
  loops: StepLoops<State>;
} {
  const ours = (was: State, now: State) => {
    const i = scorer(was, now);
    return i >= 0 && (me === null || i === me);
  };
  return {
    sounds: {
      whistle: (was, now) => was.phase === 'ready' && now.phase === 'play' && 0.5,
      tok: (was, now) => kicked(was, now, 1) > 0 && 0.8,
      smack: (was, now) => {
        const k = kicked(was, now, 2);
        return k > 0 && { force: Math.min(1, 0.4 + k * 0.7), pitch: k > 0.75 ? 2 : 0 };
      },
      clack: (was, now) => {
        const k = blocked(was, now);
        return k > 0 && Math.min(1, 0.35 + k);
      },
      swish: (was, now) =>
        me !== null && live(was, now) && now.sides[me].kicks !== was.sides[me].kicks && 0.3,
      knock: (was, now) => live(was, now) && now.rail > 8 && Math.min(1, 0.25 + now.rail / 60),
      knockHeavy: (was, now) => scorer(was, now) >= 0,
      score: (was, now) => ours(was, now) && { delay: 80 },
      cheer: (was, now) => ours(was, now) && { force: 0.8, delay: 220 },
      bad: (was, now) => scorer(was, now) >= 0 && !ours(was, now) && { delay: 120 },
      place: (was, now) => was.phase === 'pause' && now.phase === 'ready' && 0.7,
      gong: (was, now) => !was.extra && now.extra,
      tick: (was, now) => {
        if (!live(was, now)) return false;
        const left = staleLeft(now);
        if (left > 0 && left % RATE === 0) return 0.5;
        return now.clock < was.clock && now.clock <= 5 * RATE && now.clock % RATE === 0;
      },
    },
    loops: {
      rolling: (s) =>
        s.phase === 'play' && !s.over
          ? Math.min(0.5, (Math.hypot(s.ball.vx, s.ball.vy) / table.fastest) * 0.8)
          : 0,
    },
  };
}
