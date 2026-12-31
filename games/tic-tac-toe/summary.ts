import { defineSummary } from 'zolvery';

export default defineSummary<{ cells: (number | null)[]; line: number[] | null }>((s) => ({
  board: {
    rows: 3,
    cols: 3,
    accent: 'sky',
    cells: s.cells.map((p, i) => ({
      piece: p === null ? undefined : { seat: p, shape: p === 0 ? 'cross' : 'ring' },
      won: !!s.line?.includes(i),
    })),
  },
}));
