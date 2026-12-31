import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores.map((n, i) => n + (v.over ? 0 : v.taken[i])),
  unit: 'points',
  note: result || v.length < 2 ? undefined : `Hand ${v.hand + 1} of ${v.length}`,
}));
