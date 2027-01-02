import { type Seat, sportSounds } from 'zolvery';
import { atBase, flagOf, SIDES, type State, sideOf, sport } from './play';

const live = (was: State, now: State) => was.phase === 'play' && now.phase === 'play';
const called = (was: State, now: State, call: string) => now.call === call && now.show > was.show;

/** What a match sounds like to the player in seat `me`. */
export function fieldSounds(me: Seat | null) {
  const sideIn = (s: State) => (me === null ? -1 : (s.seats[me]?.side ?? -1));
  const onIn = (s: State) => (me === null ? -1 : (s.seats[me]?.on ?? -1));
  const ours = (s: State, side: number) => sideIn(s) < 0 || sideIn(s) === side;
  const grabbed = (was: State, now: State, mine: boolean) =>
    live(was, now) &&
    SIDES.some(
      (o) => atBase(flagOf(was, o)) && flagOf(now, o).has >= 0 && ours(now, 1 - o) === mine,
    );
  const lost = (was: State, now: State, mine: boolean) =>
    live(was, now) &&
    SIDES.some((o) => !atBase(flagOf(was, o)) && atBase(flagOf(now, o)) && ours(now, o) === mine);
  const each = (was: State, now: State, test: (i: number) => boolean) =>
    live(was, now) ? now.p.findIndex((_, i) => test(i)) : -1;
  const near = (s: State, i: number) => (i < 0 ? 0 : i === onIn(s) ? 1 : 0.6);

  return sportSounds(sport, me, {
    balls: sport.balls,
    pass: { sound: 'throw', force: 0.7 },
    catch: false,
    block: false,
    bump: false,
    dash: false,
    sounds: {
      collect: (was, now) => grabbed(was, now, true) && 0.8,
      alert: (was, now) => grabbed(was, now, false) && 0.7,
      clap: (was, now) =>
        live(was, now) &&
        SIDES.some((o) => !!flagOf(was, o).flight && flagOf(now, o).has >= 0) &&
        0.7,
      swish: (was, now) => {
        const i = onIn(now);
        return live(was, now) && i >= 0 && now.p[i].dash > was.p[i].dash && 0.6;
      },
      clink: (was, now) => {
        const i = each(was, now, (k) => !sport.frozen(was, k) && sport.frozen(now, k));
        return i >= 0 && { force: near(now, i), pitch: ours(now, sideOf(i)) ? -4 : 2 };
      },
      pop: (was, now) =>
        near(
          now,
          each(was, now, (k) => sport.frozen(was, k) && !sport.frozen(now, k) && now.p[k].cool > 0),
        ),
      knock: (was, now) => lost(was, now, true) && 0.9,
      oops: (was, now) => lost(was, now, false) && { force: 0.6, delay: 80 },
      skid: (was, now) => called(was, now, 'juke') && 0.6,
      pluck: (was, now) => {
        const i = onIn(now);
        return live(was, now) && i >= 0 && was.p[i].rest > 0 && now.p[i].rest === 0 && 0.25;
      },
    },
  });
}
