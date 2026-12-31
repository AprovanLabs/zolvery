import { defineSummary } from 'zolvery';
import type { State } from './leg';

export default defineSummary<State>((v, { result }) => ({
  scores: v.scores,
  unit: 'points left',
  note: result ? undefined : `Round ${v.round}`,
}));
