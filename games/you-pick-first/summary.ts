import { defineSummary } from 'zolvery';
import { over, ROUNDS, type State, scores } from './rules';

export default defineSummary<State>((s) => ({
  scores: scores(s),
  unit: 'points',
  note: over(s) ? `All ${ROUNDS} splits played` : `Split ${s.round + 1} of ${ROUNDS}`,
}));
