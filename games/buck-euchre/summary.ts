import { defineSummary } from 'zolvery';
import type { View } from './table';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result ? 'Lowest score wins' : `Hand ${v.hand} · Lowest wins`,
}));
