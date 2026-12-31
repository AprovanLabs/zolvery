import { defineSummary, type SketchCell } from 'zolvery';
import { HIT, MISS, marks, SIZE, SUNK, type Waters } from './fleet';

export default defineSummary<{ waters: Waters[]; last: { by: number; at: number } | null }>(
  (v, { result }) => {
    const seen = v.waters.map(marks);
    const cells: SketchCell[] = [];
    for (let r = 0; r < SIZE; r++)
      for (const side of [0, 1])
        for (let c = 0; c < SIZE; c++) {
          const i = r * SIZE + c;
          const m = seen[side][i];
          cells.push({
            tint: side ? 'accent' : undefined,
            piece:
              m === HIT || m === SUNK
                ? { seat: 1 - side, shape: 'cross' }
                : m === MISS
                  ? { tone: 'light', stones: 1 }
                  : undefined,
            last: v.last?.by === 1 - side && v.last.at === i,
          });
        }
    return {
      scores: [v.waters[1].hits.length, v.waters[0].hits.length],
      unit: 'hits',
      note: !result && !v.waters.every((w) => w.ready) ? 'Placing fleets' : undefined,
      board: { rows: SIZE, cols: SIZE * 2, look: 'framed', cells },
    };
  },
);
