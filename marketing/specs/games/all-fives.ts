import { video, type Cap } from 'kit';
import { paced, tap, press } from './shared/paced';
import { isDouble } from 'zolvery';
import { worth } from 'repo/games/all-fives/rules';

const pts = (m: any) => (m.mv[0] === 'lay' ? worth(m.a.line, m.mv[1]) : 0);
const lays = (ms: any[]) => ms.every((m) => m.mv[0] === 'lay');

const GAME = {
  open: { auto: false, w: 480, h: 580, css: '.f-acts,.f-status{display:none!important}' },
  crop: ['.z-seats', '.f-table', '.z-hand'],
  async act(c: Cap, m: any) {
    const card = c.loc(`.z-hand [data-card="${m.mv[1].tile}"]`), end = c.loc(`.z-dom-end[data-end="${m.mv[1].end}"]`);
    if (await end.count()) await tap(c, card, 0.4); else await press(c, card, 0.45);
    await tap(c, end);
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Make both ends of the line add up to 15',
  caption: 'A domino game where you score whenever the open ends total a multiple of five.',
  takes: { a: shot(18, 5, 3), b: shot(61, 42, 3), c: shot(198, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Match the number on either end' },
    { take: 'b', from: 0, to: 'end', cap: 'A double on the end counts twice' },
    { take: 'c', from: 0, to: 'end', cap: 'First to 100 points wins' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ms[0].seat === 0 && lays(ms) && ms[0].a.line.tiles.length >= 3 && ms[0].a.line.tiles.length <= 6 && ms[0].a.hands[0].length >= 4 && pts(ms[0]) >= 5 && pts(ms[0]) <= 10 && !isDouble(ms[0].mv[1].tile) && pts(ms[2]) >= 5 && !isDouble(ms[2].mv[1].tile) && !pts(ms[1]) && pts(ms[0]) + pts(ms[2])],
      b: [3, (ms) => ms[0].seat === 0 && lays(ms) && ms[0].a.line.tiles.length >= 3 && ms[0].a.line.tiles.length <= 7 && isDouble(ms[0].mv[1].tile) && pts(ms[0]) === 15 && pts(ms[0]) + pts(ms[2]) - pts(ms[1])],
      end: [3, (ms) => ms[0].seat === 0 && ms[2].seat === 0 && lays(ms) && pts(ms[2]) >= 10 && ms[2].b.hands[0].length > 0 && ms[0].a.line.tiles.length >= 2 && ms[0].a.line.tiles.length <= 8 && pts(ms[2]) + pts(ms[0]) - pts(ms[1]) + ms[0].a.scores[1] / 10],
    }, 200),
  },
});
