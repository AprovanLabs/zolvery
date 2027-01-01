import { defineSummary } from 'zolvery';
import { HOURS, hourOf, picking, type State } from './rules';

export default defineSummary<State>((s, { result }) => {
  const melted = `${Math.min(s.melted, s.goal)} of ${s.goal} frost melted`;
  if (result) return { note: melted };
  if (picking(s) >= 0) return { note: 'Choosing keepers' };
  return { note: `Hour ${hourOf(s) + 1} of ${HOURS} · ${melted}` };
});
