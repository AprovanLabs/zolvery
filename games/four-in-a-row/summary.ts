import { defineSummary } from 'zolvery';
import { EMPTY, G, type State } from './grid';

export default defineSummary<State>((s) => ({
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'holes',
    accent: 'sand',
    cells: s.cells.map((p, i) => ({
      piece: p === EMPTY ? undefined : { seat: p },
      last: i === s.last,
      won: s.won.includes(i),
    })),
  },
}));
