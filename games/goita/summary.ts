import { defineSummary } from 'zolvery';
import { SEATS, side, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: SEATS.map((i) => v.scores[side(i)]),
  unit: 'points',
  note: result ? undefined : `Hand ${v.hand}${v.target ? ` · To ${v.target}` : ''}`,
}));
