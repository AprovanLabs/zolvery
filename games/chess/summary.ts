import { defineSummary, defineWidget, type SketchCell, type WidgetCell } from 'zolvery';
import { ART, NAMES } from './art';
import {
  BOARD,
  cellOf,
  fromOf,
  KING,
  moveName,
  Position,
  promoOf,
  QUEEN,
  squareOf,
  toOf,
} from './chess';
import { actor, type Ending, type State, seatOf } from './match';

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
  if (s.last) cells[BOARD.parse(s.last.slice(2, 4))].last = true;
  return {
    scores,
    unit: 'material',
    note: s.end ? ENDINGS[s.end.why] : undefined,
    board: { rows: 8, cols: 8, look: 'checkered', cells },
  };
});

export const widget = defineWidget<State>({
  art: ART,
  order: 1,
  view(s, { me, result }) {
    const pos = new Position(s.fen);
    const check = pos.inCheck();
    const last = s.last ? [BOARD.parse(s.last.slice(0, 2)), BOARD.parse(s.last.slice(2, 4))] : [];
    const king = cellOf(pos.kings[pos.side]);
    const cells = Array.from({ length: 64 }, (_, i): WidgetCell => {
      const p = pos.board[squareOf(i)];
      const checked = check && i === king;
      const label = [BOARD.name(i)];
      const out: WidgetCell = { last: last.includes(i), alert: checked };
      if (p) {
        const tone = p & 8 ? 'dark' : 'light';
        out.piece = { art: NAMES[p & 7], tone };
        label.push(`${p & 8 ? 'black' : 'white'} ${NAMES[p & 7]}`);
        if (s.end?.why === 'checkmate' && p === (KING | ((pos.side ^ 1) << 3))) out.won = true;
      }
      if (checked) label.push('in check');
      out.label = label.join(', ');
      return out;
    });
    const mine = !result && !s.end && s.offer !== 'open' && actor(s) === me;
    return {
      board: { rows: 8, cols: 8, look: 'checkered', cells },
      moves: mine
        ? pos
            .legal()
            .filter((m) => !promoOf(m) || promoOf(m) === QUEEN)
            .map((m) => ({
              from: cellOf(fromOf(m)),
              to: cellOf(toOf(m)),
              move: ['move', moveName(m)],
            }))
        : [],
      flip: me !== s.white,
      sides: [0, 1].map((seat) => ({ art: 'king', tone: seat === s.white ? 'light' : 'dark' })),
      note: !result && check ? 'Check!' : undefined,
    };
  },
});
