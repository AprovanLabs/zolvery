import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores.map((n, i) => n + (v.phase === 'scored' ? 0 : v.taken[i])),
  unit: 'points',
  note: result
    ? 'Lowest score wins'
    : v.target
      ? `Hand ${v.hand + 1} · Lowest wins`
      : 'Lowest score wins',
}));
