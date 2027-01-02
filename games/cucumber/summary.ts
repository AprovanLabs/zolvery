import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result ? 'Lowest score wins' : `Round ${v.round + 1}/${v.length} · Lowest wins`,
}));
