import { defineSummary, type SketchCell } from 'zolvery';
import { backers, colOf, FINISH, over, ROW, rowOf, type State, scores, stackAt } from './rules';

const ROWS = rowOf(FINISH) + 1;

export default defineSummary<State>((s, { result }) => {
  const round = over(s) ? s.done[s.done.length - 1] : s;
  const last = s.last && 'stone' in s.last && s.moves ? s.last.to : -1;
  const cells: SketchCell[] = [];
  for (let step = 0; step <= FINISH; step++) {
    const stack = stackAt(round, step);
    const cell: SketchCell = { last: step === last };
    if (stack.length) {
      const [seat] = backers(round, stack[stack.length - 1]);
      cell.piece = {
        ...(seat === undefined ? { tone: 'dark' } : { seat }),
        label: stack.length > 1 ? String(stack.length) : undefined,
      };
    }
    cells[(ROWS - 1 - rowOf(step)) * ROW + colOf(step)] = cell;
  }
  return {
    scores: scores(s),
    unit: 'points',
    note:
      result || s.rounds < 2
        ? undefined
        : `Round ${Math.min(s.done.length + 1, s.rounds)} of ${s.rounds}`,
    board: { rows: ROWS, cols: ROW, look: 'tiles', cells },
  };
});
