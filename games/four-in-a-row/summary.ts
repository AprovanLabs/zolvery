import { defineSummary, defineWidget } from 'zolvery';
import { EMPTY, G, landing, type State } from './grid';

export default defineSummary<State>((s) => ({
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'holes',
    cells: s.cells.map((p, i) => ({
      piece: p === EMPTY ? undefined : { seat: p },
      last: i === s.last,
      won: s.won.includes(i),
    })),
  },
}));

export const widget = defineWidget<State>({
  watch: 3,
  order: 3,
  view: (s) => ({
    sides: [{ seat: 0 }, { seat: 1 }],
    // Every cell of a column drops there.
    moves: G.cells.flatMap((to) => {
      const col = G.col(to);
      return landing(s.cells, col) < 0 ? [] : [{ to, move: ['drop', col], unmarked: true }];
    }),
  }),
});
