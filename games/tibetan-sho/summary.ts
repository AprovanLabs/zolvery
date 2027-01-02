import { courseSummary, defineSummary } from 'zolvery';
import { LAYOUT, race, type State } from './race';

export default defineSummary<State>((s, ctx) =>
  courseSummary(race, s, ctx, {
    layout: LAYOUT,
    accent: 'clay',
    note: `First to bring ${s.coins} coins home`,
  }),
);
