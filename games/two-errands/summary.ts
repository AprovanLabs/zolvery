import { defineSummary } from 'zolvery';
import { ROUNDS, type State, scores } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: scores(s),
  unit: 'points',
  note: result ? undefined : `Round ${Math.min(s.round + 1, ROUNDS)} of ${ROUNDS}`,
}));
