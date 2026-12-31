import { defineSummary } from 'zolvery';
import { score, type View } from './rules';

export default defineSummary<View>((v) => {
  const { good, bad } = score(v, v.seats.length);
  return { note: `${good} filled · ${bad} soured` };
});
