import { type Seat, sportSounds } from 'zolvery';
import { airOf, type State, sport } from './play';

const called = (was: State, now: State, call: string) => now.call === call && now.show > was.show;
const scored = (was: State, now: State) => now.scores.some((n, i) => n > was.scores[i]);

/** What a match sounds like to the player in seat `me`. */
export function volleySounds(me: Seat | null) {
  const ours = (s: State) => me === null || s.seats[me]?.side === s.last;
  return sportSounds(sport, me, {
    start: { sound: 'toot', force: 0.5 },
    pass: { sound: 'drum', force: 0.7 },
    shot: 'smack',
    flights: {
      serve: { sound: 'clap', force: 0.9 },
      spike: { sound: 'smack', force: 1 },
      lob: { sound: 'pluck', force: 0.8 },
      stuff: { sound: 'knockHeavy', force: 1 },
      tool: { sound: 'clack', force: 0.7 },
      net: { sound: 'twang', force: 0.7 },
    },
    dash: { sound: 'slide', force: 0.6 },
    bump: false,
    sounds: {
      bounceHeavy: (was, now) => scored(was, now) && (was.kind === 'kill' ? 1 : 0.6),
      jump: (was, now) => airOf(now).some((a, i) => a > 30 && !airOf(was)[i]) && 0.4,
      swish: (was, now) => was.swing.rise === 0 && now.swing.rise > 0 && 0.4,
      drumHigh: (was, now) => called(was, now, 'dig') && 0.8,
      bonus: (was, now) =>
        scored(was, now) &&
        ours(now) &&
        ['kill', 'ace', 'stuffed'].includes(now.call) && { force: 0.5, delay: 250 },
      tick: (was, now) => {
        const left = now.kit.hold!.left;
        return left < was.kit.hold!.left && left > 0 && left <= 180 && left % 60 === 0;
      },
    },
  });
}
