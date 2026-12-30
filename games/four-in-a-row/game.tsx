import { type CSSProperties, useEffect, useRef } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  refuse,
  Seats,
  seatColor,
  Token,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { EMPTY, emptyGrid, G, landing, type State, winningCells } from './grid';
import './style.css';

export const game = defineGame({
  name: 'Four in a Row',
  description: 'Drop tokens down a grid. Four in a line wins.',
  seats: 2,
  setup: (): State => ({ cells: emptyGrid(), turn: 0, drops: 0, last: -1, won: [] }),
  turn: (s) => s.turn,
  moves: {
    drop(s, col: number, { seat }) {
      if (!Number.isInteger(col) || col < 0 || col >= G.cols) refuse('Pick a column on the grid');
      const at = landing(s.cells, col);
      if (at < 0) refuse('That column is full');
      s.cells[at] = seat;
      s.drops++;
      s.last = at;
      s.won = winningCells(s.cells, at);
      if (!s.won.length && s.drops < G.size) s.turn = 1 - seat;
    },
  },
  end: (s) => (s.won.length ? { winners: [s.turn] } : s.drops === G.size ? { winners: [] } : null),
  bot: (s, { seat, strength, random }) => ['drop', choose(s.cells, seat, strength, random)],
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

/** Each seat's token carries its own mark, so color isn't the only difference. */
function Disc({ seat, className }: { seat: number; className?: string }) {
  return (
    <Token seat={seat} className={className}>
      <i className="f-mark" data-seat={seat} />
    </Token>
  );
}

export default function View({ state, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const { cells, turn, last, won } = state;
  const active = myTurn && !result;
  const shared = seats.filter((s) => s.local).length > 1;
  const floor = Array.from({ length: G.cols }, (_, c) => landing(cells, c));
  const busy = useRef(false);

  const drop = async (col: number) => {
    if (!active || busy.current || floor[col] < 0) return;
    busy.current = true;
    try {
      await move('drop', col);
    } finally {
      busy.current = false;
    }
  };

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.key >= '1' && e.key <= '7' && e.key.length === 1) drop(Number(e.key) - 1);
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e);
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, []);

  const cell = (i: number): Cell => {
    const col = G.col(i);
    const v = cells[i];
    const hit = won.includes(i);
    const where = `Column ${col + 1}, row ${G.rows - G.row(i)}`;
    const what = v === EMPTY ? 'empty' : `${seats[v].name}${hit ? ', winning' : ''}`;
    const kind = hit ? 'f-won' : won.length ? 'f-dim' : i === last ? 'f-last' : '';
    return {
      label: `${where}, ${what}`,
      disabled: !active || floor[col] < 0,
      className: `f-c${col} ${i === floor[col] ? 'f-floor' : ''}`,
      content:
        v === EMPTY ? (
          <span className="f-hole" />
        ) : (
          <span className={`f-fall ${kind}`} style={{ '--f-rows': G.row(i) + 1 } as CSSProperties}>
            <Disc seat={v} />
          </span>
        ),
    };
  };

  let hint = '';
  if (result)
    hint = won.length ? 'Four in a row!' : result.forfeit === undefined ? 'The grid is full.' : '';
  else if (!active) hint = `${seats[turn].name} is playing…`;
  else if (shared) hint = `${seats[turn].name}, drop a token.`;
  else hint = 'Your turn. Drop a token.';

  return (
    <Board width={480} className="four">
      <Seats scores={[0, 1].map((s) => <Disc key={s} seat={s} className="f-key" />)} />
      <Grid
        columns={G.cols}
        rows={G.rows}
        label="Grid"
        className="f-grid"
        style={{ '--f-next': seatColor(turn) } as CSSProperties}
        cell={cell}
        onCell={(i) => drop(G.col(i))}
      />
      {hint && (
        <p className="f-hint" role="status">
          {hint}
        </p>
      )}
    </Board>
  );
}
