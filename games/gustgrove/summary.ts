import { defineSummary } from 'zolvery';
import { COLS, EACH, OPEN, ROCK, ROWS, type State } from './rules';

export default defineSummary<State>((s, { result }) => {
  const fresh = new Set(s.last?.flights.map(([, to]) => to));
  return {
    scores: s.scores,
    unit: 'trees',
    note: result ? undefined : `Round ${Math.min(EACH, Math.floor(s.made / 2) + 1)} of ${EACH}`,
    board: {
      rows: ROWS,
      cols: COLS,
      cells: s.board.map((v, i) => {
        if (v === OPEN) return null;
        if (v === ROCK) return { piece: { tone: 'dark', shape: 'square' } };
        return { piece: { seat: v - 1 }, last: fresh.has(i) || undefined };
      }),
    },
  };
});
