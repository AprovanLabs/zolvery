import { defineSummary } from 'zolvery';
import { HANDS, type View } from './table';

export default defineSummary<View>((v, { result }) => ({
  scores: v.players.map((p) => p.points + (v.phase === 'over' ? 0 : (p.stake ?? 0))),
  unit: 'points',
  note: result ? undefined : `Hand ${v.hand} of ${HANDS}`,
}));
