import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  note: result
    ? undefined
    : v.phase === 'reveal'
      ? `Revealing chain ${v.at + 1} of ${v.ready.length}`
      : `Round ${v.round + 1} of ${v.rounds}`,
}));
