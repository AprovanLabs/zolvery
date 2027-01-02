import { courseSummary, defineSummary } from 'zolvery';
import { colorOf, layoutOf, quarters, race, type State } from './race';

export default defineSummary<State>((s, ctx) => {
  const seats = quarters(s.seats);
  return courseSummary(race, s, ctx, {
    layout: layoutOf(s.seats),
    accent: 'sky',
    note: `First to bring ${s.planes} planes home`,
    tint(sq) {
      const seat = seats.indexOf(colorOf(sq));
      return seat >= 0 ? seat : undefined;
    },
  });
});
