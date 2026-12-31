import { defineSummary, type SketchCell } from 'zolvery';
import { type Ending, type State, seatOf } from './match';

const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ENDINGS: Record<Ending, string> = {
  checkmate: 'Checkmate',
  resigned: 'Won by resignation',
  stalemate: 'Stalemate',
  material: 'Not enough pieces to mate',
  repetition: 'Threefold repetition',
  fifty: 'Fifty-move rule',
  fivefold: 'Fivefold repetition',
  seventyfive: '75-move rule',
  agreed: 'Agreed draw',
};
const cellOf = (sq: string) => (8 - Number(sq[1])) * 8 + sq.charCodeAt(0) - 97;

export default defineSummary<State>((s) => {
  const cells: SketchCell[] = [];
  const scores = [0, 0];
  for (const ch of s.fen.split(' ')[0].replace(/\//g, '')) {
    if (ch >= '1' && ch <= '8') {
      for (let i = 0; i < Number(ch); i++) cells.push({});
      continue;
    }
    const kind = ch.toLowerCase();
    const seat = seatOf(s, ch === kind ? 1 : 0);
    scores[seat] += WORTH[kind];
    cells.push({ piece: kind === 'p' ? { seat } : { seat, label: kind.toUpperCase() } });
  }
  if (s.last) cells[cellOf(s.last.slice(2, 4))].last = true;
  return {
    scores,
    unit: 'material',
    note: s.end ? ENDINGS[s.end.why] : undefined,
    board: { rows: 8, cols: 8, look: 'checkered', accent: 'stone', cells },
  };
});
