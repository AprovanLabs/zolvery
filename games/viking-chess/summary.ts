import { defineSummary } from 'zolvery';
import type { State } from './game';
import { ATTACK, isRestricted, KING, N, sideOf } from './tafl';

export default defineSummary<State>((s) => ({
  board: {
    rows: N,
    cols: N,
    look: 'framed',
    accent: 'stone',
    cells: s.cells.map((p, i) => {
      const side = sideOf(p);
      const seat = side === ATTACK ? s.attacker : 1 - s.attacker;
      return {
        piece: p
          ? { seat, crowned: p === KING, shape: side === ATTACK ? 'diamond' : 'disc' }
          : undefined,
        tint: isRestricted(i) ? 'accent' : undefined,
        last: s.last?.to === i,
      };
    }),
  },
}));
