import { defineSummary, type SketchCell } from 'zolvery';
import { type Field, free, indexOf, OFF } from './road';

export default defineSummary<Field & { last: { seat: number; to: number } | null }>(
  (s, { result }) => {
    const end = (seat: number): SketchCell => ({
      tint: seat,
      piece: s.home[seat] ? { seat, label: String(s.home[seat]) } : undefined,
    });
    const last = s.last && s.last.to < OFF ? indexOf(s.last.seat, s.last.to) : -1;
    const cells = s.road.map((t, i): SketchCell => {
      const size = t ? 1 + t.foes + t.friends : 0;
      return {
        piece: t ? { seat: t.seat, label: size > 1 ? String(size) : undefined } : undefined,
        last: i === last || undefined,
      };
    });
    return {
      scores: [free(s, 0), free(s, 1)],
      unit: 'free pieces',
      note: result ? undefined : 'Capture every enemy piece',
      board: { rows: 1, cols: cells.length + 2, cells: [end(0), ...cells, end(1)] },
    };
  },
);
