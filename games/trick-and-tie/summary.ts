import { defineSummary } from 'zolvery';
import { GOAL, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result
    ? undefined
    : v.dare !== null && !v.over
      ? 'A dare for the game'
      : `Hand ${v.hand + 1} · To ${GOAL}`,
}));
