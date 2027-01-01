import { defineSummary } from 'zolvery';
import { owner, reachedTop, SIZE, type State, TOP } from './rules';

export default defineSummary<State>((s) => ({
  note: `First to level ${TOP} wins`,
  board: {
    rows: SIZE,
    cols: SIZE,
    look: 'tiles',
    cells: s.levels.map((level, i) => {
      const k = s.pieces.indexOf(i);
      const last = s.last?.to === i;
      if (k >= 0)
        return {
          piece: { seat: owner(k), label: level ? String(level) : undefined },
          last,
          won: last && reachedTop(s),
        };
      if (!level) return null;
      return {
        piece: { tone: level === TOP ? 'hold' : 'light', shape: 'square', label: String(level) },
      };
    }),
  },
}));
