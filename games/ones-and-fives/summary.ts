import { defineSummary } from 'zolvery';
import { type State, total } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: s.turns.map(total),
  unit: 'points',
  note: result ? undefined : `Round ${s.round} of ${s.rounds}`,
}));
