import { defineSummary } from 'zolvery';
import { ROUNDS, roundOf, scores, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: scores(v.fought),
  unit: 'points',
  note: result
    ? undefined
    : v.started
      ? `Round ${Math.min(roundOf(v.fought.length) + 1, ROUNDS)} of ${ROUNDS}`
      : 'Planning lineups',
}));
