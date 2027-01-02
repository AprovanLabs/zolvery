import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result ? undefined : `Round ${v.rounds.length + 1} of ${v.length}, total ${v.total}`,
}));
