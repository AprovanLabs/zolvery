import { type Seat, sportSounds } from 'zolvery';
import { balls, type State, sport, thrown } from './play';

const gained = (was: State, now: State, side: number) => now.scores[side] - was.scores[side];

/** What a match sounds like to the player in seat `me`. */
export function gymSounds(me: Seat | null) {
  const side = (s: State) => (me === null ? -1 : (s.seats[me]?.side ?? -1));
  const ours = (was: State, now: State, n: number) =>
    [0, 1].some((k) => gained(was, now, k) === n && (side(now) < 0 || side(now) === k));
  const theirs = (was: State, now: State) => side(now) >= 0 && gained(was, now, 1 - side(now)) > 0;
  return sportSounds(sport, me, {
    balls: (s) => balls(s),
    shot: 'throw',
    quick: [
      { sound: 'throw', force: 1, pitch: 3 },
      { sound: 'whoosh', force: 0.6 },
    ],
    catch: { sound: 'tok', force: 0.5 },
    dash: { sound: 'swish', force: 0.45 },
    bump: 'bounce',
    block: { sound: 'smack', force: 0.9 },
    score: false,
    concede: false,
    sounds: {
      clap: (was, now) => balls(now).some((b, i) => b.has >= 0 && thrown(balls(was)[i])),
      score: (was, now) => ours(was, now, 1) && { force: 0.6, delay: 60 },
      bonus: (was, now) => ours(was, now, 2) && { force: 0.8, delay: 60 },
      oops: (was, now) => theirs(was, now) && { force: 0.6, delay: 80 },
      clink: (was, now) =>
        now.safe.some((n, i) => n > was.safe[i] && now.seats[me ?? -1]?.on === i) && 0.5,
    },
  });
}
