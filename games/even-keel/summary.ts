import { defineSummary } from 'zolvery';
import { GOAL, tally, type View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  note: result
    ? undefined
    : v.phase === 'play'
      ? `${tally(v.done).steady} of ${GOAL} steady tricks`
      : 'Looking for the stowaway',
}));
