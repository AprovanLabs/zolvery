import {
  CHESS_ART,
  type ChessKind,
  type ChessMove,
  chessCell,
  chessPosition,
  chessSquare,
  defineMini,
  type MiniCell,
  type MiniTap,
  type MiniView,
  miniGrid,
} from 'zolvery';
import { canHint, endsOf, positionOf, shownLine, sideOf, TRIES, type View } from './rules';

const COLORS = ['White', 'Black'];
const WORTH: Record<ChessKind, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
};
const up = (w: string) => w[0].toUpperCase() + w.slice(1);
const tries = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'} left`;

/** A move in words, such as "knight g1 to f3". */
function words(fen: string, before: readonly string[], name: string) {
  const pos = positionOf(fen, before);
  const m = pos.move(name)!;
  if (m.castle) return 'castling';
  const what = `${m.kind} ${chessSquare(m.from)} to ${chessSquare(m.to)}`;
  return m.promote ? `${what} for a ${m.promote}` : what;
}

export default defineMini<View>({
  art: CHESS_ART,
  watch: false,
  things: {
    pawn: { label: 'pawn' },
    knight: { label: 'knight', aliases: ['horse'] },
    bishop: { label: 'bishop' },
    rook: { label: 'rook', aliases: ['castle', 'tower'] },
    queen: { label: 'queen' },
    king: { label: 'king' },
  },
  view(v, { myTurn, result }) {
    const side = sideOf(v.fen);
    const me = COLORS[side];
    const them = COLORS[1 - side];
    const line = shownLine(v);
    const pos = positionOf(v.fen, line);
    const lastName = line[line.length - 1] ?? v.lead;
    const last = lastName ? endsOf(lastName) : [];
    const king = pos.inCheck() ? pos.king() : -1;
    const live = myTurn && !result && !v.end;
    const hint = live && v.hint ? chessCell(v.hint) : -1;
    const left = TRIES - v.spent;
    const lost = v.end === 'out' || v.end === 'quit';

    const board = miniGrid(
      8,
      8,
      (i): MiniCell => {
        const p = pos.piece(i);
        const cell: MiniCell = { label: chessSquare(i) };
        if (last.includes(i)) cell.last = true;
        if (i === king) cell.alert = true;
        if (i === hint) cell.tint = 'hold';
        if (v.end === 'solved' && i === last[1]) cell.won = true;
        if (p) {
          cell.label = `${chessSquare(i)}, ${COLORS[p.side].toLowerCase()} ${p.kind}`;
          const about = [i === king && 'in check', i === hint && 'the hint marks this piece'];
          cell.piece = {
            art: p.kind,
            tone: p.side ? 'dark' : 'light',
            a11y: {
              value: WORTH[p.kind] || undefined,
              about: about.some(Boolean) ? about : undefined,
            },
          };
        }
        return cell;
      },
      { look: 'checkered', flip: side === 1 },
    );

    const moves: MiniTap[] = [];
    if (live) {
      const tap = (m: ChessMove): MiniTap => {
        const from = chessSquare(m.from);
        const to = chessSquare(m.to);
        const taken = pos.piece(m.to);
        let label = m.castle
          ? `Castle ${to[0] === 'g' ? 'kingside' : 'queenside'}`
          : taken
            ? `Capture ${taken.kind} on ${to} with ${m.kind} from ${from}`
            : `Move ${m.kind} from ${from} to ${to}`;
        if (m.promote) label += `, promote to ${m.promote}`;
        const out: MiniTap = {
          from: m.from,
          to: m.to,
          move: ['play', m.name],
          a11y: {
            label,
            icon: m.takes ? 'attack' : 'move',
            aliases: [`${from} to ${to}`, `${m.kind} to ${to}`],
            value: taken ? WORTH[taken.kind] : undefined,
          },
        };
        if (m.promote) {
          out.label = up(m.promote);
          out.art = m.promote;
          out.ask = ['Choose a square', 'Promote to'];
        }
        return out;
      };
      for (const m of pos.moves()) if (!v.missed.includes(m.name)) moves.push(tap(m));
      if (canHint(v))
        moves.push({
          to: 'menu',
          label: 'Hint (costs a try)',
          move: ['hint'],
          a11y: {
            label: 'Take a hint',
            about: ['marks the piece to move', 'costs one try'],
            caution: 'A hint costs one try',
          },
        });
      moves.push({
        to: 'menu',
        label: 'Give up',
        mark: 'flag',
        move: ['quit'],
        a11y: {
          label: 'Give up and see the solution',
          icon: 'pass',
          caution: 'Ends this puzzle without a solve',
        },
      });
    }

    const told = line.map((m, i) => words(v.fen, line.slice(0, i), m));
    const hinted = hint >= 0 ? `Move the ${pos.piece(hint)!.kind} on ${v.hint}` : '';
    const reply = v.played.length >= 2 ? `Right move. ${them} replied: ${told[1]}` : '';
    const ending = lost
      ? `The solution: ${told[0]}. Then ${told[1]}. Then ${told[2]}.`
      : v.end === 'solved'
        ? `Checkmate: ${told[2]}.`
        : '';

    const news: NonNullable<MiniView['news']> = [];
    if (v.miss)
      news.push({
        move: ['play', v.miss],
        says: lost ? 'Wrong move. Out of tries' : `Wrong move. ${tries(left)}`,
      });
    else if (v.end === 'solved') news.push({ move: ['play', v.played[2]], says: 'Checkmate!' });
    else if (hinted) news.push({ move: ['hint'], says: hinted });
    else if (reply && !lost) news.push({ move: ['play', v.played[0]], says: reply });

    let prompt: string;
    if (v.end === 'solved') prompt = 'Checkmate!';
    else if (lost) {
      const at = chessPosition(v.fen);
      const said = line.map((m) => {
        const s = at.notation(m);
        at.play(m);
        return s;
      });
      prompt = `Solution: ${said.join(' ')}`;
    } else if (v.miss) prompt = `Not that one. ${tries(left)}`;
    else if (hinted) prompt = `${hinted}. ${tries(left)}`;
    else if (v.played.length)
      prompt = left < TRIES ? `Now checkmate. ${tries(left)}` : 'Right! Now checkmate';
    else prompt = `${me} to checkmate in two`;

    const now = [
      v.miss && 'That move was wrong.',
      hinted && `${hinted}.`,
      reply ? `${reply}. Now checkmate.` : 'Only one first move works.',
    ]
      .filter(Boolean)
      .join(' ');

    return {
      prompt,
      parts: [{ ...board, a11y: 'Chessboard' }],
      moves,
      news,
      sides: [{ art: 'king', tone: side ? 'dark' : 'light' }],
      a11y: { label: ending || now, about: live ? [tries(left)] : undefined },
    };
  },
});
