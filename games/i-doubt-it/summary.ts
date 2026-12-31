import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.left,
  unit: 'cards left',
  note: result ? undefined : `${v.pile} in the pile`,
}));
