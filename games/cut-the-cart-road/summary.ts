import { defineSummary, type SketchCell } from 'zolvery';
import { EACH, left, type State } from './rules';

export default defineSummary<State>((s, { result }) => {
  const { width, height, territories } = s.map;
  const cols = Math.max(1, Math.min(16, Math.round(width / 90)));
  const rows = Math.max(1, Math.min(16, Math.round(height / 80)));
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({ off: true }));
  territories.forEach((t, i) => {
    const c = Math.min(cols - 1, Math.floor((t.at[0] / width) * cols));
    const r = Math.min(rows - 1, Math.floor((t.at[1] / height) * rows));
    const o = s.road[i];
    const town = s.villages.includes(i);
    const rider = s.riders.indexOf(i);
    const cell: SketchCell = {};
    if (o >= 0) cell.tint = o;
    if (rider >= 0) cell.piece = { seat: rider, shape: 'disc' };
    else if (town)
      cell.piece = o >= 0 ? { seat: o, shape: 'square' } : { tone: 'light', shape: 'square' };
    if (!result && i === s.last?.at) cell.last = true;
    const was = cells[r * cols + c];
    if (was.piece && !cell.piece) return;
    cells[r * cols + c] = cell;
  });
  return {
    scores: s.scores,
    unit: 'points',
    note: result ? undefined : `Round ${EACH - left(s, s.turn) + 1} of ${EACH}`,
    board: { rows, cols, cells, look: 'tiles' },
  };
});
