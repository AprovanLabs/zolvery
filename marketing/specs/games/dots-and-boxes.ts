import { video, type Cap } from 'kit';
import { paced, movesOf, tap } from './shared/paced';

const got = (m: any) => m.b.scores[m.seat] - m.a.scores[m.seat];

const GAME = {
  open: { settings: { size: '4' }, css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.z-edges'],
  w: (m: any) => (m.seat ? 0.9 : 1),
  act: (c: Cap, m: any) => tap(c, `[data-line="${m.mv[1]}"]`),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'One careless line gives away a row of boxes',
  caption: 'The pencil and paper game, for two to four players. Close a box and you draw again.',
  takes: { a: shot(23, 16, 5), b: shot(23, 21, 6), c: shot(23, -5, 5) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Take turns joining two dots' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Close a box and keep drawing' },
    { take: 'c', from: 0, to: 'end', cap: 'Whoever closes the most boxes wins' },
  ],
  find: {
    best: (s) => search(s, {
      b: [6, (ms, r) => {
        if (r.match.result?.winners?.[0] !== 0 || ms[0].i < 16 || ms[0].seat !== 1 || got(ms[0])) return 0;
        if (!ms.slice(1).every((m) => m.seat === 0 && got(m))) return 0;
        const pre = movesOf(r, ms[0].i - 5, 5);
        if (pre[0].seat !== 0 || pre.some(got) || r.log.length - ms[0].i < 11) return 0;
        const fin = movesOf(r, r.log.length - 5, 5);
        if (!fin.slice(1).every((m) => m.seat === 0 && got(m))) return 0;
        return 1 + r.match.state.scores[1] + (fin[0].a.scores[0] <= fin[0].a.scores[1] ? 6 : 0);
      }],
    }, 150),
  },
});
