import { defineSummary, type SketchCell, type SketchPiece } from 'zolvery';
import { SIZE, type State, TURNS } from './rules';

const PIECES: SketchPiece[] = [
  { tone: 'dark', shape: 'disc' },
  { tone: 'light', shape: 'square' },
  { tone: 'hold', shape: 'diamond' },
];

export default defineSummary<State>((s, { result, seats }) => {
  const cells: (SketchCell | null)[] = [];
  for (let y = SIZE - 1; y >= 0; y--)
    s.racks.forEach((rack, seat) => {
      if (seat) cells.push({ off: true });
      rack.forEach((c, x) => {
        if (y >= c.length) {
          cells.push(null);
          return;
        }
        const l = s.last;
        const last = !!l && l.seat === seat && l.col === x && y === c.length - 1;
        cells.push({ piece: PIECES[c[y]], last });
      });
    });
  return {
    scores: s.scores,
    unit: 'points',
    note: result
      ? undefined
      : `Turn ${Math.min(TURNS, Math.floor(s.moves / seats) + 1)} of ${TURNS}`,
    board: { rows: SIZE, cols: seats * (SIZE + 1) - 1, look: 'tiles', cells },
  };
});
