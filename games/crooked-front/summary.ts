import { defineSummary } from 'zolvery';
import { tableFor, taken, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  if (result) return {};
  const n = taken(v.land);
  const held = `${n} ${n === 1 ? 'field' : 'fields'} taken`;
  const left = tableFor(v.seats).turns - v.assaults.length;
  const war = v.phase === 'lead' || v.phase === 'join';
  return {
    note: `${held} · ${war ? `${left} ${left === 1 ? 'assault' : 'assaults'} left` : 'Final vote'}`,
  };
});
