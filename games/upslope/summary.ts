import { defineSummary } from 'zolvery';
import { HEIGHT, left, STACKS, type State } from './rules';

export default defineSummary<State>((s, { result }) => ({
  scores: s.scores,
  unit: 'points',
  note: result ? undefined : `${left(s)} tiles left`,
  board: {
    rows: HEIGHT,
    cols: STACKS,
    accent: 'leaf',
    cells: Array.from({ length: HEIGHT * STACKS }, (_, i) => {
      const at = i % STACKS;
      const up = HEIGHT - 1 - Math.floor(i / STACKS);
      const tile = s.stacks[at][up];
      return {
        piece: tile
          ? {
              shape: 'square',
              tone: up === s.stacks[at].length - 1 ? 'hold' : 'light',
              label: String(tile),
            }
          : undefined,
        last: !tile && at === s.last && up === s.stacks[at].length,
      };
    }),
  },
}));
