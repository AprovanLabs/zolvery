import { jolt, type Seat, type StepLoops, type StepSounds } from 'zolvery';
import { HOLD, RATE, type State } from './table';

const live = (was: State, now: State) => was.phase === 'play' && now.phase === 'play';
const played = (was: State, now: State) => live(was, now) && now.n !== was.n;
const sent = (was: State, now: State, flight: string) =>
  played(was, now) && now.ball.flight === flight;
const scorer = (was: State, now: State) => now.scores.findIndex((n, i) => n > was.scores[i]);

/** What a match sounds like to the player in seat `me`. */
export function tableSounds(me: Seat | null): {
  sounds: StepSounds<State>;
  loops: StepLoops<State>;
} {
  const ours = (was: State, now: State) => {
    const i = scorer(was, now);
    return i >= 0 && (me === null || i === me);
  };
  const mine = (s: State) => s.sides[me ?? 0];
  return {
    sounds: {
      whistle: (was, now) => was.phase === 'ready' && now.phase === 'play' && 0.5,
      tok: (was, now) => sent(was, now, 'pass') && 0.8,
      smack: (was, now) =>
        sent(was, now, 'quick') ? { force: 1, pitch: 2 } : sent(was, now, 'shot') && 0.85,
      knockLight: (was, now) => played(was, now) && now.ball.has >= 0 && 0.7,
      clack: (was, now) => played(was, now) && now.ball.has < 0 && !now.ball.flight && 0.8,
      swish: (was, now) =>
        me !== null &&
        live(was, now) &&
        mine(now).swing > mine(was).swing &&
        mine(now).queue > 0 &&
        0.35,
      knock: (was, now) =>
        live(was, now) && now.n === was.n && was.ball.has < 0 && now.ball.has < 0
          ? jolt(was.ball, now.ball, 1200, 150)
          : 0,
      knockHeavy: (was, now) => scorer(was, now) >= 0,
      score: (was, now) => ours(was, now) && { delay: 80 },
      cheer: (was, now) => ours(was, now) && { force: 0.8, delay: 220 },
      bad: (was, now) => scorer(was, now) >= 0 && !ours(was, now) && { delay: 120 },
      gong: (was, now) => !was.extra && now.extra,
      tick: (was, now) => {
        if (!live(was, now)) return false;
        if (now.clock < was.clock && now.clock <= 5 * RATE && now.clock % RATE === 0) return true;
        // The last second a player may hold the ball.
        return (
          me !== null &&
          now.ball.has >= 0 &&
          now.ball.side === me &&
          now.ball.age === HOLD - RATE &&
          0.6
        );
      },
    },
    loops: {
      rolling: (s) =>
        s.phase === 'play' && s.ball.has < 0
          ? Math.min(0.5, Math.hypot(s.ball.vx, s.ball.vy) / 1600)
          : 0,
    },
  };
}
