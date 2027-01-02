import { defineSummary, suitName } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.left,
  unit: 'cards left',
  note: result ? undefined : `Trumps: ${suitName(v.trump)}`,
}));
