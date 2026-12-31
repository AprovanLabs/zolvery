import { defineSummary } from 'zolvery';
import { GOAL, type State, seatOf, TIGER } from './board';

export default defineSummary<State>((s) => ({
  note: `${s.caught} of ${GOAL} goats caught`,
  board: {
    rows: 5,
    cols: 5,
    look: 'framed',
    accent: 'clay',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: seatOf(s, p), label: p === TIGER ? 'T' : undefined } : undefined,
      last: s.last?.to === i,
    })),
  },
}));
