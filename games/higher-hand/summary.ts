import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => {
  if (v.rounds === 1)
    return result ? { scores: v.scores, unit: 'points' } : { scores: v.left, unit: 'cards left' };
  return {
    scores: v.scores,
    unit: 'points',
    note: result ? undefined : `Hand ${v.hand + 1} of ${v.rounds}`,
  };
});
