import { defineSummary } from 'zolvery';
import { type State, TRICKS, totals } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: totals(s),
  unit: 'points',
  note: result
    ? undefined
    : s.length > 1
      ? `Round ${s.round + 1} of ${s.length}`
      : `Trick ${s.done.length + 1} of ${TRICKS}`,
}));
