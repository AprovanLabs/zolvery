import { defineSummary } from 'zolvery';
import { JAMS, ROUNDS, score, tableFor, type View } from './rules';

export default defineSummary<View>((v) => {
  const { boats, jams } = score(v.rounds);
  const tally = `${boats}/${tableFor(v.seats).goal} boats · ${jams}/${JAMS} jams`;
  if (v.phase === 'over') return { note: tally };
  if (v.tried) return { note: `Final vote · ${tally}` };
  return { note: `Round ${v.rounds.length}/${ROUNDS} · ${tally}` };
});
