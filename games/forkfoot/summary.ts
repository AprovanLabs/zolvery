import { defineSummary, type SketchCell } from 'zolvery';
import { courseMap, type Fork } from './forks';
import { arrived, holder, INN, readValley, type Sides } from './valley';

export default defineSummary<{ forks: Fork[]; sides: Sides; last: { to: number } | null }>(
  ({ forks, sides, last }, { result }) => {
    const v = readValley(forks);
    const map = courseMap(forks);
    const cols = Math.ceil(map.width);
    const rows = Math.ceil(map.height);
    const cells: SketchCell[] = Array.from({ length: cols * rows }, () => ({ off: true }));
    map.at.forEach(([x, y], at) => {
      const i = Math.floor(y) * cols + Math.floor(x);
      const seat = holder(v, sides, at);
      if (cells[i].piece && seat < 0) return;
      cells[i] = {
        tint: v.kind[at] === INN || at === v.end ? 'accent' : undefined,
        piece: seat >= 0 ? { seat } : undefined,
        last: last?.to === at || undefined,
      };
    });
    return {
      scores: sides.map((side) => arrived(v, side)),
      unit: 'at the top',
      note: result ? undefined : 'First to bring both travelers up',
      board: { rows, cols, look: 'holes', accent: 'leaf', cells },
    };
  },
);
