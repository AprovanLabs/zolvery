import { defineSummary, type SketchCell } from 'zolvery';
import { hides, lastChance, printAt, ROUNDS, type View } from './rules';
import { g } from './terrain';

// While play goes on, spectators see only prints, eggs, and any fox just spotted.
export default defineSummary<View>((v, { result }) => {
  const cells = v.ground.map(
    (_, i): SketchCell => ({
      tint: hides(v.ground, i) ? 'accent' : undefined,
      piece: v.eggs.includes(i) ? { tone: 'hold' } : undefined,
    }),
  );
  v.trails.forEach((trails, seat) => {
    for (const t of trails) for (const p of t.prints) cells[printAt(p)].piece = { seat, stones: 2 };
  });
  if (v.news && v.news.at >= 0) {
    cells[v.news.at].piece = { seat: v.news.by };
    cells[v.news.at].last = true;
  }
  v.at.forEach((i, seat) => {
    if (i < 0) return;
    cells[i].piece = { seat };
    cells[i].won = !!result?.winners.includes(seat);
  });
  const left = v.eggs.length;
  return {
    scores: v.held,
    unit: 'eggs',
    note: result
      ? undefined
      : lastChance(v)
        ? 'Last chance to steal'
        : `Turn ${Math.min(ROUNDS, Math.floor(v.n / 2) + 1)} · ${left} ${left === 1 ? 'egg' : 'eggs'} left`,
    board: { rows: g.rows, cols: g.cols, accent: 'sea', cells },
  };
});
