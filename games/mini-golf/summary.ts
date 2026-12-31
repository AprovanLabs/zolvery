import { defineSummary } from 'zolvery';
import { type State, totals } from './round';

export default defineSummary<State>((v, { result }) => ({
  scores: totals(v),
  unit: 'strokes',
  note: result ? 'Fewest strokes wins' : `Hole ${v.at + 1} of ${v.holes.length}`,
}));
