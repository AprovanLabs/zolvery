import { defineSummary } from 'zolvery';
import { ROCK, SIZE, type State, TURNS } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: s.scores,
  unit: 'fish',
  note: result ? undefined : `${TURNS - s.made} moves left`,
  board: {
    rows: SIZE,
    cols: SIZE,
    accent: 'sea',
    cells: s.sea.map((v, i) => {
      const seat = s.boats.indexOf(i);
      if (seat >= 0) return { piece: { seat }, tint: seat };
      if (v === ROCK) return { piece: { tone: 'dark', shape: 'square' } };
      return v > 0 ? { tint: 'accent', piece: { tone: 'light', label: String(v) } } : null;
    }),
  },
}));
