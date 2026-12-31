import { defineSummary } from 'zolvery';
import { type State, seatOf } from './board';

export default defineSummary<State>((s) => ({
  note: s.swap ? 'Choosing colors' : undefined,
  board: {
    rows: s.size,
    cols: s.size,
    look: 'framed',
    accent: 'sand',
    cells: s.board.map((p, i) => ({
      piece: !p
        ? undefined
        : s.swap
          ? { tone: p === 1 ? 'dark' : 'light' }
          : { seat: seatOf(s, p) },
      last: s.moves > 0 && i === s.last,
      won: s.line.includes(i),
    })),
  },
}));
