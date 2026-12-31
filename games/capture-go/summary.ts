import { defineSummary } from 'zolvery';
import type { State } from './board';

export default defineSummary<State>((s, { result }) => ({
  ...(s.goal > 1 ? { scores: s.taken, unit: 'captured' } : {}),
  note: result ? undefined : `First to capture ${s.goal} wins`,
  board: {
    rows: s.size,
    cols: s.size,
    look: 'framed',
    accent: 'sand',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: p - 1 } : undefined,
      last: i === s.last,
      tint: s.lost.includes(i) ? 'accent' : undefined,
    })),
  },
}));
