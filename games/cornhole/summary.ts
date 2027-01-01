import { defineSummary, type SketchCell } from 'zolvery';
import { HOLE, L, owner, type State, W } from './board';

export default defineSummary<State>((s, { result }) => {
  const rows = 8;
  const cols = 5;
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({}));
  const at = (x: number, y: number) =>
    cells[
      Math.min(rows - 1, Math.floor((y / L) * rows)) * cols +
        Math.min(cols - 1, Math.floor((x / W) * cols))
    ];
  at(HOLE[0], HOLE[1]).piece = { tone: 'dark' };
  s.spots.forEach((p, i) => {
    if (p) at(p[0], p[1]).piece = { seat: owner(i), shape: 'square' };
  });
  return {
    scores: s.scores,
    unit: 'points',
    note: result ? undefined : `Round ${s.round} · First to ${s.goal}`,
    board: { rows, cols, look: 'framed', cells },
  };
});
