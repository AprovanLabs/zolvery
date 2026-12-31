import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  ...(v.length > 1 || v.phase === 'over'
    ? { scores: v.scores, unit: 'points' }
    : { scores: v.melds.map((m) => m.length), unit: 'sets shown' }),
  note: result
    ? undefined
    : v.length > 1
      ? `Hand ${v.hand + 1} of ${v.length}`
      : `${v.left} tiles left`,
}));
