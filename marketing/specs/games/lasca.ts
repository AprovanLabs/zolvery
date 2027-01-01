import { video, type Cap } from 'kit';
import { paced, tap, press } from './shared/paced';

const GAME = {
  open: { css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.l-board'],
  max: 120,
  w: (m: any) => (m.seat ? 0.8 : 1.3 + m.b.took * 0.7),
  async act(c: Cap, m: any) {
    const p: number[] = m.mv[1];
    await press(c, p[0], 0.4);
    for (const q of p.slice(1, -1)) await press(c, q, 0.35);
    await tap(c, p.at(-1));
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Jump a stack to free the prisoners under it',
  caption: 'Emanuel Lasker created Lasca in 1911. Captured pieces stay on the board, stacked under whoever took them.',
  takes: { a: shot(10, 8, 3), b: shot(64, 27, 3, { w: (m) => (m.seat ? 0.9 : 1.8) }), c: shot(9, -3, 3, { len: 5 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Pieces you capture go under yours' },
    { take: 'b', from: 0, to: 'end', cap: 'Take the top piece to free your own' },
    { take: 'c', from: 0, to: 'end', cap: 'Leave them without a move to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ms[0].seat === 0 && ms[0].i >= 4 && ms[0].i <= 16 && ms[0].b.took >= 1 && ms[2].b.took >= 1 && ms.every((m) => !m.b.freed && !m.b.promoted) && ms[0].b.took * 3 + ms[2].b.took * 3 + ms[1].b.took],
      b: [3, (ms) => ms[0].seat === 1 && ms[0].b.took >= 1 && ms[1].b.freed >= 1 && ms[1].b.took === 1 && ms[0].b.took === 1 && !ms[2].b.took && (ms[1].mv[1][0] + ms[1].mv[1][1]) / 2 === ms[0].mv[1][1] && ms[1].b.freed * 2 - ms[0].i / 20],
      end: [3, (ms) => ms[2].seat === 0 && ms[2].b.over === 'win' && ms[2].b.took >= 1 && ms[2].b.took * 3 + ms[0].b.took * 2 + ms[2].b.freed * 2],
    }, 150),
  },
});
