import { defineSummary, defineWidget } from 'zolvery';

export default defineSummary<{ cells: (number | null)[]; line: number[] | null }>((s) => ({
  board: {
    rows: 3,
    cols: 3,
    cells: s.cells.map((p, i) => ({
      piece: p === null ? undefined : { seat: p, shape: p === 0 ? 'cross' : 'ring' },
      won: !!s.line?.includes(i),
    })),
  },
}));

export const widget = defineWidget<{ cells: (number | null)[] }>({
  view: (s) => ({
    moves: s.cells.flatMap((p, to) =>
      p === null ? [{ to, move: ['mark', to], unmarked: true }] : [],
    ),
  }),
});
