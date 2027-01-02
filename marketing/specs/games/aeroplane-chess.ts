import { video } from 'kit';
import { flew, HOME, layoutOf, race } from 'repo/games/aeroplane-chess/race';
import { across, follow, type Scene, staged } from './shared/jan1-more-board';

const { film, show } = staged(race, layoutOf, {});
/** The rival's step on the square at `step` of the viewer's route. */
const on = (step: number) => across(race, { seats: 2, planes: 3 }, 1, step);
const H = HOME, B = -1;

const scenes: Record<string, Scene> = {
  // Two leaps off the viewer's own color, the second onto a rival.
  a: {
    at: [13, 25, 1, on(31), on(9), B],
    dice: [6],
    moves: [
      { from: 13, by: 6, look: 0.4, gap: 1.1 },
      { from: 25, by: 2, ok: (m) => m.hit.length === 1, look: 0.4, gap: 1.3 },
    ],
  },
  // The flight across the board sweeps a rival out of its home lane.
  b: {
    at: [8, 29, B, 37, on(20), B],
    dice: [3],
    moves: [
      { from: 8, by: 3, ok: (m) => flew(m.land, m.to) && m.hit.length === 1, look: 0.8, gap: 1.4 },
      { from: on(20), ok: (m) => !m.hit.length && m.by >= 3 && m.by < 6, gap: 1.0 },
    ],
  },
  // A six brings one plane home and the extra roll brings the last.
  c: {
    at: [H, 33, 35, H, 36, 30],
    dice: [6],
    moves: [
      { from: 33, by: 6, look: 0.4, gap: 1.1 },
      { from: 35, ok: (m) => m.to === H, look: 0.4, gap: 1.4 },
    ],
    end: (_, match) => !!match.result,
  },
};

export default video({
  hook: 'Land on the star to fly across the board',
  caption: 'Aeroplane Chess comes from China. Up to four players race their planes into the center of the board.',
  takes: { a: film(scenes.a), b: film(scenes.b), c: film(scenes.c) },
  parts: [
    { take: 'a', ...follow(2), cap: 'Land on your color to leap ahead' },
    { take: 'b', ...follow(2), cap: 'Fly over a rival to knock them down' },
    { take: 'c', ...follow(2), cap: 'Get all three planes to the center' },
  ],
  find: { scenes: show(scenes) },
});
