import { defineSummary } from 'zolvery';
import { count, G, type State } from './board';

export default defineSummary<State>((s) => ({
  scores: [count(s.board, 0), count(s.board, 1)],
  unit: 'stones',
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'framed',
    accent: 'stone',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: p - 1 } : undefined,
      last: s.last?.to === i,
    })),
  },
}));
