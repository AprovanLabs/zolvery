import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';
import { CANNON, CHARIOT, HORSE, SOLDIER, crossed, inCheck, kindOf } from 'repo/games/chinese-chess/board';
import { POINTS } from 'repo/games/chinese-chess/match';

const kind = (m: any) => kindOf(m.a.board[m.mv[1].from]);
const took = (m: any) => POINTS[kindOf(m.a.board[m.mv[1].to])];
const ok = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => m.mv[0] === 'move');
const dist = (m: any) => Math.abs(m.mv[1].from % 9 - m.mv[1].to % 9) + Math.abs(((m.mv[1].from / 9) | 0) - ((m.mv[1].to / 9) | 0));

const GAME = {
  open: { settings: { color: 'red' }, css: '.z-controls{display:none!important}' },
  crop: ['.z-seats', '.x-table'],
  max: 120,
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Cannons here must jump a piece to capture',
  caption: 'A river runs across the middle of the board, and each general has to stay inside their own palace.',
  takes: { a: shot(105, 10, 4, { len: 5 }), b: shot(48, 14, 3), c: shot(34, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Send your horse and chariot forward' },
    { take: 'b', from: 0, to: 'end', cap: 'Fire your cannon over another piece' },
    { take: 'c', from: 0, to: 'end', cap: 'Trap their general in its palace' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ok(ms) && ms[0].i >= 8 && ms[0].i <= 30 && kind(ms[0]) === HORSE && kind(ms[2]) === CHARIOT && dist(ms[2]) >= 3 && !ms.some(took) && ms.reduce((n, m) => n + dist(m), 0)],
      b: [3, (ms) => ok(ms) && ms[0].i >= 10 && kind(ms[2]) === CANNON && took(ms[2]) >= 4 && dist(ms[2]) >= 3 && !took(ms[1]) && !took(ms[0]) && took(ms[2]) * 2 + dist(ms[2]) + (kind(ms[0]) === CANNON ? 5 : 0)],
      end: [3, (ms) => ok(ms) && ms[2].b.end?.why === 'checkmate' && ms[0].i > 16 && !took(ms[1]) && (inCheck(ms[0].b.board, 1) ? 6 : 0) + took(ms[0]) + took(ms[2]) + (kind(ms[2]) === CANNON ? 6 : 0) + (kind(ms[2]) === SOLDIER && crossed(ms[2].mv[1].to, 0) ? 1 : 0) + 1],
    }, 120),
  },
});
