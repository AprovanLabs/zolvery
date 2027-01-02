import { courseSummary, defineSummary } from 'zolvery';
import { LAYOUT, race, type State } from './race';

export default defineSummary<State>((s, ctx) =>
  courseSummary(race, s, ctx, {
    layout: LAYOUT,
    look: 'framed',
    accent: 'sand',
    note: `First to bring ${s.pieces} home`,
  }),
);
