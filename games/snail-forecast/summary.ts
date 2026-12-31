import { defineSummary } from 'zolvery';
import { type State, scores } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: scores(s),
  unit: 'points',
  note:
    result || s.races < 2
      ? undefined
      : `Race ${Math.min(s.done.length + 1, s.races)} of ${s.races}`,
}));
