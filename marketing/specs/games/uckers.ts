import { video } from 'kit';
import { HOME, layoutOf, race } from 'repo/games/uckers/race';
import { across, follow, type Scene, staged } from './shared/jan1-more-board';

const { film, show } = staged(race, layoutOf, {});
/** The rival's step on the square at `step` of the viewer's route. */
const on = (step: number) => across(race, { seats: 2, pieces: 4 }, 1, step);
const H = HOME;

const scenes: Record<string, Scene> = {
  // One die pairs two pieces in front of two rivals, the other captures.
  a: {
    at: [8, 11, 13, 27, on(6), on(7), on(18), on(22)],
    dice: [3, 5],
    moves: [
      { from: 8, by: 3, ok: (m) => m.joins === 1, look: 0.35, gap: 1.0 },
      { from: 13, by: 5, ok: (m) => m.hit.length === 1, look: 0.35, gap: 1.2 },
    ],
  },
  // A pair lands on the rival's pair and sends both back.
  b: {
    at: [26, 26, H, H, on(31), on(31), on(20), 37],
    dice: [2, 3],
    moves: [
      { from: 26, by: 5, stack: true, ok: (m) => m.hit.length === 2, look: 0.7, gap: 1.4 },
      { from: on(20), ok: (m) => !m.hit.length && m.by >= 5, gap: 1.0 },
    ],
  },
  // Each die brings one piece home on the exact count.
  c: {
    at: [H, H, 34, 36, H, H, 36, 28],
    dice: [5, 3],
    moves: [
      { from: 34, by: 5, look: 0.35, gap: 1.0 },
      { from: 36, by: 3, look: 0.35, gap: 1.4 },
    ],
    end: (_, match) => !!match.result,
  },
};

export default video({
  hook: 'Pair up your pieces to block the way',
  caption: "Uckers is a race game from Britain's Royal Navy. Play one on one, or in pairs with four players.",
  takes: { a: film(scenes.a), b: film(scenes.b), c: film(scenes.c) },
  parts: [
    { take: 'a', ...follow(2), cap: 'Split your two dice between two pieces' },
    { take: 'b', ...follow(2), cap: 'Use your pair to break their barrier' },
    { take: 'c', ...follow(2), cam: [{ at: 0, z: 1.35, x: 0.5, y: 0.65, over: 0 }, { at: 'm1+0.3', z: 1, over: 0.7 }], cap: 'Roll the exact number to get home' },
  ],
  find: { scenes: show(scenes) },
});
