import { defineSummary } from 'zolvery';
import { count, G, isPoint, type State } from './board';

export default defineSummary<State>((s) => ({
  scores: [0, 1].map((seat) => count(s.board, seat) + s.hand[seat]),
  unit: 'pieces',
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'holes',
    accent: 'sand',
    cells: s.board.map((p, i) =>
      isPoint(i)
        ? { piece: p ? { seat: p - 1 } : undefined, last: s.last?.to === i }
        : { off: true },
    ),
  },
}));
