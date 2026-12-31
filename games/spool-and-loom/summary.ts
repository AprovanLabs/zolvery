import { defineSummary } from 'zolvery';
import { ROUNDS, roundOf, scores, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: scores(v.kept),
  unit: 'points',
  note: result ? undefined : `Round ${roundOf(v.kept[0].length) + 1} of ${ROUNDS}`,
}));
