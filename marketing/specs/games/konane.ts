import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';
import { jumps } from 'repo/games/konane/board';

const took = (m: any) => m.b.last?.taken.length ?? 0;
const left = (s: any, seat: number) => jumps(s.board, seat).length;

const GAME = {
  open: { css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Every move in this Hawaiian game is a jump',
  caption: 'The board starts full in this traditional game, and the last player able to jump wins.',
  takes: { a: shot(10, 18, 4, { len: 5 }), b: shot(9, 24, 3), c: shot(100, -3, 3, { len: 5 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Hop over a stone to take it' },
    { take: 'b', from: 0, to: 'end', cap: 'Keep jumping in a straight line' },
    { take: 'c', from: 0, to: 'end', cap: 'Leave them with no jumps and you win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && ms[0].i >= 10 && ms[0].i <= 18 && ms.every((m) => took(m) === 1) && new Set(ms.map((m) => m.mv[1].to - m.mv[1].from)).size * 5 + ms[0].i / 10],
      b: [3, (ms) => ms[0].seat === 0 && took(ms[2]) >= 2 && took(ms[1]) === 1 && took(ms[2]) * 5 + took(ms[0]) * 2],
      end: [3, (ms) => ms[2].seat === 0 && left(ms[2].a, 1) >= 1 && left(ms[2].a, 1) * 3 + took(ms[2]) * 2 + took(ms[0])],
    }, 100),
  },
});
