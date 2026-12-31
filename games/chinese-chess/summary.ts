import { defineSummary } from 'zolvery';
import { GENERAL, inPalace, kindOf, SOLDIER, sideOf, toOf } from './board';
import { type Ending, POINTS, type State, seatOf } from './match';

const LETTERS = ['', 'S', 'A', 'E', 'H', 'C', 'R', 'G'];
const ENDINGS: Partial<Record<Ending, string>> = {
  checkmate: 'Checkmate',
  stalemate: 'No legal moves left',
  resigned: 'Won by resignation',
  agreed: 'Agreed draw',
};

export default defineSummary<State>((s) => {
  const scores = [0, 0];
  const last = s.last === null ? -1 : toOf(s.last);
  const cells = s.board.map((p, i) => {
    const kind = kindOf(p);
    const seat = seatOf(s, sideOf(p));
    if (p) scores[seat] += POINTS[kind];
    return {
      piece: p
        ? {
            seat,
            label: kind === SOLDIER || kind === GENERAL ? undefined : LETTERS[kind],
            crowned: kind === GENERAL,
          }
        : undefined,
      tint: inPalace(i, 0) || inPalace(i, 1) ? ('accent' as const) : undefined,
      last: i === last,
    };
  });
  return {
    scores,
    unit: 'material',
    note: s.end ? ENDINGS[s.end.why] : undefined,
    board: { rows: 10, cols: 9, look: 'framed', accent: 'sand', cells },
  };
});
