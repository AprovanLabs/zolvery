import { defineSummary } from 'zolvery';
import type { State } from './board';

export default defineSummary<State>((s) => ({
  scores: [1, 2].map((p) => s.board.filter((x) => x === p).length),
  unit: 'pieces',
  board: {
    rows: s.board.length / s.cols,
    cols: s.cols,
    look: 'framed',
    accent: 'sand',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: p - 1 } : undefined,
      last: s.path.length > 0 && s.path[s.path.length - 1] === i,
    })),
  },
}));
