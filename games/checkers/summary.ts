import { defineSummary } from 'zolvery';
import { count, G, isKing, owner, type State } from './board';

export default defineSummary<State>((s) => ({
  scores: [count(s.board, 0), count(s.board, 1)],
  unit: 'pieces',
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'checkered',
    accent: 'stone',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: owner(p), crowned: isKing(p) } : undefined,
      last: s.last.length > 0 && s.last.at(-1) === i,
    })),
  },
}));
