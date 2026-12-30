import { defineSketch } from 'zolvery/platform';
import { G, type State } from '../../../../../games/reversi/board';

export default defineSketch<State>((s) => ({
  rows: G.rows,
  cols: G.cols,
  look: 'framed',
  accent: 'lilac',
  cells: s.board.map((p, i) => ({
    piece: p ? { seat: p - 1 } : undefined,
    last: s.last?.at === i,
  })),
}));
