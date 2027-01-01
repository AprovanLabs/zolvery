import { type Seat, sportSounds } from 'zolvery';
import { aloft, batting, fielding, RATE, type State, sport } from './play';

const enters = (was: State, now: State, st: State['st']) => was.st !== st && now.st === st;
const ends = (was: State, now: State) => was.phase === 'play' && now.phase === 'pause';
const called = (was: State, now: State, ...calls: string[]) =>
  calls.includes(now.call) && now.show > was.show;
const putOut = (was: State, now: State) => now.made > was.made;

/** What a match sounds like to the player in seat `me`. */
export function diamondSounds(me: Seat | null) {
  const ours = (s: State, side: number) => me === null || s.seats[me]?.side === side;
  const theirs = (s: State, side: number) => me !== null && s.seats[me]?.side !== side;
  return sportSounds(sport, me, {
    start: false,
    pass: { sound: 'throw', force: 0.6 },
    shot: 'clack',
    flights: {
      pitch: { sound: 'throw', force: 0.7 },
      curve: { sound: 'swish', force: 0.8, pitch: -3 },
      bunt: { sound: 'tok', force: 0.7 },
      ground: { sound: 'knock', force: 0.9 },
    },
    catch: 'clap',
    steal: false,
    bump: false,
    extra: { sound: 'gong', force: 0.7 },
    sounds: {
      go: (was, now) => was.t === 0 && now.t > 0 && 0.6,
      whoosh: (was, now) => !was.swung && now.swung === 1 && now.st === 'pitch' && 0.7,
      tok: (was, now) => ends(was, now) && now.ball.flight === 'foul' && 0.7,
      clap: (was, now) =>
        ends(was, now) &&
        (now.call === 'strike' ||
          now.call === 'miss' ||
          now.call === 'caught' ||
          now.call === 'dive' ||
          (now.call === 'struck' && now.st === 'pitch')) &&
        0.8,
      drumHigh: (was, now) => called(was, now, 'strike', 'miss') && { force: 0.6, delay: 120 },
      drumLow: (was, now) => putOut(was, now) && { force: 0.8, delay: 100 },
      good: (was, now) =>
        ((putOut(was, now) && me !== null && ours(now, fielding(now))) ||
          (called(was, now, 'single', 'double', 'triple') && ours(now, batting(now)))) && {
          force: 0.6,
          delay: 180,
        },
      oops: (was, now) =>
        putOut(was, now) && theirs(now, fielding(now)) && { force: 0.6, delay: 180 },
      bonus: (was, now) =>
        enters(was, now, 'trot') && ours(now, batting(now)) && { force: 0.9, delay: 100 },
      rise: (was, now) => enters(was, now, 'trot') && 0.7,
      bounceLight: (was, now) =>
        aloft(was) && !aloft(now) && now.ball.has < 0 && now.st === 'live' && 0.7,
      knockHeavy: (was, now) =>
        was.st === 'live' &&
        now.st === 'live' &&
        now.ball.has < 0 &&
        !aloft(was) &&
        was.ball.flight !== 'pass' &&
        was.ball.vx * now.ball.vx + was.ball.vy * now.ball.vy < 0 &&
        0.6,
      chime: (was, now) => called(was, now, 'half') && 0.6,
      tick: (was, now) =>
        now.st === 'set' &&
        now.ps === me &&
        now.pc.left < was.pc.left &&
        now.pc.left > 0 &&
        now.pc.left <= 2 * RATE &&
        now.pc.left % RATE === 0 &&
        0.7,
    },
  });
}
