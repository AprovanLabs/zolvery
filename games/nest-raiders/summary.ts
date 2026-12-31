import { defineSummary } from 'zolvery';
import { ROUNDS, roundOf, scores, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: scores(v.nests),
  unit: 'points',
  note: result ? undefined : `Round ${roundOf(v)} of ${ROUNDS}`,
}));
