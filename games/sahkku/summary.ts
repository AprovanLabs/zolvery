import { courseSummary, defineSummary } from 'zolvery';
import { CASTLE, LAYOUT, race, type State } from './race';

export default defineSummary<State>((s, ctx) =>
  courseSummary(race, s, ctx, {
    layout: LAYOUT,
    accent: 'stone',
    note: 'Capture every rival soldier',
    tint: (sq) => (sq === CASTLE ? 'accent' : undefined),
    cell: (i, cell) =>
      i === s.king
        ? {
            ...cell,
            piece: s.lord < 0 ? { tone: 'hold', crowned: true } : { seat: s.lord, crowned: true },
          }
        : undefined,
  }),
);
