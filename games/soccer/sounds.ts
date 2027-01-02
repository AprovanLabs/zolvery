import { type Seat, sportSounds } from 'zolvery';
import { type State, sport } from './pitch';

const called = (was: State, now: State, call: string) => now.call === call && now.show > was.show;

/** What a match sounds like to the player in seat `me`. */
export function pitchSounds(me: Seat | null) {
  return sportSounds(sport, me, {
    pass: 'tok',
    shot: 'knockHeavy',
    quick: { sound: 'smack', force: 1, pitch: 1 },
    flights: { volley: { sound: 'smack', force: 1, pitch: 3 } },
    catch: 'knockLight',
    steal: { sound: 'knock', force: 0.8 },
    bump: 'bounce',
    block: 'clap',
    sounds: {
      smack: (was, now) => called(was, now, 'block') && 0.7,
      boing: (was, now) => called(was, now, 'trip') && 0.5,
      swish: (was, now) => now.scores.some((n, i) => n > was.scores[i]) && { force: 0.8 },
      bonus: (was, now) =>
        now.scores.some((n, i) => n > was.scores[i]) &&
        (me === null || now.seats[me]?.side === now.last) &&
        now.call === 'volley' && { force: 0.6, delay: 250 },
      end: (was, now) => called(was, now, 'clock') && 0.7,
    },
  });
}
