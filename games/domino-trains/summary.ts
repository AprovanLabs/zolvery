import { defineSummary, type SketchCell } from 'zolvery';
import { endOf, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  const n = v.left.length;
  const cols = 7;
  const cells: (SketchCell | null)[] = [];
  const last = v.events.filter((e) => e.kind === 'lay').pop();
  for (const i of [n, ...v.left.map((_, k) => k)]) {
    const len = Math.min(v.trains[i].tiles.length, cols - 1);
    for (let c = 0; c < cols; c++) {
      if (c === 0) cells.push({ piece: { tone: 'dark', shape: 'square', label: String(v.hub) } });
      else if (c < len) cells.push({ piece: { tone: 'light', shape: 'square' } });
      else if (c === len)
        cells.push({
          piece: {
            ...(i === n ? { tone: 'light' as const } : { seat: i }),
            shape: 'square',
            label: String(endOf(v, i)),
          },
          last: last?.train === i,
        });
      else cells.push(null);
    }
  }
  return {
    scores: v.scores,
    unit: 'pips',
    note: result
      ? undefined
      : v.rounds > 1
        ? `Round ${v.round + 1} of ${v.rounds}`
        : 'Fewest pips wins',
    board: { rows: n + 1, cols, look: 'tiles', cells },
  };
});
