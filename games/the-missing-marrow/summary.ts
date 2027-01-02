import { defineSummary, type SketchCell } from 'zolvery';
import { CELLS, GUESS, lastRound, nameOf, ROUNDS, type View, winner } from './rules';

export default defineSummary<View>((v, { result }) => {
  const n = v.at.length;
  const cells: SketchCell[] = Array.from({ length: 9 }, () => ({}));
  const last = v.log[v.log.length - 1];
  if (last && last.to !== GUESS) cells[CELLS[last.stall]].last = true;
  v.at.forEach((at, seat) => {
    cells[CELLS[at]].piece = { seat };
  });
  cells[4] = { piece: { tone: 'dark', label: '?' } };
  let note: string | undefined = lastRound(v) ? 'Last round' : `Round ${v.round + 1} of ${ROUNDS}`;
  if (v.over) {
    const stall = v.known.indexOf(n);
    const who = v.known.lastIndexOf(n);
    const w = winner(v);
    cells[CELLS[stall]] = { won: true, piece: w >= 0 ? { seat: w, crowned: true } : undefined };
    cells[4] = { piece: { tone: 'hold' } };
    note = `${nameOf(who)} at ${nameOf(stall)}`;
  } else if (result) note = undefined;
  return { note, board: { rows: 3, cols: 3, look: 'tiles', accent: 'leaf', cells } };
});
