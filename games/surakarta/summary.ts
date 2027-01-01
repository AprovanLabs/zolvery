import { defineSummary } from 'zolvery';
import type { State } from './board';

export default defineSummary<State>((s, { result }) => ({
  scores: s.taken,
  unit: 'captured',
  note: result ? undefined : `First to capture ${s.goal}`,
  board: {
    rows: 6,
    cols: 6,
    look: 'framed',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: p - 1 } : undefined,
      last: s.last?.to === i,
    })),
  },
}));
