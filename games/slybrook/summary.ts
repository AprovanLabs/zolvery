import { defineSummary, type SketchCell } from 'zolvery';
import { netOf, over, roundOf, type State, TURNS } from './rules';

export default defineSummary<State>((s, { result }) => {
  const { river, plots, width, height } = s.valley;
  const net = netOf(s.valley);
  const cols = 8;
  const rows = Math.min(20, Math.round((height / width) * cols));
  const cells: (SketchCell | null)[] = Array(rows * cols).fill(null);
  const at = (x: number, y: number) =>
    Math.min(rows - 1, Math.floor((y / height) * rows)) * cols +
    Math.min(cols - 1, Math.floor((x / width) * cols));
  for (const e of net.flow(s.gates)) {
    const [a, b] = net.beside(e).map((i) => river.at[i]);
    for (let k = 0; k <= 8; k++)
      cells[at(a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8)] = {
        tint: 'accent',
      };
  }
  if (s.last && s.last.gate >= 0 && !result) {
    const [x, y] = river.at[s.last.gate];
    cells[at(x, y)] = { tint: 'accent', piece: { tone: 'dark' }, last: true };
  }
  plots.forEach(([, x, y], p) => {
    if (!s.owner[p]) return;
    const i = at(x, y);
    cells[i] = {
      ...cells[i],
      piece: { seat: s.owner[p] - 1, shape: 'square' },
      last: !result && s.last?.plot === p,
    };
  });
  return {
    scores: s.scores,
    unit: 'points',
    note: result || over(s) ? undefined : `Turn ${roundOf(s)} of ${TURNS}`,
    board: { rows, cols, cells, look: 'framed', accent: 'sea' },
  };
});
