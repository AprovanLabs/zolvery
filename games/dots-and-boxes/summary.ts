import { defineSummary } from 'zolvery';
import type { State } from './board';

export default defineSummary<State>((s, { result }) => ({
  scores: s.scores,
  unit: 'boxes',
  note: result ? undefined : `${s.lines.length - s.order.length} lines left`,
  board: {
    rows: s.size,
    cols: s.size,
    accent: 'stone',
    cells: s.boxes.map((b) => (b ? { tint: b - 1, piece: { seat: b - 1 } } : null)),
  },
}));
