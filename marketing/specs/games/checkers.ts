import { video, type Cap } from 'kit';
import { paced, movesOf, tap, press } from './shared/paced';
import { count, crowns } from 'repo/games/checkers/board';

const took = (m: any) => count(m.a.board, 1 - m.seat) - count(m.b.board, 1 - m.seat);
const crowned = (m: any) => crowns(m.a.board[m.mv[1][0]], m.mv[1].at(-1));

const GAME = {
  open: { css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.c-board'],
  max: 160,
  w: (m: any) => (m.seat ? 0.8 : 1.3 + took(m) * 0.8),
  async act(c: Cap, m: any) {
    const p: number[] = m.mv[1];
    await press(c, p[0], 0.4);
    for (const q of p.slice(1, -1)) await press(c, q, 0.35);
    await tap(c, p.at(-1));
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Give up one piece and take three back',
  caption: 'Classic checkers. Jumps are forced, so one loose piece can set up a long chain.',
  takes: { a: shot(129, 12, 3), b: shot(129, 15, 2, { lead: 0.5 }), c: shot(71, -3, 3, { len: 5.6 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Leave one piece where they can jump it' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'They have to jump, and so do you' },
    { take: 'c', from: 0, to: 'end', cap: 'Take their last piece to win' },
  ],
  find: {
    best: (s) => search(s, {
      b: [3, (ms, r) => ms[0].i >= 12 && !movesOf(r, ms[0].i - 3, 3).some(took) && ms[0].seat === 1 && took(ms[0]) === 1 && took(ms[1]) === 3 && !took(ms[2]) && count(ms[0].a.board, 0) + count(ms[0].a.board, 1)],
      end: [3, (ms) => ms[0].seat === 0 && ms[2].seat === 0 && took(ms[2]) && !count(ms[2].b.board, 1) && took(ms[0]) * 3 + took(ms[2]) * 2 + count(ms[0].a.board, 0) / 2],
    }, 200),
  },
});
