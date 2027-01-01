import { widgetVideo, type MiniStep } from 'kit';
import { landing, winningCells } from 'repo/games/four-in-a-row/grid';

/** Columns where `seat` would win with one drop. */
const wins = (cells: number[], seat: number) => [0, 1, 2, 3, 4, 5, 6].filter((col) => {
  const i = landing(cells, col);
  if (i < 0) return false;
  const b = cells.slice(); b[i] = seat;
  return winningCells(b, i).length > 0;
});
const blocks = (e: MiniStep) => wins(e.a.cells, 1).includes(e.move[1]);
const diag = (s: any) => { const d = s.won[1] - s.won[0]; return d !== 1 && d !== 7; };

export default widgetVideo({
  concept: 'wrist',
  hook: 'One match on your phone and your watch',
  caption: 'Drop a token on your home screen, take your next turn on your Apple Watch, and finish the same game on your phone.',
  caps: ['Drop a token on your home screen', 'Block their three from your watch', 'Win it back on your phone'],
  seed: 1813,
  level: 'medium',
  sound: 'drop',
  find: {
    best: (g) => g.search(3, ([a, b, c]) => (c.won && a.i >= 6 && a.i <= 10 && blocks(b) && !blocks(a) && Math.abs(b.move[1] - 3) >= 1 ? 1 + a.i / 4 + (diag(c.b) ? 3 : 0) + (wins(b.mid.cells, 0).length >= 2 ? 2 : 0) : 0), { seeds: 3000 }),
  },
});
