import { defineSummary } from 'zolvery';
import { ROUNDS, scores, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: scores(v.rounds),
  unit: 'points',
  note: result ? undefined : `Round ${Math.min(v.rounds.length + 1, ROUNDS)} of ${ROUNDS}`,
}));
