import { defineSummary } from 'zolvery';
import { chances, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  if (result) return {};
  const odds = chances(v.river)[v.at];
  const where = !v.legs.length
    ? 'Setting off'
    : odds > 0.75
      ? 'Nearing home'
      : odds < 0.4
        ? 'Nearing the cove'
        : 'Midstream';
  return { note: where };
});
