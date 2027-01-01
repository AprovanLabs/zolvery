import { defineSummary } from 'zolvery';
import { frameOf, type State, totals } from './match';

export default defineSummary<State>((s, { result }) => ({
  scores: totals(s),
  unit: 'pins',
  note: result ? undefined : `Frame ${Math.min(s.frames, frameOf(s, s.turn) + 1)} of ${s.frames}`,
}));
