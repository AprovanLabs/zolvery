import { video, type Cap } from 'kit';
import { paced, movesOf, tap } from './shared/paced';

const got = (m: any) => m.b.scores[m.seat] - m.a.scores[m.seat];

const GAME = {
  open: { count: 4, settings: { size: '4' }, css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.z-edges'],
  w: (m: any) => (m.seat ? 0.9 : 1),
  act: (c: Cap, m: any) => tap(c, `[data-line="${m.mv[1]}"]`),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'One careless line gives away a row of boxes',
  caption: 'The pencil and paper game for up to four. Close a box and draw again. Every player marks their boxes with a shape.',
  takes: { a: shot(166, 14, 5), b: shot(166, 19, 5), c: shot(166, -5, 5, { tail: 1.8 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Take turns joining two dots' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Close a box and keep drawing' },
    { take: 'c', from: 0, to: 'end', gray: [0.3, 'end-1.1'], cap: 'Your shape marks each box you win' },
  ],
  find: {
    best: (s) => search(s, {
      b: [[4, 5, 6], (ms, r) => {
        const n = ms.length;
        if (r.match.result?.winners?.[0] !== 0 || r.match.result.winners.length > 1 || ms[0].i < 12 || ms[0].seat === 0 || got(ms[0])) return 0;
        if (!ms.slice(1).every((m) => m.seat === 0 && got(m))) return 0;
        const pre = movesOf(r, ms[0].i - 5, 5);
        if (pre.filter((m) => got(m)).length > 1 || r.log.length - ms[0].i < n + 5) return 0;
        const fin = movesOf(r, r.log.length - 5, 5), end = r.match.state.scores;
        if (!fin.slice(3).every((m) => m.seat === 0 && got(m))) return 0;
        return n + Math.min(...end) * 3 + end.filter((x: number) => x > 0).length * 4;
      }],
    }, 300),
  },
});
