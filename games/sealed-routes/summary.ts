import { defineSummary, type SketchCell } from 'zolvery';
import { over, type Route, seatsOf, TURNS, tally, type View } from './rules';

// While play goes on, spectators see only the roads claimed.
export default defineSummary<View>((v, { result }) => {
  const n = seatsOf(v);
  const w = Math.max(1, ...v.towns.map((p) => p[0]));
  const h = Math.max(1, ...v.towns.map((p) => p[1]));
  const cols = 8;
  const rows = Math.round((h / w) * (cols - 1)) + 1;
  const cells: (SketchCell | null)[] = Array(rows * cols).fill(null);
  const put = (x: number, y: number, c: SketchCell) => {
    cells[Math.round((y / h) * (rows - 1)) * cols + Math.round((x / w) * (cols - 1))] = c;
  };
  for (const [x, y] of v.towns) put(x, y, { piece: { tone: 'light', shape: 'ring' } });
  v.roads.forEach(([a, b], e) => {
    if (!v.owner[e]) return;
    const [p, q] = [v.towns[a], v.towns[b]];
    put((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, {
      piece: { seat: v.owner[e] - 1 },
      last: !result && !!v.last?.roads.includes(e),
    });
  });
  const board = { rows, cols, cells, look: 'framed' as const };
  if (over(v)) return { scores: tally(v, v.routes as Route[][]).scores, unit: 'points', board };
  return {
    scores: v.took.map((_, s) => v.owner.filter((o) => o === s + 1).length),
    unit: 'roads',
    note: result ? undefined : `Turn ${Math.floor(v.played / n) + 1} of ${TURNS}`,
    board,
  };
});
