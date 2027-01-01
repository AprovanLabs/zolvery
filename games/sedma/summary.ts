import { defineSummary, teamOf } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  scores: v.left.map((_, i) => (v.goal === 1 ? v.taken : v.scores)[teamOf(i)]),
  unit: 'points',
  note: result ? undefined : v.goal === 1 ? '50 wins' : `Hand ${v.hand + 1} · To ${v.goal}`,
}));
