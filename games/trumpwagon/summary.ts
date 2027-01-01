import { defineSummary } from 'zolvery';
import { HAND, totals, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  const trick = `Trick ${Math.min(HAND, v.done.length + 1)} of ${HAND}`;
  return {
    scores: totals(v),
    unit: 'points',
    note: result ? undefined : v.length > 1 ? `Hand ${v.hand + 1} of ${v.length}` : trick,
  };
});
