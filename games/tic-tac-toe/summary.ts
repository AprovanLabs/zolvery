import { defineSummary, defineWidget } from 'zolvery';

const SIDES = [
  { seat: 0, shape: 'cross' },
  { seat: 1, shape: 'ring' },
] as const;

export default defineSummary<{ cells: (number | null)[]; line: number[] | null }>((s) => ({
  board: {
    rows: 3,
    cols: 3,
    cells: s.cells.map((p, i) => ({
      piece: p === null ? undefined : SIDES[p],
      won: !!s.line?.includes(i),
    })),
  },
}));

export const widget = defineWidget<{ cells: (number | null)[] }>({
  watch: 2,
  view: (s) => ({
    sides: [...SIDES],
    moves: s.cells.flatMap((p, to) =>
      p === null ? [{ to, move: ['mark', to], unmarked: true }] : [],
    ),
  }),
});
