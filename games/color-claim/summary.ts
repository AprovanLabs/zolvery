import { defineSummary } from 'zolvery';
import { GOAL, SIZE, type State } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: s.counts,
  unit: 'tiles',
  note: result ? undefined : `First to ${GOAL} tiles`,
  board: {
    rows: SIZE,
    cols: SIZE,
    look: 'framed',
    accent: 'stone',
    cells: s.owner.map((o) => (o < 0 ? null : { tint: o, piece: { seat: o, shape: 'square' } })),
  },
}));
