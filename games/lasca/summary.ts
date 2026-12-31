import { defineSummary } from 'zolvery';
import { G, isOfficer, type State, side, tally, top } from './board';

export default defineSummary<State>((s) => ({
  scores: [tally(s.board, 0).free, tally(s.board, 1).free],
  unit: 'free pieces',
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'checkered',
    accent: 'stone',
    cells: s.board.map((col, i) => ({
      piece: col.length ? { seat: side(col), crowned: isOfficer(top(col)) } : undefined,
      last: s.last.length > 0 && s.last[s.last.length - 1] === i,
    })),
  },
}));
