import type { Seat, StepLoops, StepSounds } from 'zolvery';
import { holdLeft, RATE, type State, table } from './table';

const scorer = (was: State, now: State) => now.scores.findIndex((n, i) => n > was.scores[i]);
const live = (was: State, now: State) => was.phase === 'play' && now.phase === 'play';
const struck = (was: State, now: State) =>
  live(was, now) && now.hit > 0 && (now.by !== was.by || was.age > 6) ? now.hit / 100 : 0;
const banked = (was: State, now: State) =>
  live(was, now) && now.rail > 6 ? Math.min(1, 0.25 + now.rail / 70) : 0;

/** What a match sounds like to the player in seat `me`. */
export function tableSounds(me: Seat | null): {
  sounds: StepSounds<State>;
  loops: StepLoops<State>;
} {
  const ours = (was: State, now: State) => {
    const side = scorer(was, now);
    return side >= 0 && (me === null || side === me);
  };
  return {
    sounds: {
      clack: (was, now) => {
        const k = struck(was, now);
        return k > 0 && { force: Math.min(1, 0.3 + k), pitch: 3 };
      },
      smack: (was, now) => {
        const k = struck(was, now);
        return k > 0.55 && { force: k, pitch: 2 };
      },
      knock: (was, now) => {
        const k = now.post ? 0 : banked(was, now);
        return k > 0 && { force: k * 0.85, pitch: 4 };
      },
      clank: (was, now) => (now.post ? banked(was, now) : 0),
      swish: (was, now) => now.lunge.some((n, i) => n > was.lunge[i]) && 0.4,
      drop: (was, now) => scorer(was, now) >= 0,
      score: (was, now) => ours(was, now) && { delay: 80 },
      cheer: (was, now) => ours(was, now) && { force: 0.7, delay: 200 },
      bonus: (was, now) => ours(was, now) && now.call === 'bank' && { force: 0.6, delay: 300 },
      bad: (was, now) => scorer(was, now) >= 0 && !ours(was, now) && { delay: 80 },
      place: (was, now) => was.phase === 'pause' && now.phase === 'ready' && 0.7,
      whistle: (was, now) => was.phase === 'play' && now.call === 'held' && 0.6,
      gong: (was, now) => !was.extra && now.extra,
      tick: (was, now) => {
        if (!live(was, now)) return false;
        const left = holdLeft(now);
        if (left > 0 && left % RATE === 0) return { force: 0.8, pitch: 3 };
        return now.clock < was.clock && now.clock > 0 && now.clock <= 5 * RATE
          ? now.clock % RATE === 0
          : false;
      },
    },
    loops: {
      gliding: (s) => {
        if (s.phase !== 'play' || s.over) return 0;
        const v = Math.hypot(s.puck.vx, s.puck.vy) / table.fastest;
        return v > 0.15 && { force: Math.min(0.5, v * 0.6), pitch: v * 5 };
      },
    },
  };
}
