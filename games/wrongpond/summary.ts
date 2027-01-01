import { defineSummary } from 'zolvery';
import { scoreOf, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  const score = `${scoreOf(v.rounds)} of ${v.goal} points`;
  return {
    note: result
      ? score
      : `Round ${Math.min(v.rounds.length + 1, v.total)} of ${v.total} · ${score}`,
  };
});
