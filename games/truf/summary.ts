import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result
    ? undefined
    : `Hand ${v.hand} of ${v.length}${v.mode === 'chase' ? ' · Chase tricks' : v.mode ? ' · Dodge tricks' : ''}`,
}));
