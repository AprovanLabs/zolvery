import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => {
  if (!v.target)
    return result
      ? { scores: v.scores, unit: 'points' }
      : { note: `One hand · ${v.stock} cards in the stock` };
  return {
    scores: v.scores,
    unit: 'points',
    note: result ? undefined : `Hand ${v.hand + 1} · First to ${v.target}`,
  };
});
