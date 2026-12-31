import { defineSummary } from 'zolvery';
import { ROUNDS, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.flyers.map((f) => f.kites),
  unit: 'kites left',
  note: result ? undefined : `Round ${v.round} of ${ROUNDS}`,
}));
