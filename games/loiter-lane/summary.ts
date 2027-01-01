import { defineSummary, type SketchCell } from 'zolvery';
import { cellOf, SIZES, type State, scores } from './rules';

export default defineSummary<State>((s, { result }) => {
  const cols = SIZES[s.points.length].cols;
  const left = s.walkers.reduce((n, w) => n + w.left, 0);
  const cells: SketchCell[] = [];
  s.taken.forEach((by, i) => {
    cells[cellOf(i, cols)] =
      by >= 0
        ? { tint: by, last: s.last?.to === i }
        : { piece: { tone: 'light', shape: 'square', label: String(s.worth[i]) } };
  });
  for (const w of s.walkers) if (w.at >= 0) cells[cellOf(w.at, cols)].piece = { seat: w.seat };
  return {
    scores: scores(s),
    unit: 'points',
    note: result ? undefined : left === 1 ? '1 stop left' : `${left} stops left`,
    board: { rows: s.taken.length / cols, cols, look: 'tiles', cells },
  };
});
