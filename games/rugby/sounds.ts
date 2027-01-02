import { type Seat, sportSounds } from 'zolvery';
import { RATE, type State, sport } from './pitch';

const called = (was: State, now: State, call: string) => now.call === call && now.show > was.show;
const lost = (was: State, now: State) => called(was, now, 'over') || called(was, now, 'pick');

/** What a match sounds like to the player in seat `me`. */
export function pitchSounds(me: Seat | null) {
  const ours = (s: State) => me === null || s.seats[me]?.side === s.last;
  return sportSounds<State>(sport, me, {
    pass: false,
    catch: { sound: 'clap', force: 0.6 },
    steal: false,
    dash: 'swish',
    bump: false,
    score: ['thud', { sound: 'score', delay: 80 }, { sound: 'cheer', force: 0.8, delay: 220 }],
    sounds: {
      throw: (was, now) =>
        now.phase === 'play' && was.ball.has >= 0 && now.ball.has < 0 && !now.roll && 0.6,
      thud: (was, now) => now.tackles > was.tackles && { force: 0.8, pitch: now.tackles * 2 },
      jump: (was, now) => called(was, now, 'beat') && 0.6,
      whistle: (was, now) => (called(was, now, 'over') || called(was, now, 'clock')) && 0.6,
      good: (was, now) => lost(was, now) && ours(now) && { force: 0.6, delay: 150 },
      oops: (was, now) => lost(was, now) && !ours(now) && { force: 0.6, delay: 150 },
      nope: (was, now) => called(was, now, 'back') && me !== null && ours(now) && 0.5,
      tick: (was, now) => {
        const left = now.kit.hold?.left ?? 0;
        return (
          left < (was.kit.hold?.left ?? 0) &&
          left > 0 &&
          left <= 5 * RATE &&
          left % RATE === 0 &&
          0.6
        );
      },
    },
  });
}
