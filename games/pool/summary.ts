import { defineSummary, type SketchCell } from 'zolvery';
import { groupOf, H, left, lowest, type State, W } from './table';

export default defineSummary<State>((s, { result }) => {
  const rows = 7;
  const cols = 14;
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({ tint: 'accent' }));
  const clamp = (n: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(n)));
  s.spots.forEach((p, n) => {
    if (!p) return;
    const group = groupOf(n);
    const seat = group ? s.groups.indexOf(group) : -1;
    const cell = cells[clamp((p[1] / H) * rows, rows) * cols + clamp((p[0] / W) * cols, cols)];
    cell.piece = !n
      ? { tone: 'light' }
      : seat >= 0
        ? { seat, label: String(n) }
        : { tone: n === 8 && s.kind === 'eight' ? 'dark' : 'hold', label: String(n) };
  });
  const [a, b] = s.groups;
  return {
    ...(a && b ? { scores: [7 - left(s.spots, a), 7 - left(s.spots, b)], unit: 'balls sunk' } : {}),
    note: result
      ? s.why || undefined
      : s.kind === 'nine'
        ? `Nine-ball · ${lowest(s.spots)} is next`
        : a
          ? 'Eight-ball'
          : 'Eight-ball · Open table',
    board: { rows, cols, look: 'framed', accent: 'leaf', cells },
  };
});
