import { defineSketch } from 'zolvery/platform';
import type { State } from '../../../../../games/viking-chess/game';
import { ATTACK, isRestricted, KING, N, sideOf } from '../../../../../games/viking-chess/tafl';

export default defineSketch<State>((s) => ({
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
}));
