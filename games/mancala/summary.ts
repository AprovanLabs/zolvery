import { defineSummary, type SketchCell } from 'zolvery';
import { PITS, pitOf, storeOf } from './pits';

export default defineSummary<{ ring: number[]; last: { end: number } | null }>((s) => {
  const at = (i: number, seat: number, store = false): SketchCell => ({
    piece: { stones: s.ring[i], seat },
    tint: store ? seat : undefined,
    span: store ? 2 : undefined,
    last: s.last?.end === i,
  });
  const row = Array.from({ length: PITS }, (_, i) => i);
  return {
    scores: [s.ring[storeOf(0)], s.ring[storeOf(1)]],
    unit: 'stones',
    board: {
      rows: 2,
      cols: PITS + 2,
      look: 'holes',
      accent: 'sand',
      cells: [
        at(storeOf(1), 1, true),
        ...row.map((i) => at(pitOf(1, PITS - 1 - i), 1)),
        at(storeOf(0), 0, true),
        { off: true },
        ...row.map((i) => at(pitOf(0, i), 0)),
        { off: true },
      ],
    },
  };
});
