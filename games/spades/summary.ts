import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: [0, 1, 0, 1].map((t) => v.scores[t]),
  unit: 'points',
  note: result ? undefined : `Hand ${v.hand}${v.target ? ` · To ${v.target}` : ''}`,
}));
