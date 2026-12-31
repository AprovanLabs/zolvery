import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) =>
  v.solo
    ? null
    : { scores: v.left, unit: 'dice left', note: result ? undefined : `Round ${v.round}` },
);
