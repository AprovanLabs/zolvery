import {
  Board,
  type Cell,
  defineGame,
  Grid,
  refuse,
  Seats,
  Token,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  ATTACK,
  ATTACKER,
  board,
  type Cells,
  caught,
  count,
  DEFEND,
  decide,
  type Ending,
  fingerprint,
  isCorner,
  isRestricted,
  KING,
  movesOf,
  N,
  opening,
  play,
  type Step,
  sideOf,
  THRONE,
  targets,
} from './tafl';
import './style.css';

/** Plies without a capture, and in all, before a draw. */
export const QUIET = 100;
export const LONGEST = 300;

export interface State {
  cells: number[];
  /** The seat that attacks. */
  attacker: number;
  side: number;
  plies: number;
  /** Positions since the last capture. */
  seen: string[];
  last: { from: number; to: number; taken: number[] } | null;
  over: { ending: Ending; side: number | null } | null;
}

export const seatOf = (s: State, side: number) => (side === ATTACK ? s.attacker : 1 - s.attacker);

export const game = defineGame({
  name: 'Viking Chess',
  description: 'Hnefatafl. Trap the king, or lead him safely to a corner.',
  seats: 2,
  settings: {
    side: {
      type: 'choice',
      label: 'First player',
      description:
        "Your side against the computer. With others, it's the side of whoever sits first.",
      default: 'attack',
      options: [
        { value: 'attack', label: 'Attacks' },
        { value: 'defend', label: 'Defends the king' },
        { value: 'random', label: 'Draws lots' },
      ],
    },
  },
  setup: ({ settings, random }): State => {
    const cells = opening();
    const attacker =
      settings.side === 'random' ? random.int(0, 1) : settings.side === 'defend' ? 1 : 0;
    return {
      cells,
      attacker,
      side: ATTACK,
      plies: 0,
      seen: [fingerprint(cells, ATTACK)],
      last: null,
      over: null,
    };
  },
  turn: (s) => seatOf(s, s.side),
  moves: {
    slide(s, step: Step) {
      if (!step || typeof step !== 'object' || !board.isCell(step.from) || !board.isCell(step.to))
        refuse('Pick two squares on the board');
      const { from, to } = step;
      const b = s.cells;
      const p = b[from];
      if (sideOf(p) !== s.side) refuse('Pick one of your own pieces');
      if (!targets(b, from).includes(to))
        refuse(
          isRestricted(to) && p !== KING
            ? 'Only the king may stop there'
            : 'Pieces move in a straight line over empty squares',
        );
      const taken = play(b, from, to);
      s.last = { from, to, taken };
      s.plies++;
      const ending = decide(b, s.side, b.indexOf(KING));
      if (ending) {
        s.over = { ending, side: s.side };
        return;
      }
      s.side = 1 - s.side;
      const mark = fingerprint(b, s.side);
      if (taken.length) s.seen = [mark];
      else s.seen.push(mark);
      if (s.seen.filter((x) => x === mark).length >= 3) s.over = { ending: 'repeated', side: null };
      else if (s.seen.length > QUIET) s.over = { ending: 'quiet', side: null };
      else if (s.plies >= LONGEST) s.over = { ending: 'long', side: null };
    },
  },
  end: (s) => (s.over ? { winners: s.over.side === null ? [] : [seatOf(s, s.over.side)] } : null),
  bot: (s, { strength, random }) => ['slide', choose(s.cells, s.side, s.seen, strength, random)],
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

const NAMES = ['', 'attacker', 'defender', 'king'];

const ENDINGS: Record<Ending, string> = {
  escaped: 'The king escaped to a corner.',
  captured: 'The king is captured.',
  encircled: 'The attackers closed the ring.',
  stuck: 'No moves left.',
  repeated: 'The same position came up three times.',
  quiet: 'Fifty moves each without a capture.',
  long: 'A hundred and fifty moves each.',
};

function Piece({ p, seat }: { p: number; seat: number }) {
  if (p === KING)
    return (
      <Token seat={seat} className="v-king">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 18 3 7l5 4 4-7 4 7 5-4-1 11z" />
        </svg>
      </Token>
    );
  return p === ATTACKER ? (
    <Token seat={seat} shape="diamond" className="v-attacker" />
  ) : (
    <Token seat={seat} />
  );
}

/** Whether moving from `from` to `to` takes a piece. */
function takes(b: Cells, from: number, to: number) {
  const c = b.slice();
  c[to] = c[from];
  c[from] = 0;
  return [0, 1, 2, 3].some((d) => caught(c, to, d) >= 0);
}

export default function View({ state, seats, result, move }: ViewProps<typeof game>) {
  const { cells, side, last, over } = state;
  const { active: live, turnOf } = useTable();
  const send = useSend();
  const sel = useMove(live ? movesOf(cells, side) : [], (m) => send(() => move('slide', m)));
  const mover = seatOf(state, side);
  const king = cells.indexOf(KING);

  let hint: string;
  if (over?.ending === 'stuck')
    hint = `The ${over.side === ATTACK ? 'defenders' : 'attackers'} have no moves left.`;
  else if (over) hint = ENDINGS[over.ending];
  else if (result) hint = 'The battle is over.';
  else if (!live) hint = `${seats[mover].name} is thinking…`;
  else if (sel.from !== null) hint = `Choose where the ${NAMES[cells[sel.from]]} goes.`;
  else {
    const goal = side === ATTACK ? 'Trap the king.' : 'Get the king to a corner.';
    const took = last?.taken.length ?? 0;
    const news = took ? `${took === 1 ? 'A piece' : `${took} pieces`} taken. ` : '';
    hint = `${news || `${turnOf(mover)} `}${goal}`;
  }

  const scores = [0, 1].map((seat) => {
    const s = seat === state.attacker ? ATTACK : DEFEND;
    return (
      <span key={seat} className="v-side" title={s === ATTACK ? 'Attackers' : 'Defenders'}>
        <Piece p={s === ATTACK ? ATTACKER : KING} seat={seat} />
        <span className="v-hidden">{s === ATTACK ? 'Attackers' : 'Defenders'}, </span>
        {count(cells, s)}
      </span>
    );
  });

  return (
    <Board fill className="viking">
      <Seats scores={scores} />
      <Grid
        columns={N}
        className="v-board"
        label="Hnefatafl board"
        maxCell={44}
        onCell={sel.pick}
        paths={last ? [[last.from, last.to]] : []}
        onKey={(k) => {
          if (k === 'Escape' && sel.from !== null) {
            sel.clear();
            return true;
          }
        }}
        cell={(c): Cell => {
          const p = cells[c];
          const pick = sel.cell(c);
          const target = pick.mark === 'dot';
          const strike = target && takes(cells, sel.from!, c);
          const special = isRestricted(c);
          const place = c === THRONE ? 'throne' : isCorner(c) ? 'corner' : '';
          let tone: Cell['tone'];
          if (over && c === king)
            tone = over.side === null ? undefined : over.side === DEFEND ? 'good' : 'bad';
          else if (last && (c === last.from || c === last.to)) tone = 'soft';
          else if (special) tone = 'dark';
          const words = [
            board.name(c),
            place,
            NAMES[p],
            target && (strike ? 'capture' : 'move here'),
          ];
          return {
            ...pick,
            mark: strike ? 'ring' : pick.mark,
            tone,
            won: tone === 'good',
            label: words.filter(Boolean).join(', '),
            className: special ? 'v-special' : undefined,
            content: p ? (
              <Piece p={p} seat={seatOf(state, sideOf(p))} />
            ) : last?.taken.includes(c) ? (
              <span className="v-taken" />
            ) : null,
          };
        }}
      />
      <p className="v-hint" role="status">
        {hint}
      </p>
    </Board>
  );
}
