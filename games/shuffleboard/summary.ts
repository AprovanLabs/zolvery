import { defineSummary } from 'zolvery';
import type { State } from './table';

export default defineSummary<State>((s, { result }) => ({
  scores: s.scores,
  unit: 'points',
  note: result ? undefined : `Round ${s.round} · First to ${s.goal}`,
}));
