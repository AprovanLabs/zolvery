import { defineSummary, type SketchCell } from 'zolvery';
import { EACH, left, type State, scores } from './rules';

export default defineSummary<State>((s, { result }) => {
  const { width, height, territories } = s.map;
  const cols = Math.max(1, Math.min(16, Math.round(width / 90)));
  const rows = Math.max(1, Math.min(16, Math.round(height / 80)));
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({ off: true }));
  territories.forEach((t, i) => {
    const c = Math.min(cols - 1, Math.floor((t.at[0] / width) * cols));
    const r = Math.min(rows - 1, Math.floor((t.at[1] / height) * rows));
    const o = s.owner[i];
    if (o < 0 && cells[r * cols + c].piece) return;
    cells[r * cols + c] =
      o < 0
        ? {}
        : {
            tint: o,
            piece: { seat: o, shape: o ? 'square' : 'disc' },
            ...(!result && i === s.last?.at ? { last: true } : {}),
          };
  });
  return {
    scores: scores(s),
    unit: 'points',
    note: result ? undefined : `Round ${EACH - left(s, s.turn) + 1} of ${EACH}`,
    board: { rows, cols, cells, look: 'tiles' },
  };
});
