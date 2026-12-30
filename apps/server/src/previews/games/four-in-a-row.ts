import { defineSketch } from 'zolvery/platform';
import { EMPTY, G, type State } from '../../../../../games/four-in-a-row/grid';

export default defineSketch<State>((s) => ({
  rows: G.rows,
  cols: G.cols,
  look: 'holes',
  accent: 'sand',
  cells: s.cells.map((p, i) => ({
    piece: p === EMPTY ? undefined : { seat: p },
    last: i === s.last,
    won: s.won.includes(i),
  })),
}));
