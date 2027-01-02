import { defineSummary, type SketchCell } from 'zolvery';
import { courseOf, goalOf, H, type State, W } from './lawn';

export default defineSummary<State>((s, { result }) => {
  const c = courseOf(s);
  const rows = 12;
  const cols = 8;
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({}));
  const clamp = (n: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(n)));
  // Upright, with the start at the bottom.
  const at = (x: number, y: number) =>
    cells[clamp(((W - x) / W) * rows, rows) * cols + clamp((y / H) * cols, cols)];
  for (const h of c.hoops) at(h.x, h.y).tint = 'accent';
  at(c.stake[0], c.stake[1]).piece = { tone: 'dark', shape: 'cross' };
  s.spots.forEach((p, seat) => {
    if (p) at(p[0], p[1]).piece = { seat };
  });
  return {
    scores: s.scores,
    unit: 'points',
    note: result ? undefined : `Round ${s.round} · First to ${goalOf(c)}`,
    board: { rows, cols, look: 'framed', accent: 'leaf', cells },
  };
});
