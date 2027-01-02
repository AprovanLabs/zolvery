import { type Seat, sportSounds } from 'zolvery';
import { flying, RATE, type State, sport } from './play';

const called = (was: State, now: State, call: string) => now.call === call && now.show > was.show;
const scored = (was: State, now: State) => now.scores.some((n, i) => n > was.scores[i]);

/** What a match sounds like to the player in seat `me`. */
export function fieldSounds(me: Seat | null) {
  const ours = (s: State) => me === null || s.seats[me]?.side === s.last;
  return sportSounds(sport, me, {
    pass: [
      { sound: 'swish', force: 0.7 },
      { sound: 'glide', force: 0.35 },
    ],
    catch: 'clap',
    steal: false,
    bump: false,
    dash: { sound: 'whoosh', force: 0.35 },
    sounds: {
      whoosh: (was, now) => now.dive.some((d, i) => d > was.dive[i]) && 0.5,
      smack: (was, now) => called(was, now, 'block') && 0.8,
      knockLight: (was, now) => called(was, now, 'drop') && 0.8,
      land: (was, now) => now.p.some((p, i) => p.stun && !was.p[i].stun && was.dive[i] > 0) && 0.4,
      end: (was, now) => called(was, now, 'stall') && 0.6,
      tick: (was, now) =>
        now.ball.has >= 0 &&
        me !== null &&
        now.seats[me]?.on === now.ball.has &&
        now.stall < was.stall &&
        now.stall > 0 &&
        now.stall <= 2 * RATE &&
        now.stall % RATE === 0 &&
        0.7,
      good: (was, now) =>
        (called(was, now, 'pick') || called(was, now, 'grab')) &&
        ours(now) && { force: 0.6, delay: 80 },
      bonus: (was, now) =>
        scored(was, now) &&
        ours(now) &&
        (now.call === 'layout' || now.call === 'huck') && { force: 0.6, delay: 250 },
    },
    loops: {
      gliding: (s) => flying(s) && s.phase === 'play' && { force: 0.25 },
    },
  });
}
