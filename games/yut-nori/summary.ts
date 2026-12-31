import { defineSummary, type SketchCell } from 'zolvery';
import { GATE, HOME, holder, spotOf } from './track';

/** Where the diagonal stations sit in a 6 by 6 sketch. */
const INSIDE = [10, 15, 14, 19, 24, 7, 13, 22, 28];

export default defineSummary<{
  pieces: number;
  sides: number[][];
  last: { to: number } | null;
}>((s, { result }) => {
  const cells: SketchCell[] = Array.from({ length: 36 }, () => ({ off: true }));
  for (let at = 1; at < HOME; at++) {
    const seat = holder(s.sides, at);
    const n = seat < 0 ? 0 : s.sides[seat][at];
    const [x, y] = spotOf(at);
    cells[at <= GATE ? y * 6 + x : INSIDE[at - GATE - 1]] = {
      piece: n ? { seat, label: n > 1 ? String(n) : undefined } : undefined,
      last: s.last?.to === at,
    };
  }
  return {
    scores: s.sides.map((side) => side[HOME]),
    unit: 'home',
    note: result ? undefined : `First to bring ${s.pieces} home`,
    board: { rows: 6, cols: 6, look: 'holes', cells },
  };
});
