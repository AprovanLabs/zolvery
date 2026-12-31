import { defineSummary } from 'zolvery';
import { isHome, ownerOf } from './board';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: Array.from(
    { length: v.seats },
    (_, seat) => v.at.filter((p, i) => ownerOf(v, i) === seat && isHome(v, p)).length,
  ),
  unit: 'marbles home',
  note: result ? undefined : `Deal ${v.deals} · ${v.each} home to win`,
}));
