import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v, { result }) => ({
  note: result ? undefined : `${v.left} track left`,
  board: {
    rows: v.size,
    cols: v.size,
    accent: 'stone',
    cells: v.track.map((t, i) => {
      const last = v.plays[v.plays.length - 1]?.cell === i;
      if (i === v.depot) return { piece: { tone: 'dark', shape: 'square' } };
      if (v.stations.includes(i)) return { piece: { tone: 'hold', shape: 'diamond' } };
      if (v.hills.includes(i)) return { off: true };
      return t >= 0 ? { piece: { seat: t, shape: 'square' }, last } : { last };
    }),
  },
}));
