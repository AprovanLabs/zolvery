import { defineSummary } from 'zolvery';
import { totalOf, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  const score = `${totalOf(v.played)} of ${v.goal} points`;
  return {
    note: result
      ? score
      : `Round ${Math.min(v.played.length + 1, v.rounds)} of ${v.rounds} · ${score}`,
  };
});
