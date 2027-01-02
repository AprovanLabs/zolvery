import { courseSummary, defineSummary } from 'zolvery';
import { layoutOf, quarterOf, quarters, race, type State } from './race';

export default defineSummary<State>((s, ctx) => {
  const seats = quarters(s.seats);
  return courseSummary(race, s, ctx, {
    layout: layoutOf(s.seats),
    accent: 'sea',
    note:
      s.seats === 4
        ? `First team to bring ${s.pieces * 2} home`
        : `First to bring ${s.pieces} home`,
    tint(sq) {
      const seat = seats.indexOf(quarterOf(sq));
      return seat >= 0 ? seat : undefined;
    },
  });
});
