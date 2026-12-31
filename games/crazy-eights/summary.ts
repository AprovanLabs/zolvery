import { defineSummary } from 'zolvery';
import type { View } from './table';

export default defineSummary<View>((v, { result }) => ({
  ...(v.target ? { scores: v.scores, unit: 'points' } : { scores: v.left, unit: 'cards left' }),
  note: result || !v.target ? undefined : `First to ${v.target}`,
}));
