import { type Seat, sportSounds } from 'zolvery';
import { type State, sport } from './play';

const called = (was: State, now: State, call: string) => now.call === call && now.show > was.show;
const scored = (was: State, now: State) => now.scores.some((n, i) => n > was.scores[i]);

/** What a match sounds like to the player in seat `me`. */
export function courtSounds(me: Seat | null) {
  const ours = (s: State) => me === null || s.seats[me]?.side === s.last;
  return sportSounds(sport, me, {
    pass: { sound: 'throw', force: 0.6 },
    shot: 'throw',
    flights: { dunk: 'jump', board: 'clank' },
    catch: 'clap',
    steal: { sound: 'smack', force: 0.7 },
    bump: 'bounceHeavy',
    sounds: {
      smack: (was, now) => called(was, now, 'block'),
      slam: (was, now) => was.ball.flight === 'dunk' && scored(was, now),
      swish: (was, now) => was.ball.flight === 'shot' && scored(was, now) && 0.8,
      bonus: (was, now) =>
        scored(was, now) &&
        ours(now) &&
        (now.call === 'three' || now.call === 'oop' || now.call === 'swish') && {
          force: 0.6,
          delay: 250,
        },
      end: (was, now) => called(was, now, 'clock') && 0.7,
    },
  });
}
