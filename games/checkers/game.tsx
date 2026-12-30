import { Fragment, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  refuse,
  Seats,
  Token,
  useMove,
  type ViewProps,
} from 'zolvery';
import {
  advance,
  count,
  EMPTY,
  G,
  isKing,
  legalMoves,
  man,
  owner,
  type Play,
  QUIET_LIMIT,
  samePath,
  start,
} from './board';
import { choose } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Checkers',
  description: 'Jump, crown your kings, and leave no moves.',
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
      return { winners: [], label: 'Draw after 40 moves each without progress' };
    return null;
  },
  bot: (s, { strength, random }) => ['move', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Wins this week',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

function Piece({ piece }: { piece: number }) {
  const seat = owner(piece);
  return (
    <Token seat={seat} className="c-piece">
      {isKing(piece) ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 18 2.5 7l5.5 4.5L12 5l4 6.5L21.5 7 20 18z" />
        </svg>
      ) : (
        <i className="c-mark" data-seat={seat} />
      )}
    </Token>
  );
}

interface Choice {
  /** Where the move began, even partway through a chain of jumps. */
  from: number;
  to: number;
  path: number[];
  done: boolean;
}

const end = (path: number[]) => path[path.length - 1];
const follows = (m: Play, chain: number[]) => chain.every((sq, i) => m.path[i] === sq);

/** The next landing of each move, and the end of any chain that only one path reaches. */
function choices(moves: Play[], k: number): Choice[] {
  const out: Choice[] = [];
  const taken = (from: number, to: number) => out.some((c) => c.from === from && c.to === to);
  for (const { path } of moves) {
    const [from, to] = [path[0], path[k]];
    if (!taken(from, to))
      out.push({ from, to, path: path.slice(0, k + 1), done: path.length === k + 1 });
  }
  for (const m of moves) {
    const from = m.path[0];
    const to = end(m.path);
    if (to === from || to === m.path[k - 1] || taken(from, to)) continue;
    if (moves.some((o) => o !== m && o.path[0] === from && end(o.path) === to)) continue;
    out.push({ from, to, path: m.path, done: true });
  }
  return out;
}

export default function View({ state, seats, result, move, myTurn, seq }: ViewProps<typeof game>) {
  const { board, turn, last, quiet } = state;
  const active = myTurn && !result;
  const local = seats.filter((s) => s.local);
  const shared = local.length > 1;
  const moves = active ? legalMoves(board.slice(), turn) : [];
  const mustJump = moves.length > 0 && moves[0].taken.length > 0;

  const [draft, setDraft] = useState<{ seq: number; path: number[] }>({ seq, path: [] });
  const chain = draft.seq === seq && active ? draft.path : [];
  const mid = chain.length > 1;
  const open = mid ? moves.filter((m) => follows(m, chain)) : moves;
  const list = choices(open, mid ? chain.length : 1);
  const busy = useRef(false);

  const sel = useMove(list, async (c) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await move('move', c.path);
    } finally {
      busy.current = false;
      setDraft({ seq, path: [] });
    }
  });

  const reset = () => {
    setDraft({ seq, path: [] });
    sel.clear();
  };
  const pick = (i: number) => {
    const c = list.find((x) => x.from === sel.from && x.to === i);
    if (c && !c.done) setDraft({ seq, path: c.path });
    else if (mid && !c) reset();
    else sel.pick(i);
  };

  // Partway through a chain, the piece shows where it has reached.
  const held = mid ? end(chain) : sel.from;
  const jumped = mid && open[0] ? open[0].taken.slice(0, chain.length - 1) : [];
  const shown = (i: number) =>
    !mid ? board[i] : i === held ? board[chain[0]] : i === chain[0] ? EMPTY : board[i];

  const cell = (i: number): Cell => {
    if (!G.dark(i)) return { disabled: true };
    const c = sel.cell(i);
    const p = shown(i);
    const target = c.mark !== undefined;
    const ready = mustJump && held === null && !c.disabled;
    const whose = p === EMPTY ? '' : seats[owner(p)].name;
    const what =
      p === EMPTY
        ? 'empty'
        : `${whose === 'You' ? 'Your' : `${whose}'s`} ${isKing(p) ? 'king' : 'piece'}`;
    const extra = target ? (mustJump ? ', jump here' : ', move here') : ready ? ', can jump' : '';
    return {
      selected: i === held || undefined,
      disabled: !target && (mid ? i !== held : c.disabled),
      mark: target && mustJump ? 'ring' : c.mark,
      className: [
        ready && 'c-ready',
        jumped.includes(i) && 'c-jumped',
        last.includes(i) && 'c-last',
      ]
        .filter(Boolean)
        .join(' '),
      label: `${G.name(i)}, ${what}${extra}`,
      content: p === EMPTY ? null : <Piece piece={p} />,
    };
  };

  const say = (text: string) =>
    shared ? `${seats[turn].name}, ${text}` : text[0].toUpperCase() + text.slice(1);
  let hint = '';
  if (result) {
    if (state.over === 'win')
      hint = count(board, 1 - turn) ? 'No moves left.' : 'Every piece captured.';
  } else if (!active) hint = `${seats[turn].name} is playing…`;
  else if (mid) hint = 'Keep jumping.';
  else if (held !== null) hint = mustJump ? 'Choose where to land.' : 'Choose a square.';
  else if (mustJump) hint = say('you must jump.');
  else if (quiet >= QUIET_LIMIT - 20)
    hint = `Draw after ${QUIET_LIMIT - quiet} more moves without progress.`;
  else hint = shared ? say('move a piece.') : 'Your turn. Choose a piece.';

  return (
    <Board width={480} className="checkers">
      <Seats
        scores={[0, 1].map((s) => (
          <Fragment key={s}>
            <Piece piece={man(s)} />
            {count(board, s)}
          </Fragment>
        ))}
      />
      <Grid
        columns={8}
        look="checkered"
        label="Board"
        className="c-board"
        flip={local.length === 1 && local[0].seat === 1}
        cell={cell}
        onCell={pick}
        onKey={(key) => {
          if (key !== 'Escape' || held === null) return false;
          reset();
          return true;
        }}
      />
      {hint && (
        <p className="c-hint" role="status">
          {hint}
        </p>
      )}
    </Board>
  );
}
