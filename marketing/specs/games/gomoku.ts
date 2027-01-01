import { video, type Cap } from 'kit';
import { paced, tap } from './shared/paced';

const N = 13, D = [[0, 1], [1, 0], [1, 1], [1, -1]];
const get = (b: number[], r: number, c: number) => (r < 0 || c < 0 || r >= N || c >= N ? -1 : b[r * N + c]);
/** Longest run through `i` for color `k`, and how many of its ends are open. */
function runs(b: number[], i: number, k: number) {
  const r = (i / N) | 0, c = i % N;
  return D.map(([dr, dc]) => {
    let n = 1, open = 0;
    for (const s of [1, -1]) {
      let j = 1;
      while (get(b, r + dr * s * j, c + dc * s * j) === k) { n++; j++; }
      if (get(b, r + dr * s * j, c + dc * s * j) === 0) open++;
    }
    return { n, open };
  });
}
const col = (m: any) => m.b.board[m.mv[1]];
const four = (m: any) => runs(m.b.board, m.mv[1], col(m)).some((x) => x.n === 4 && x.open > 0);
const forced = (m: any) => runs(m.a.board, m.mv[1], 3 - col(m)).some((x) => x.n >= 5);
const threes = (m: any) => runs(m.b.board, m.mv[1], col(m)).filter((x) => x.n === 3 && x.open === 2).length;

const GAME = {
  open: { level: 'medium', css: '.g-foot{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  max: 80,
  act: (c: Cap, m: any) => tap(c, m.mv[1]),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Force every reply on the way to five in a row',
  caption: 'Place stones where the lines cross and be first to make an unbroken line of five.',
  takes: { a: shot(250, -11, 4), b: shot(250, -7, 4), c: shot(250, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Build lines of three open at both ends' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Make four and force them to block' },
    { take: 'c', from: 0, to: 'end', cut: false, cap: 'Five in a row wins the game' },
  ],
  find: {
    best: (s) => search(s, {
      end: [11, (ms) => {
        if (ms[0].seat !== 0 || ms[0].i < 4 || ms[0].a.black !== 0 || ms.some((m) => m.mv[0] !== 'place')) return 0;
        if (![4, 6].every((k) => four(ms[k]) && forced(ms[k + 1]))) return 0;
        if (forced(ms[0]) || forced(ms[2])) return 0;
        return 1 + threes(ms[0]) + threes(ms[2]) + (forced(ms[9]) ? 2 : 0) + Math.min(ms[0].i, 20) / 10;
      }],
    }, 400),
  },
});
