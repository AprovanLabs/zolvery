import { defineSummary, type SketchCell } from 'zolvery';
import { owner, QUEEN, SIZE, type State, sunk, TRICKS } from './rules';

export default defineSummary<State>((s, { result }) => {
  if (s.solo)
    return {
      scores: [s.solo.points],
      unit: 'points',
      note: `Trick shot ${s.solo.at + 1} of ${TRICKS}`,
    };
  const n = 11;
  const cells: SketchCell[] = Array.from({ length: n * n }, () => ({}));
  const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v / SIZE) * n)));
  s.spots.forEach((p, i) => {
    if (!p) return;
    cells[cell(p[1]) * n + cell(p[0])].piece =
      i === 0
        ? { tone: 'light' }
        : i === QUEEN
          ? { tone: 'dark', crowned: true }
          : { seat: owner(i) };
  });
  return {
    scores: [sunk(s.spots, 0), sunk(s.spots, 1)],
    unit: 'discs pocketed',
    note: result
      ? s.why || undefined
      : s.cover
        ? 'The queen needs covering'
        : s.queen === null
          ? 'The queen is in play'
          : 'The queen is covered',
    board: { rows: n, cols: n, look: 'framed', cells },
  };
});
