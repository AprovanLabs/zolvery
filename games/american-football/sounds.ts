import type { Seat, StepSounds } from 'zolvery';
import { attacking, type State } from './field';

const begins = (was: State, now: State, phase: State['phase']) =>
  was.phase !== phase && now.phase === phase;
const moves = (was: State, now: State, from: number, to: number) =>
  was.phase === 'live' && now.phase === 'live' && was.ball === from && now.ball === to;
const scored = (s: State) => s.call === 'touchdown' || s.call === 'kick';

/** What a match sounds like to the player in seat `me`. Someone watching cheers every score. */
export function fieldSounds(me: Seat | null): StepSounds<State> {
  /** How a play that just ended went for this listener. */
  const mood = (was: State, now: State) => {
    if (!begins(was, now, 'dead')) return 0;
    if (me === null) return scored(now) ? 1 : 0;
    return attacking(now, me) ? now.mood : -now.mood;
  };
  const won = (was: State, now: State) => scored(now) && mood(was, now) > 0;
  return {
    snap: (was, now) => begins(was, now, 'live') && 0.8,
    throw: (was, now) => moves(was, now, 0, 1) && 0.8,
    clap: (was, now) => moves(was, now, 1, 2) && 0.7,
    smack: (was, now) => begins(was, now, 'kick') && 0.8,
    thud: (was, now) =>
      begins(was, now, 'dead') &&
      was.phase === 'live' &&
      (was.ball === 2 || now.call === 'sack') &&
      now.call !== 'touchdown' &&
      0.7,
    score: won,
    cheer: (was, now) => won(was, now) && { force: 0.8, delay: 150 },
    good: (was, now) => !scored(now) && mood(was, now) > 0 && { force: 0.8, delay: 120 },
    bad: (was, now) =>
      (scored(now) || now.call === 'picked') && mood(was, now) < 0 && { delay: 120 },
  };
}
