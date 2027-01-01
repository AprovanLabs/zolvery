import { video, type Cap } from 'kit';
import { paced, tap } from './shared/paced';
import { landing, winningCells } from 'repo/games/four-in-a-row/grid';

/** Columns where `seat` would win with one drop. */
const wins = (cells: number[], seat: number) => [0, 1, 2, 3, 4, 5, 6].filter((col) => {
  const i = landing(cells, col);
  if (i < 0) return false;
  const b = cells.slice(); b[i] = seat;
  return winningCells(b, i).length > 0;
});
const blocks = (m: any) => wins(m.a.cells, 1 - m.seat).includes(m.mv[1]);
const diag = (s: any) => { const d = s.won[1] - s.won[0]; return d !== 1 && d !== 7; };

const GAME = {
  open: { level: 'medium', h: 600, css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.f-grid'],
  act: (c: Cap, m: any) => tap(c, m.b.last),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Make two threats with a single drop',
  caption: 'Drop tokens into the grid and line up four across, down, or diagonally.',
  takes: { a: shot(160, -11, 4), b: shot(160, -7, 4), c: shot(160, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Tokens drop to the lowest open spot' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Block their three before they finish' },
    { take: 'c', from: 0, to: 'end', cut: false, cap: 'They can only block one of your threats' },
  ],
  find: {
    best: (s) => search(s, {
      end: [11, (ms) => {
        if (ms[0].seat !== 0 || ms[0].i < 4 || ms.slice(0, 4).some(blocks)) return 0;
        const mid = ms.slice(4, 8).filter((m) => m.seat === 0 && blocks(m)).length;
        const t = wins(ms[8].b.cells, 0);
        if (!mid || t.length < 2 || !t.includes(ms[9].mv[1]) || wins(ms[8].a.cells, 0).length) return 0;
        return mid * 3 + (diag(ms[10].b) ? 4 : 0) + Math.min(ms[0].i, 16) / 4;
      }],
    }, 400),
  },
});
