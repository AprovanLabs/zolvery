import { defineSummary } from 'zolvery';
import type { State } from './words';

export default defineSummary<State>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result ? undefined : `Round ${v.round + 1} of ${v.sets.length}`,
}));
