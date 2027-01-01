import { useMemo, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Choice,
  Controls,
  defineGame,
  Grid,
  Panel,
  refuse,
  Seats,
  useDraft,
  useKeys,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  BOARD,
  crossed,
  fromOf,
  GENERAL,
  inCheck,
  kindOf,
  pack,
  SOLDIER,
  sideOf,
  toOf,
} from './board';
import { accepts, choose } from './bot';
import {
  actor,
  advance,
  allowed,
  type Ending,
  newMatch,
  POINTS,
  type State,
  seatOf,
} from './match';
import { GUIDE, HOW, Man, NAMES, SIDES } from './pieces';
import './style.css';

const noOffer = (s: State) => {
  if (s.offer === 'open') refuse('Wait for an answer to the draw offer');
};

export const game = defineGame({
  name: 'Chinese Chess',
  description: 'Xiangqi. Fire cannons, cross the river, and trap the general.',
  seats: 2,
  settings: {
    color: {
      type: 'choice',
      label: 'First player plays',
      description:
        "Your side against the computer. With others, it's the side of whoever sits first.",
      default: 'red',
      options: [
        { value: 'red', label: 'Red' },
        { value: 'black', label: 'Black' },
        { value: 'random', label: 'Random' },
      ],
    },
  },
  setup: ({ settings, random }) =>
    newMatch(settings.color === 'random' ? random.int(0, 1) : settings.color === 'black' ? 1 : 0),
  turn: actor,
  moves: {
    move(s, step: { from: number; to: number }) {
      noOffer(s);
      if (!step || typeof step !== 'object' || !BOARD.isCell(step.from) || !BOARD.isCell(step.to))
        refuse('Pick two points on the board');
      const m = pack(step.from, step.to);
      if (s.banned.includes(m)) refuse(`You can't keep ${s.fault} forever. Try another move`);
      if (!allowed(s).includes(m)) refuse("That move isn't allowed");
      advance(s, m);
    },
    offer(s) {
      noOffer(s);
      if (s.offer) refuse('You already offered a draw this turn');
      s.offer = 'open';
    },
    answer(s, yes: boolean) {
      if (s.offer !== 'open') refuse('Nobody has offered a draw');
      if (typeof yes !== 'boolean') refuse('Accept or decline the draw');
      if (yes) {
        s.offer = null;
        s.end = { winner: null, why: 'agreed' };
      } else s.offer = 'declined';
    },
    resign(s, _, { seat }) {
      noOffer(s);
      s.end = { winner: 1 - seat, why: 'resigned' };
    },
  },
  end: ({ end }) => (end ? { winners: end.winner === null ? [] : [end.winner] } : null),
  bot(s, { strength, random }) {
    if (s.offer === 'open') return ['answer', accepts(s, strength, random)];
    const m = choose(s, strength, random);
    return m === null ? ['offer'] : ['move', { from: fromOf(m), to: toOf(m) }];
  },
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

const ENDINGS: Record<Ending, string> = {
  checkmate: 'Checkmate.',
  stalemate: 'No legal moves left.',
  resigned: 'Resigned.',
  checking: 'No move left but endless checks.',
  chasing: 'No move left but an endless chase.',
  repeated: 'The same position came up three times.',
  quiet: '60 moves each without a capture.',
  bare: 'Neither side has an attacking piece left.',
  long: '200 moves each. The game is drawn.',
  agreed: 'Both players agreed to a draw.',
};

// Rows, columns broken by the river, and the crosses in both palaces.
const LINES: [number, number][] = [];
for (let r = 0; r < 10; r++) LINES.push([BOARD.at(r, 0), BOARD.at(r, 8)]);
for (let c = 0; c < 9; c++)
  if (c === 0 || c === 8) LINES.push([c, BOARD.at(9, c)]);
  else LINES.push([c, BOARD.at(4, c)], [BOARD.at(5, c), BOARD.at(9, c)]);
for (const r of [0, 7])
  LINES.push([BOARD.at(r, 3), BOARD.at(r + 2, 5)], [BOARD.at(r, 5), BOARD.at(r + 2, 3)]);

const step = (m: number) => ({ from: fromOf(m), to: toOf(m) });

/** Red's lead in soldiers. */
function lead(b: number[]) {
  let n = 0;
  b.forEach((p, i) => {
    if (!p) return;
    const v = kindOf(p) === SOLDIER && crossed(i, sideOf(p)) ? 2 : POINTS[kindOf(p)];
    n += sideOf(p) ? -v : v;
  });
  return n;
}

export default function View({ state, me, seats, result, move }: ViewProps<typeof game>) {
  const { board, side } = state;
  const table = useTable();
  const { active, shared } = table;
  const send = useSend();
  const [quit, setQuit] = useDraft(false);
  const [look, setLook] = useDraft<{ at: number; banned?: boolean } | null>(null);
  const [guide, setGuide] = useState(false);
  const [hanzi, setHanzi] = useState(false);

  const moves = useMemo(() => allowed(state).map(step), [state]);
  const offered = state.offer === 'open' && !result;
  const playing = active && !offered;
  const reading = guide && !result && !(offered && active);
  useKeys(
    reading
      ? (k) => {
          if (k !== 'Escape') return;
          setGuide(false);
          return true;
        }
      : undefined,
  );
  const sel = useMove(playing ? moves : [], (m) => send(() => move('move', m)));
  const mover = seatOf(state, side);
  const check = inCheck(board, side);
  const king = board.indexOf(GENERAL | (side << 3));
  const last = state.last === null ? [] : [fromOf(state.last), toOf(state.last)];
  const banned = (i: number) => sel.from !== null && state.banned.includes(pack(sel.from, i));
  const stuck = (i: number) =>
    playing && !!board[i] && sideOf(board[i]) === side && !moves.some((m) => m.from === i);

  const press = (i: number) => {
    if (banned(i)) {
      setLook({ at: i, banned: true });
      return;
    }
    setQuit(false);
    if (board[i] && sel.cell(i).disabled) {
      sel.clear();
      setLook(look?.at === i ? null : { at: i });
      return;
    }
    setLook(null);
    sel.pick(i);
  };

  const cell = (i: number): Cell => {
    const p = board[i];
    const base = sel.cell(i);
    const no = banned(i);
    const checked = check && i === king;
    const label = [BOARD.name(i)];
    if (p) label.push(`${SIDES[sideOf(p)].toLowerCase()} ${NAMES[kindOf(p)].toLowerCase()}`);
    if (checked) label.push('in check');
    if (base.mark) label.push(p ? 'capture here' : 'move here');
    if (no) label.push('not allowed');
    return {
      ...base,
      selected: base.selected || (look?.at === i && !look.banned) || undefined,
      disabled: base.disabled && !p && !no,
      mark: no ? 'cross' : base.mark && p ? 'ring' : base.mark,
      tone: no || (checked && !base.selected) ? 'bad' : undefined,
      last: last.includes(i),
      label: label.join(', '),
      piece: p || false,
      won:
        !!result &&
        !!state.end &&
        state.end.winner !== null &&
        p === (GENERAL | ((state.end.winner === state.red ? 0 : 1) << 3)),
      content: p ? <Man piece={p} hanzi={hanzi} /> : undefined,
    };
  };

  const name = (seat: number) => seats[seat].name;
  const shown = sel.from ?? (look && !look.banned ? look.at : null);
  let hint: string;
  if (result) {
    const end = state.end;
    if (!end) hint = '';
    else if (end.why === 'resigned') hint = `${table.name(1 - end.winner!)} resigned.`;
    else hint = ENDINGS[end.why];
  } else if (reading) hint = 'Tap any piece on the board to see how it moves.';
  else if (offered) {
    if (!active) hint = `Draw offered. Waiting for ${name(1 - mover)}…`;
    else if (shared) hint = `${name(mover)} offers a draw. ${name(1 - mover)}, accept?`;
    else hint = `${name(mover)} offers a draw.`;
  } else if (quit) hint = shared ? `${name(mover)}, resign this game?` : 'Resign this game?';
  else if (look?.banned) hint = `You can't keep ${state.fault} forever. Try another move.`;
  else if (shown !== null) {
    const k = kindOf(board[shown]);
    const why = stuck(shown) ? (check ? " Can't help now." : " Can't move now.") : '';
    hint = `${NAMES[k]}: ${HOW[k]}${why}`;
  } else if (!active) hint = `${check ? 'Check! ' : ''}${table.waiting}`;
  else if (state.offer === 'declined') hint = `${name(1 - mover)} declined the draw.`;
  else if (state.fault) hint = `You can't keep ${state.fault} forever. Try another move.`;
  else if (check) hint = `Check! ${shared ? `${name(mover)}, protect` : 'Protect'} your general.`;
  else hint = `${table.turnOf(mover)} Pick a piece.`;

  const ahead = lead(board);
  const mine = table.bottom === state.red ? 0 : 8;

  return (
    <Board className="xiangqi" accent="sand" width={520}>
      <Seats
        scores={seats.map(({ seat }) => {
          const s = seat === state.red ? 0 : 1;
          const up = s ? -ahead : ahead;
          return (
            <span
              className="x-side"
              role="img"
              aria-label={up > 0 ? `${SIDES[s]}, ahead by ${up}` : SIDES[s]}
            >
              {up > 0 && <small>+{up}</small>}
              <Man piece={GENERAL | (s << 3)} hanzi={hanzi} size={28} />
            </span>
          );
        })}
      />

      <div className="x-table">
        <div inert={reading}>
          <Grid
            columns={9}
            rows={10}
            points={LINES}
            flip={table.bottom !== state.red}
            label="Chinese chess board"
            onCell={press}
            onKey={(k) => {
              if (k !== 'Escape' || (sel.from === null && !look)) return;
              sel.clear();
              setLook(null);
              return true;
            }}
            cell={cell}
            paths={last.length ? [last] : []}
          />
        </div>
        {reading && (
          <div className="x-guide">
            <Panel title="How pieces move" className="z-appear">
              <ul>
                {GUIDE.map((k) => (
                  <li key={k}>
                    <Man piece={k | mine} hanzi={hanzi} />
                    <span>
                      <b>{NAMES[k]}</b> {HOW[k]}
                    </span>
                  </li>
                ))}
              </ul>
              <Choice
                label="Piece style"
                options={[
                  { value: 'art', label: 'Pictures' },
                  { value: 'hanzi', label: 'Characters' },
                ]}
                value={hanzi ? 'hanzi' : 'art'}
                onChange={(v) => setHanzi(v === 'hanzi')}
              />
            </Panel>
          </div>
        )}
      </div>

      <Controls status={hint} className={check && !result && !reading ? 'x-alert' : undefined}>
        {offered && active ? (
          <>
            <Button primary onClick={() => send(() => move('answer', true))}>
              Accept draw
            </Button>
            <Button onClick={() => send(() => move('answer', false))}>Keep playing</Button>
          </>
        ) : quit ? (
          <>
            <Button primary onClick={() => send(() => move('resign'))}>
              Yes, resign
            </Button>
            <Button onClick={() => setQuit(false)}>Keep playing</Button>
          </>
        ) : (
          <>
            <Button
              onClick={() => {
                sel.clear();
                setLook(null);
                setQuit(false);
                setGuide(!guide);
              }}
            >
              {guide ? 'Back to board' : 'Pieces'}
            </Button>
            {me !== null && (
              <>
                <Button
                  disabled={!playing || !!state.offer}
                  onClick={() => {
                    setGuide(false);
                    send(() => move('offer'));
                  }}
                >
                  Offer draw
                </Button>
                <Button
                  disabled={!playing}
                  onClick={() => {
                    setGuide(false);
                    setQuit(true);
                  }}
                >
                  Resign
                </Button>
              </>
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
