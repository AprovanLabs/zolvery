import { defineSummary, type SketchCell } from 'zolvery';
import {
  FLAG,
  LAKE,
  QUIET_LIMIT,
  rankOf,
  SIZE,
  sideOf,
  soldiers,
  TRAP,
  type View,
  walks,
} from './rules';

export default defineSummary<View>((v, { result }) => {
  if (!v.ready[0] || !v.ready[1]) return { note: result ? undefined : 'Arranging armies' };
  const last = v.recent[v.recent.length - 1];
  const cells = v.board.map((p, i): SketchCell => {
    if (p === LAKE) return { tint: 'accent' };
    const seat = sideOf(p);
    const r = rankOf(p);
    return {
      piece: p
        ? {
            seat,
            shape: r === FLAG ? 'diamond' : r === TRAP ? 'cross' : seat ? 'square' : 'disc',
            label: walks(r) ? String(r) : undefined,
          }
        : undefined,
      last: last?.to === i,
      won: v.over === 'flag' && last.to === i,
    };
  });
  const left = QUIET_LIMIT - v.quiet;
  return {
    scores: soldiers(v.lost),
    unit: 'soldiers left',
    note: !result && left <= 12 ? `Draw in ${left} move${left === 1 ? '' : 's'}` : undefined,
    board: { rows: SIZE, cols: SIZE, look: 'framed', accent: 'sea', cells },
  };
});
