import { defineSummary } from 'zolvery';
import { score, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  const { good, bad } = score(v.rounds);
  const tally = `${good} safe, ${bad} wrecked`;
  if (result) return { note: tally };
  const at = `Crossing ${v.rounds.length}`;
  return { note: good + bad ? `${at} · ${tally}` : at };
});
