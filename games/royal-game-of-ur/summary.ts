import { defineSummary, type SketchCell } from 'zolvery';
import { cellOf, HOME, isRosette, PIECES } from './track';

export default defineSummary<{ sides: number[][]; last: { seat: number; to: number } | null }>(
  (s, { result }) => {
    const cells: SketchCell[] = Array.from({ length: 24 }, () => ({ off: true }));
    s.sides.forEach((side, seat) => {
      for (let at = 1; at < HOME; at++) {
        const { along, lane } = cellOf(at);
        const i = (lane ? 1 : seat * 2) * 8 + along;
        const cell: SketchCell = cells[i].off
          ? { tint: isRosette(at) ? 'accent' : undefined }
          : cells[i];
        if (side[at]) cell.piece = { seat };
        if (s.last?.seat === seat && s.last.to === at) cell.last = true;
        cells[i] = cell;
      }
    });
    return {
      scores: s.sides.map((side) => side[HOME]),
      unit: 'home',
      note: result ? undefined : `First to bring ${PIECES} home`,
      board: { rows: 3, cols: 8, accent: 'sky', cells },
    };
  },
);
