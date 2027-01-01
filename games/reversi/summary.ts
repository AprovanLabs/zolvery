import { defineSummary, defineWidget } from 'zolvery';
import { count, G, moves, type State } from './board';

export default defineSummary<State>((s) => ({
  scores: [count(s.board, 0), count(s.board, 1)],
  unit: 'discs',
  board: {
    rows: G.rows,
    cols: G.cols,
    look: 'framed',
    cells: s.board.map((p, i) => ({
      piece: p ? { seat: p - 1 } : undefined,
      last: s.last?.at === i,
    })),
  },
}));

export const widget = defineWidget<State>({
  order: 2,
  view(s, { me, result }) {
    const score = `${count(s.board, me)} to ${count(s.board, 1 - me)}`;
    const again = s.passed === 1 - me ? 'No reply, go again' : 'Your turn';
    return {
      moves: s.turn === me ? moves(s.board, me).map((to) => ({ to, move: ['place', to] })) : [],
      note: result ? score : s.turn === me ? `${again} · ${score}` : score,
    };
  },
});
