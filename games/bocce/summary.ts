import { defineSummary, type SketchCell, teamOf } from 'zolvery';
import { H, JACK, W } from './ground';
import { type State, sideOf } from './rules';

export default defineSummary<State>((s, { result }) => {
  const rows = 10;
  const cols = 5;
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({}));
  const clamp = (v: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(v)));
  s.spots.forEach((p, i) => {
    if (!p) return;
    const cell =
      cells[clamp(((W - p[0]) / W) * rows, rows) * cols + clamp((p[1] / H) * cols, cols)];
    if (i === JACK) cell.piece = { tone: 'dark', shape: 'diamond' };
    else if (!cell.piece) cell.piece = { seat: sideOf(i) };
  });
  return {
    scores: s.left.map((_, i) => s.scores[teamOf(i)]),
    unit: 'points',
    note: result ? undefined : `Round ${s.round} · First to ${s.goal}`,
    board: { rows, cols, look: 'framed', cells },
  };
});
