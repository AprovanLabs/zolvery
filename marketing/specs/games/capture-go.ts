import { video, type Cap } from 'kit';
import { paced, tap } from './shared/paced';
import { group, shape } from 'repo/games/capture-go/board';

const near = shape(7).near;
const ok = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => m.mv[0] === 'place');
const lost = (m: any) => m.b.lost.length;
/** Size of the enemy group this move leaves one point from capture. */
const threat = (m: any) => Math.max(0, ...near[m.mv[1]].filter((j) => m.b.board[j] === 2 - m.seat).map((j) => group(near, m.b.board, j)).filter((g) => g.libs.length === 1).map((g) => g.stones.length));

const GAME = {
  open: { settings: { goal: 'five', opening: 'cross' }, css: '.cg-foot{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  act: (c: Cap, m: any) => tap(c, m.mv[1]),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Surround five white stones to win',
  caption: 'A quick way into Go on a small board. The first capture wins, or you can play to three or five.',
  takes: { a: shot(181, 20, 4), b: shot(31, 10, 3), c: shot(60, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Fill the open points around a stone' },
    { take: 'b', from: 0, to: 'end', cap: 'Joined stones are captured together' },
    { take: 'c', from: 0, to: 'end', cap: 'Capture this whole group to win' },
  ],
  find: {
    single: (s) => search(s, {
      a: [4, (ms) => {
        if (!ok(ms) || ms[0].i < 8 || ms[0].i > 20 || ms.some(lost) || threat(ms[0]) || threat(ms[1]) || threat(ms[3]) || threat(ms[2]) !== 1) return 0;
        const [p, q] = [ms[0].mv[1], ms[2].mv[1]];
        const j = near[p].find((j) => ms[0].b.board[j] === 2 && near[q].includes(j) && group(near, ms[2].b.board, j).libs.length === 1);
        return j !== undefined && group(near, ms[0].a.board, j).libs.length === 3 && ms[0].i;
      }],
    }, 200),
    best: (s) => search(s, {
      a: [4, (ms) => ok(ms) && ms[0].i >= 6 && ms[0].i <= 16 && !ms.some(lost) && threat(ms[2]) && !threat(ms[1]) && !threat(ms[3]) && threat(ms[2]) + (threat(ms[0]) ? 2 : 0)],
      b: [3, (ms) => ok(ms) && ms[0].i >= 10 && lost(ms[2]) >= 2 && lost(ms[2]) <= 4 && !lost(ms[0]) && !lost(ms[1]) && lost(ms[2]) + (threat(ms[0]) ? 3 : 0)],
      end: [3, (ms) => ok(ms) && ms[2].seat === 0 && ms[2].b.taken[0] >= 5 && !lost(ms[1]) && lost(ms[2]) <= 5 && lost(ms[2]) + (threat(ms[0]) ? 3 : 0) + ms[0].a.taken[1]],
    }, 80),
  },
});
