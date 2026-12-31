import { defineSummary, type SketchCell } from 'zolvery';
import { COLS, cellOf, GOAL, home, OFF, type Path, ROWS, SQUARES, WATER } from './path';

export default defineSummary<{ path: Path; last: { seat: number; end: number } | null }>(
  ({ path, last }, { result }) => {
    const cells: SketchCell[] = [];
    for (let i = 0; i < SQUARES; i++)
      cells[cellOf(i)] = {
        tint: i === WATER ? 'accent' : undefined,
        piece: path[i] >= 0 ? { seat: path[i] } : undefined,
        last: last?.end === i || undefined,
      };
    cells[cellOf(OFF)] = last?.end === OFF ? { piece: { seat: last.seat }, last: true } : {};
    return {
      scores: [home(path, 0), home(path, 1)],
      unit: 'home',
      note: result ? undefined : `First to bring ${GOAL} home`,
      board: { rows: ROWS, cols: COLS, look: 'tiles', cells },
    };
  },
);
