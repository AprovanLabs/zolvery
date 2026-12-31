import {
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  refuse,
  Seats,
  Status,
  Tower,
  useChain,
  useDraft,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  advance,
  apply,
  G,
  isOfficer,
  legalMoves,
  owner,
  QUIET_LIMIT,
  samePath,
  side,
  start,
  tally,
  top,
} from './board';
import { choose } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Lasca',
  description: 'Stack captured pieces under your own, and free them again.',
  seats: 2,
  setup: () => start(),
  turn: (s) => s.turn,
  moves: {
    move(s, path: number[]) {
      if (!Array.isArray(path) || path.length < 2 || path.length > 13)
        refuse('Pick a piece and where it goes');
      const moves = legalMoves(s.board, s.turn);
      const play = moves.find((m) => samePath(path, m.path));
      if (!play)
        refuse(
          moves[0].taken.length ? 'You must jump, and keep jumping' : "That move isn't allowed",
        );
      advance(s, play);
    },
  },
  end: (s) => {
    if (s.over === 'win') return { winners: [s.turn] };
    if (s.over === 'repeat') return { winners: [], label: 'Draw by repetition' };
    if (s.over === 'quiet')
      return { winners: [], label: 'Draw after 30 moves each without progress' };
    return null;
  },
  bot: (s, { strength, random }) => ['move', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

const rank = (p: number) => (isOfficer(p) ? 'officer' : 'soldier');

/** `2 soldiers and 1 officer` */
function group(pieces: number[]) {
  const o = pieces.filter(isOfficer).length;
  const s = pieces.length - o;
  return [s && `${s} soldier${s > 1 ? 's' : ''}`, o && `${o} officer${o > 1 ? 's' : ''}`]
    .filter(Boolean)
    .join(' and ');
}

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const { board, turn, last, over, quiet } = state;
  const table = useTable();
  const send = useSend();
  const [look, setLook] = useDraft(-1);
  const moves = table.active ? legalMoves(board, turn) : [];
  const mustJump = moves.length > 0 && moves[0].taken.length > 0;
  const sel = useChain(moves, (m) => send(() => move('move', m.path)));
  const mid = sel.chosen.length > 1;

  // Partway through a chain, show the captures made so far.
  const shown =
    mid && sel.along
      ? apply(
          board.slice(),
          { path: sel.chosen, taken: sel.along.taken.slice(0, sel.chosen.length - 1) },
          false,
        )
      : board;

  const inside = (col: number[]) => {
    const seat = side(col);
    const mine = col.filter((p) => owner(p) === seat);
    const held = col.filter((p) => owner(p) !== seat);
    const own = `${table.whose(seat)} ${group(mine)}`;
    return held.length ? `${own} over ${group(held)} held prisoner` : own;
  };
  const origin = mid ? sel.chosen[0] : sel.from;
  const seen = look >= 0 ? look : sel.from !== null ? sel.from : -1;
  const seenCol = seen >= 0 ? shown[seen] : [];

  const press = (i: number) => {
    if (sel.cell(i).disabled) {
      sel.clear();
      setLook(look === i ? -1 : i);
      return;
    }
    setLook(-1);
    sel.pick(i);
  };

  const mover = over ? turn : 1 - turn;
  let news = '';
  if (state.freed) news = `${table.say(mover, 'freed', 'freed')} ${state.freed}. `;
  else if (state.took > 1) news = `${table.say(mover, 'took', 'took')} ${state.took}. `;
  else if (state.promoted) news = 'A soldier became an officer. ';

  let hint: string;
  if (over === 'win')
    hint = tally(board, 1 - turn).free
      ? `${table.say(1 - turn, 'have', 'has')} no moves left.`
      : `${table.say(1 - turn, 'have', 'has')} no free pieces left.`;
  else if (over === 'repeat') hint = 'The same position came up three times.';
  else if (over === 'quiet') hint = 'Thirty moves each without progress.';
  else if (result) hint = 'The game is over.';
  else if (look >= 0) hint = `${inside(seenCol)}.`;
  else if (!table.active) hint = table.waiting;
  else if (mid) hint = 'Keep jumping.';
  else if (seenCol.length > 1) hint = `${inside(seenCol)}.`;
  else if (origin !== null) hint = mustJump ? 'Choose where to land.' : 'Choose a square.';
  else if (mustJump) hint = `${news || `${table.turnOf(turn)} `}You must jump.`;
  else if (quiet >= QUIET_LIMIT - 20)
    hint = `Draw after ${QUIET_LIMIT - quiet} more moves without progress.`;
  else if (!last.length) hint = `${table.turnOf(turn)} Move a soldier diagonally forward.`;
  else hint = `${news}${table.turnOf(turn)}${news ? '' : ' Choose a piece.'}`;
  if (table.shared && mustJump && origin === null && look < 0)
    hint = `${news}${table.name(turn)} must jump.`;

  const counts = [0, 1].map((seat) => tally(shown, seat));

  return (
    <Board accent="stone">
      <Seats
        scores={counts.map((c) => c.free)}
        notes={counts.map((c) => (c.held ? `free, ${c.held} captured` : 'free pieces'))}
      />
      <Grid
        columns={7}
        look="framed"
        gap={2}
        maxCell={78}
        label="Board"
        className="l-board"
        flip={table.bottom === 1}
        paths={mid ? [sel.chosen.slice(-2)] : last.length ? [last] : []}
        onCell={press}
        onKey={(k) => {
          if (k !== 'Escape' || (sel.from === null && look < 0)) return false;
          sel.clear();
          setLook(-1);
          return true;
        }}
        cell={(i): Cell => {
          if (i % 2) return { disabled: true, className: 'l-gap', label: `${G.name(i)}, unused` };
          const col = shown[i];
          const c = sel.cell(i);
          const target = c.mark !== undefined;
          const ready = mustJump && sel.from === null && !c.disabled;
          const peek = !!c.disabled && col.length > 1 && !mid && !result;
          let what = 'empty';
          if (col.length === 1) what = `${table.whose(side(col))} ${rank(col[0])}`;
          else if (col.length)
            what = `${table.whose(side(col))} ${rank(top(col))} on a column: ${inside(col)}`;
          const words = [G.name(i), what];
          if (target) words.push(mustJump ? 'jump here' : 'move here');
          else if (ready) words.push('can jump');
          return {
            ...c,
            disabled: c.disabled && !peek,
            selected: c.selected || look === i || undefined,
            mark: target && mustJump ? 'ring' : c.mark,
            tone: ready ? 'hold' : undefined,
            last: !mid && last.includes(i),
            label: words.join(', '),
            content: col.length ? (
              <Tower marked layers={col.map((p) => ({ seat: owner(p), striped: isOfficer(p) }))}>
                {isOfficer(top(col)) ? <Figure name="star" /> : undefined}
              </Tower>
            ) : null,
          };
        }}
      />
      <Status turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
