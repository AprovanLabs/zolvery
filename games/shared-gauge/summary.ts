import { defineSummary } from 'zolvery';
import { ROUNDS, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  note: result
    ? `Gauge ended at ${v.gauge}`
    : `Round ${v.rounds.length} of ${ROUNDS} · Gauge ${v.gauge}`,
}));
