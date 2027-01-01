import { defineSummary } from 'zolvery';
import type { State } from './match';

export default defineSummary<State>((s, { result }) => ({
  scores: s.scores,
  unit: 'points',
  note: result ? undefined : `Ball ${Math.min(s.balls, s.rolls[s.turn].length + 1)} of ${s.balls}`,
}));
