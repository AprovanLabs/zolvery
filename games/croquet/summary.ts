import { defineSummary, type SketchCell } from 'zolvery';
import type { State } from './lawn';
import { CLASSIC, H, LENGTHS, W } from './plan';

export default defineSummary<State>((s, { result }) => {
  const g = s.garden;
  const hoops = g ? g.hoops : s.course === 'short' ? [0, 1, 2, 5].map((i) => CLASSIC[i]) : CLASSIC;
  const stake = g ? g.stake : [W / 2, H / 2];
  const rows = 12;
  const cols = 8;
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({}));
  const clamp = (n: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(n)));
  // Upright, with the start at the bottom.
  const at = (x: number, y: number) =>
    cells[clamp(((W - x) / W) * rows, rows) * cols + clamp((y / H) * cols, cols)];
  for (const [, ax, ay, bx, by] of g?.solids ?? []) {
    const n = Math.ceil((Math.abs(bx - ax) + Math.abs(by - ay)) / 60) || 1;
    for (let i = 0; i <= n; i++)
      at(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n).piece = {
        tone: 'light',
        shape: 'square',
      };
  }
  for (const [x, y] of hoops) {
    const cell = at(x, y);
    delete cell.piece;
    cell.tint = 'accent';
  }
  at(stake[0], stake[1]).piece = { tone: 'dark', shape: 'cross' };
  s.spots.forEach((p, seat) => {
    if (p) at(p[0], p[1]).piece = { seat };
  });
  return {
    scores: s.scores,
    unit: 'points',
    note: result ? undefined : `Round ${s.round} · First to ${LENGTHS[s.course].hoops + 1}`,
    board: { rows, cols, look: 'framed', accent: 'leaf', cells },
  };
});
