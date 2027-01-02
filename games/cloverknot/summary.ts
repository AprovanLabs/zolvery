import { defineSummary, type SketchCell } from 'zolvery';
import { patch, roundOf, type View } from './patch';

export default defineSummary<View>((v, { result }) => {
  const fresh = new Set(v.last?.cells);
  return {
    scores: v.scores,
    unit: 'points',
    note: result ? undefined : `Turn ${roundOf(v)} of ${v.each}`,
    board: {
      rows: patch.grid.rows,
      cols: patch.grid.cols,
      look: 'tiles',
      accent: 'leaf',
      cells: patch.grid.cells.map((i): SketchCell | null => {
        if (!patch.open(i)) return { off: true };
        const l = patch.letter(v.board, i);
        if (!l) return v.clovers.includes(i) ? { tint: 'accent' } : null;
        const label = l.toUpperCase();
        return fresh.has(i)
          ? { piece: { seat: v.last!.seat, shape: 'square', label }, last: true }
          : { piece: { tone: 'light', shape: 'square', label } };
      }),
    },
  };
});
