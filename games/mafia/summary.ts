import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  note: result
    ? undefined
    : `${v.phase === 'night' ? 'Night' : 'Day'} ${v.day} · ${v.seats.filter((s) => !s.out).length} still in`,
}));
