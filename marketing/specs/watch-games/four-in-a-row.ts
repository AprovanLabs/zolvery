import { watchVideo, type WatchStep } from 'kit';
import { landing, winningCells } from 'repo/games/four-in-a-row/grid';

/** Columns where `seat` would win with one drop. */
const wins = (cells: number[], seat: number) => [0, 1, 2, 3, 4, 5, 6].filter((col) => {
  const i = landing(cells, col);
  if (i < 0) return false;
  const b = cells.slice(); b[i] = seat;
  return winningCells(b, i).length > 0;
});
const blocks = (e: WatchStep) => wins(e.a.cells, 1).includes(e.move[1]);
const diag = (s: any) => { const d = s.won[1] - s.won[0]; return d !== 1 && d !== 7; };

export default watchVideo({
  hook: 'Turn your watch crown to pick a column',
  caption: 'Aim with the Digital Crown and tap to drop. Line up four across, down, or diagonally.',
  crown: true,
  sound: 'drop',
  takes: { a: { seed: 965, at: 8, n: 6, lead: 0.3, gap: 0.45, wait: 0.7, turn: 0.2, tail: 1.5 } },
  parts: [
    { take: 'a', to: 't2', cap: 'Tap the screen to drop a token' },
    { take: 'a', from: 't2', to: 't4', cap: 'Block their three before they finish' },
    { take: 'a', from: 't4', cap: 'Set up two ways to win at once' },
  ],
  find: {
    best: (g) => g.search(6, (w) => {
      if (!w[5].won || w[0].i < 3 || w[0].i > 9 || !(blocks(w[2]) || blocks(w[3]))) return 0;
      const cols = w.map((e) => e.move[1]);
      const far = cols.filter((c, i) => Math.abs(c - (i ? cols[i - 1] : 3)) >= 2).length;
      if (far < 4 || cols[0] === 3) return 0;
      const fork = wins(w[4].mid.cells, 0).length >= 2;
      return far + (fork ? 4 : 0) + (diag(w[5].b) ? 3 : 0) + (blocks(w[3]) ? 1 : 0) + (9 - w[0].i) / 8;
    }, { seeds: 2000, show: (e) => `${e.move[1]}${blocks(e) ? 'B' : ''}${wins(e.mid.cells, 0).length >= 2 ? 'F' : ''}` }),
  },
});
