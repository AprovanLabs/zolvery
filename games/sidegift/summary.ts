import { defineSummary } from 'zolvery';
import { bankedFor, over, points, ROUNDS, type State, totals } from './rules';

export default defineSummary<State>((v, { result }) => ({
  scores: totals(v).map((t, i) => bankedFor(v, i) + (over(v) ? 0 : points(t))),
  unit: 'points',
  note: result ? undefined : `Round ${v.round + 1} of ${ROUNDS}`,
}));
