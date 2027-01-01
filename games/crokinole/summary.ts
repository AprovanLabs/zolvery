import { defineSummary, teamOf } from 'zolvery';
import type { State } from './board';

export default defineSummary<State>((s, { result }) => ({
  scores: s.left.map((_, i) => s.scores[teamOf(i)]),
  unit: 'points',
  note: result ? undefined : `Round ${s.round} · First to ${s.goal}`,
}));
