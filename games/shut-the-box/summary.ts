import { defineSummary, roundsSummary } from 'zolvery';
import type { State } from './rules';

export default defineSummary<State>((s) => roundsSummary(s.tally, 'points'));
