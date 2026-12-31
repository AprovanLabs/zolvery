import { defineSummary } from 'zolvery';
import { points, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.tally ? v.tally.map((t) => t.total) : v.melds.map(points),
  unit: 'points',
  note: result ? undefined : `${v.pile.length} in the pile · ${v.stock} in the deck`,
}));
