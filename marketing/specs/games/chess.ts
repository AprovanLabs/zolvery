import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';

/** Morphy against the Duke of Brunswick and Count Isouard, Paris, 1858. */
const OPERA = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8'.split(' ');
const cell = (sq: string) => (8 - +sq[1]) * 8 + 'abcdefgh'.indexOf(sq[0]);

const GAME = {
  open: { settings: { color: 'white' }, css: '.z-controls{display:none!important}' },
  crop: ['.z-seats', '.c-table'],
  choose: (_m: any, _seat: number, i: number) => ['move', OPERA[i]],
  act: (c: Cap, m: any) => pick(c, cell(m.mv[1].slice(0, 2)), cell(m.mv[1].slice(2, 4)), 0.35),
};
const { match, shot } = paced(GAME as any);

export default video({
  hook: 'Give away your queen to checkmate',
  caption: 'The finish of a game Paul Morphy played at the Paris opera in 1858.',
  takes: { a: shot(1, 22, 4, { len: 5.2 }), b: shot(1, 26, 4, { len: 5.2 }), c: shot(1, -3, 3, { len: 5 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Castle to bring a rook into the attack' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Put your other rook on that file' },
    { take: 'c', from: 0, to: 'end', cut: false, cap: 'Lure the knight off and mate with a rook' },
  ],
  find: {
    check: async (s) => { const r = await match(s, 1); console.log(r.log.length, JSON.stringify(r.match.result), r.match.state.end); },
  },
});
