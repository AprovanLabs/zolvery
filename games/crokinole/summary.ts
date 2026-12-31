import { defineSummary } from 'zolvery';
import { type State, teamOf } from './board';

export default defineSummary<State>((s, { result }) => ({
  scores: s.left.map((_, i) => s.scores[teamOf(s.seats, i)]),
  unit: 'points',
  note: result ? undefined : `Round ${s.round} · First to ${s.goal}`,
}));
