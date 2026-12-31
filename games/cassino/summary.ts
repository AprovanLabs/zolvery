import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  ...(v.target || v.tally
    ? { scores: v.scores, unit: 'points' }
    : { scores: v.taken.map((t) => t.length), unit: 'cards taken' }),
  note: result || !v.target ? undefined : `First to ${v.target}`,
}));
