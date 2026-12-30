import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  type Outcome,
  refuse,
  Seats,
  useMove,
  type ViewProps,
} from 'zolvery';
import { accepts, choose } from './bot';
import {
  BLACK,
  BOARD,
  cellOf,
  flagOf,
  fromOf,
  KING,
  moveName,
  PASSANT,
  Position,
  promoOf,
  squareOf,
  toOf,
} from './chess';
import {
  actor,
  advance,
  ENDINGS,
  earlier,
  isMoveName,
  newMatch,
  type State,
  seatOf,
} from './match';
import { ChessPiece, NAMES } from './pieces';
import './style.css';

const noOffer = (s: State) => {
  if (s.offer === 'open') refuse('Wait for an answer to the draw offer');
};

export const game = defineGame({
  name: 'Chess',
  description: 'The classic game of kings, with every rule in play.',
  seats: 2,
  settings: {
    color: {
      type: 'choice',
      label: 'First player plays',
      default: 'white',
      options: [
        { value: 'white', label: 'White' },
        { value: 'black', label: 'Black' },
        { value: 'random', label: 'Random' },
      ],
    },
  },
  setup: ({ settings, random }): State =>
    newMatch(settings.color === 'random' ? random.int(0, 1) : settings.color === 'black' ? 1 : 0),
  turn: actor,
  moves: {
    move(s, name: string) {
      noOffer(s);
      if (!isMoveName(name)) refuse('Give a move such as e2e4');
      if (!advance(s, name)) refuse("That move isn't allowed");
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
    claim(s) {
      noOffer(s);
      if (!s.claim) refuse('There is no draw to claim');
      s.end = { winner: null, why: s.claim };
    },
    resign(s, _, { seat }) {
      noOffer(s);
      s.end = { winner: 1 - seat, why: 'resigned' };
    },
  },
  end: ({ end }) => (end ? { winners: end.winner === null ? [] : [end.winner] } : null),
  bot(s, { strength, random }) {
    const pos = new Position(s.fen);
    if (s.offer === 'open') return ['answer', accepts(pos, strength, earlier(s), random)];
    const m = choose(pos, strength, earlier(s), random, !!s.claim);
    return m === null ? ['claim'] : ['move', moveName(m)];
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

interface Step {
  from: number;
  to: number;
  name: string;
  promo: number;
  takes: boolean;
}

const POINTS = [0, 1, 3, 3, 5, 9, 0];
const COLORS = ['White', 'Black'];
const describe = (p: number) => `${COLORS[p >> 3].toLowerCase()} ${NAMES[p & 7]}`;

/** Material lead for white, in pawns. */
function lead(pos: Position) {
  let n = 0;
  for (let k = 1; k < KING; k++) n += POINTS[k] * (pos.count[k] - pos.count[k | 8]);
  return n;
}

/** Where each piece that just moved came from. */
function slides(pos: Position, last: string | null) {
  const out = new Map<number, number>();
  if (!last) return out;
  const from = BOARD.parse(last.slice(0, 2));
  const to = BOARD.parse(last.slice(2, 4));
  out.set(to, from);
  if ((pos.board[squareOf(to)] & 7) === KING && Math.abs(to - from) === 2) {
    if (to > from) out.set(from + 1, from + 3);
    else out.set(from - 1, from - 4);
  }
  return out;
}

export default function View({
  state,
  me,
  seats,
  result,
  move,
  myTurn,
  seq,
}: ViewProps<typeof game>) {
  const pos = useMemo(() => new Position(state.fen), [state.fen]);
  const legal = useMemo<Step[]>(
    () =>
      pos.legal().map((m) => ({
        from: cellOf(fromOf(m)),
        to: cellOf(toOf(m)),
        name: moveName(m),
        promo: promoOf(m),
        takes: !!pos.board[toOf(m)] || flagOf(m) === PASSANT,
      })),
    [pos],
  );
  const [opened] = useState(seq);
  const [panel, setPanel] = useState<{ seq: number; promote?: Step[]; quit?: boolean } | null>(
    null,
  );
  const open = panel?.seq === seq ? panel : null;
  const busy = useRef(false);
  const picker = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);

  const active = myTurn && !result;
  const offered = state.offer === 'open' && !result;
  const playing = active && !offered;
  const shared = seats.filter((s) => s.local).length > 1;
  const flip = !shared && me !== null && me !== state.white;
  const mover = seatOf(state, pos.side);
  const check = pos.inCheck();

  const send = async (go: () => Promise<Outcome>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await go();
    } finally {
      busy.current = false;
      setPanel(null);
    }
  };
  const play = (m: Step) => send(() => move('move', m.name));
  const sel = useMove(playing && !open?.promote ? legal : [], play, (promote) =>
    setPanel({ seq, promote }),
  );

  const promoting = !!open?.promote;
  useEffect(() => {
    if (promoting) picker.current?.querySelector('button')?.focus();
  }, [promoting]);
  const cancel = () => {
    const back = open?.promote?.[0].from;
    setPanel(null);
    if (back !== undefined)
      board.current?.querySelector<HTMLElement>(`[data-cell="${back}"]`)?.focus();
  };

  const moved = seq > opened ? slides(pos, state.last) : null;
  const last = state.last
    ? [BOARD.parse(state.last.slice(0, 2)), BOARD.parse(state.last.slice(2, 4))]
    : [];
  const king = cellOf(pos.kings[pos.side]);

  const cell = (i: number): Cell => {
    const p = pos.board[squareOf(i)];
    const base = sel.cell(i);
    const target = base.mark ? legal.find((m) => m.from === sel.from && m.to === i) : undefined;
    const checked = check && i === king;
    const label = [BOARD.name(i)];
    if (p) label.push(describe(p));
    if (checked) label.push('in check');
    if (target) label.push(target.takes ? 'capture here' : 'move here');
    const was = moved?.get(i);
    const dir = flip ? -1 : 1;
    return {
      ...base,
      mark: target ? (target.takes ? 'ring' : 'dot') : undefined,
      tone: checked && !base.selected ? 'bad' : undefined,
      className: last.includes(i) ? 'c-last' : undefined,
      label: label.join(', '),
      content: p ? (
        <span
          key={was === undefined ? 'still' : state.last}
          className="c-man"
          data-slide={was === undefined ? undefined : true}
          style={
            was === undefined
              ? undefined
              : ({
                  '--dx': (BOARD.col(was) - BOARD.col(i)) * dir,
                  '--dy': (BOARD.row(was) - BOARD.row(i)) * dir,
                } as CSSProperties)
          }
        >
          <ChessPiece piece={p} />
        </span>
      ) : undefined,
    };
  };

  const name = (seat: number) => seats[seat].name;
  const who = (seat: number) => (!shared && seat === me ? 'You' : name(seat));
  const ahead = lead(pos);

  let hint: string;
  if (result) {
    const end = state.end;
    if (!end) hint = '';
    else if (end.why === 'resigned') hint = `${who(1 - end.winner!)} resigned.`;
    else if (end.why === 'checkmate') hint = `Checkmate. ${COLORS[pos.side ^ 1]} wins.`;
    else hint = ENDINGS[end.why];
  } else if (offered) {
    if (active)
      hint = shared
        ? `${name(mover)} offers a draw. ${name(1 - mover)}, accept?`
        : `${name(mover)} offers a draw.`;
    else hint = `Draw offered. Waiting for ${name(1 - mover)}…`;
  } else if (open?.quit) hint = shared ? `${name(mover)}, resign this game?` : 'Resign this game?';
  else if (promoting) hint = 'Choose a piece for your pawn.';
  else if (!active)
    hint = `${check ? 'Check! ' : ''}${name(mover)} is ${seats[mover].bot ? 'thinking' : 'playing'}…`;
  else if (state.offer === 'declined') hint = `${name(1 - mover)} declined the draw.`;
  else if (state.claim === 'repetition') hint = 'Threefold repetition. You may claim a draw.';
  else if (state.claim === 'fifty') hint = 'Fifty-move rule. You may claim a draw.';
  else if (check) hint = `Check! ${shared ? `${name(mover)}, protect` : 'Protect'} your king.`;
  else if (sel.from !== null) hint = 'Choose where to move.';
  else hint = shared ? `${name(mover)}'s turn (${COLORS[pos.side]}).` : 'Your turn. Pick a piece.';

  return (
    <Board className="chess" width={540}>
      <Seats
        scores={seats.map(({ seat }) => {
          const side = seat === state.white ? 0 : BLACK;
          const up = side ? -ahead : ahead;
          return (
            <span
              className="c-side"
              role="img"
              aria-label={up > 0 ? `${COLORS[side]}, ahead by ${up}` : COLORS[side]}
            >
              {up > 0 && <small>+{up}</small>}
              <ChessPiece piece={KING | (side << 3)} />
            </span>
          );
        })}
      />

      <div className="c-table" ref={board}>
        <Grid
          columns={8}
          look="checkered"
          coords
          flip={flip}
          label="Chessboard"
          onCell={sel.pick}
          onKey={(k) => {
            if (k !== 'Escape' || sel.from === null) return;
            sel.clear();
            return true;
          }}
          cell={cell}
        />
        {open?.promote && (
          <div
            className="c-promote"
            role="dialog"
            aria-label="Promote pawn"
            ref={picker}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel();
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              const all = [...e.currentTarget.querySelectorAll('button')];
              const at = all.indexOf(document.activeElement as HTMLButtonElement);
              all[(at + step + all.length) % all.length].focus();
            }}
          >
            <div className="c-card">
              <div>
                {[5, 4, 3, 2].map((k) => {
                  const m = open.promote!.find((x) => x.promo === k)!;
                  return (
                    <Button key={k} aria-label={`Promote to ${NAMES[k]}`} onClick={() => play(m)}>
                      <ChessPiece piece={k | (pos.side << 3)} />
                    </Button>
                  );
                })}
              </div>
              <Button onClick={cancel}>Cancel</Button>
            </div>
          </div>
        )}
      </div>

      <div className="c-below">
        {hint && (
          <p className="c-hint" role="status" data-alert={(check && !result) || undefined}>
            {hint}
          </p>
        )}
        {!result && me !== null && (
          <div className="c-actions">
            {offered && active ? (
              <>
                <Button primary onClick={() => send(() => move('answer', true))}>
                  Accept draw
                </Button>
                <Button onClick={() => send(() => move('answer', false))}>Keep playing</Button>
              </>
            ) : open?.quit ? (
              <>
                <Button primary onClick={() => send(() => move('resign'))}>
                  Yes, resign
                </Button>
                <Button onClick={cancel}>Keep playing</Button>
              </>
            ) : (
              <>
                {state.claim && playing && !promoting ? (
                  <Button primary onClick={() => send(() => move('claim'))}>
                    Claim draw
                  </Button>
                ) : (
                  <Button
                    disabled={!playing || promoting || !!state.offer}
                    onClick={() => send(() => move('offer'))}
                  >
                    Offer draw
                  </Button>
                )}
                <Button
                  disabled={!playing || promoting}
                  onClick={() => setPanel({ seq, quit: true })}
                >
                  Resign
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </Board>
  );
}
