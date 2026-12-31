import { defineSummary } from 'zolvery';
import type { State } from './contest';

export default defineSummary<State>((s, { result }) => ({
  scores: s.scores,
  unit: 'points',
  note: result ? undefined : `Round ${s.round + 1} of ${s.courts.length}`,
}));
