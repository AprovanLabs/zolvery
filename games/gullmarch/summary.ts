import { defineSummary, type SketchCell } from 'zolvery';
import { ROUNDS, type State, scores, wins } from './rules';

export default defineSummary<State>((s, { result }) => {
  const { width, height, territories } = s.map;
  const cols = Math.max(1, Math.min(16, Math.round(width / 90)));
  const rows = Math.max(1, Math.min(16, Math.round(height / 80)));
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({ off: true }));
  const last = s.last?.path[s.last.path.length - 1];
  territories.forEach((t, i) => {
    const c = Math.min(cols - 1, Math.floor((t.at[0] / width) * cols));
    const r = Math.min(rows - 1, Math.floor((t.at[1] / height) * rows));
    const o = s.owner[i];
    cells[r * cols + c] =
      o < 0
        ? {}
        : { tint: o, piece: { seat: o }, ...(!result && i === last ? { last: true } : {}) };
  });
  return {
    scores: s.pair && s.over ? wins(s) : scores(s),
    unit: s.pair && s.over ? 'wins' : 'territories',
    note: result
      ? undefined
      : `${s.pair ? `Game ${s.pair.first ? 2 : 1} of 2, round` : 'Round'} ${s.round + 1} of ${ROUNDS}`,
    board: { rows, cols, cells, look: 'tiles' },
  };
});
