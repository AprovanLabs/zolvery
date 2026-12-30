import { defineSketch } from 'zolvery/platform';
import { G, isKing, owner, type State } from '../../../../../games/checkers/board';

export default defineSketch<State>((s) => ({
  rows: G.rows,
  cols: G.cols,
  look: 'checkered',
  accent: 'stone',
  cells: s.board.map((p, i) => ({
    piece: p ? { seat: owner(p), crowned: isKing(p) } : undefined,
    last: s.last.length > 0 && s.last.at(-1) === i,
  })),
}));
