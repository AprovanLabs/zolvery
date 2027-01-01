import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Meter,
  refuse,
  Seats,
  Status,
  useDraft,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  advance,
  EMPTY,
  type Ending,
  G,
  GOAL,
  GOAT,
  legal,
  type Play,
  plays,
  prey,
  QUIET_LIMIT,
  repeats,
  room,
  seatOf,
  start,
  TIGER,
} from './board';
import { choose } from './bot';
import { Animal } from './pieces';
import './style.css';

export const game = defineGame({
  name: 'Bagh-Chal',
  description: 'Four tigers hunt twenty goats in this classic game from Nepal.',
  seats: 2,
  settings: {
    side: {
      type: 'choice',
      label: 'First player plays',
      description:
        "Your side against the computer. With others, it's the side of whoever sits first.",
      default: 'tigers',
      options: [
        { value: 'tigers', label: 'Tigers' },
        { value: 'goats', label: 'Goats' },
        { value: 'random', label: 'Random' },
      ],
    },
  },
  setup: ({ settings, random }) =>
    start(settings.side === 'random' ? random.int(0, 1) : settings.side === 'tigers' ? 0 : 1),
  turn: (s) => seatOf(s, s.side),
  moves: {
    play(s, m: Play) {
      if (!m || typeof m !== 'object' || !G.isCell(m.to) || (m.from !== -1 && !G.isCell(m.from)))
        refuse('Pick a point on the board');
      const { from, to } = m;
      if (s.board[to] !== EMPTY) refuse('That point is taken');
      if (s.side === GOAT && s.hand > 0 && from >= 0) refuse('Place all your goats first');
      if (!plays(s.board, s.hand, s.side).some((x) => x.from === from && x.to === to))
        refuse('Move one of your pieces along a line');
      if (repeats(s, { from, to })) refuse('That would repeat an earlier position');
      advance(s, { from, to });
    },
  },
  end: (s) => {
    if (!s.over) return null;
    if (s.over === 'quiet')
      return { winners: [], label: 'Draw after 50 moves each without a catch' };
    return { winners: [seatOf(s, s.side)] };
  },
  bot: (s, { strength, random }) => ['play', choose(s, strength, random)],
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
  caught: 'The tigers caught five goats.',
  trapped: 'Every tiger is trapped.',
  stuck: 'The goats have no moves left.',
  quiet: 'Fifty moves each without a catch.',
};

const AGAIN = 'That would repeat an earlier position. Try another move.';

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const { board, side, hand, caught, last, over, seen, tigers } = state;
  const table = useTable();
  const send = useSend();
  const [why, setWhy] = useDraft('');
  const placing = side === GOAT && hand > 0;
  const open = table.active ? legal(state) : [];
  const barred =
    table.active && !hand ? plays(board, 0, side).filter((m) => repeats(state, m)) : [];
  const go = (m: Play) => send(() => move('play', m));
  const sel = useMove(placing ? [] : open, go);
  const mover = seatOf(state, side);
  const tigerTurn = side === TIGER;
  const hunting = tigerTurn && open.some((m) => prey(board, m.from, m.to) >= 0);
  const stuck = (i: number) => barred.some((m) => m.from === i) && !open.some((m) => m.from === i);
  const again = (i: number) => barred.some((m) => m.from === sel.from && m.to === i);

  const press = (i: number) => {
    if (placing) return go({ from: -1, to: i });
    if (again(i)) return setWhy(AGAIN);
    if (stuck(i)) {
      sel.clear();
      return setWhy('Every move of that piece would repeat an earlier position.');
    }
    setWhy('');
    sel.pick(i);
  };

  const quiet = seen.length - 1;
  let hint: string;
  if (over) hint = ENDINGS[over];
  else if (result) hint = 'The game is over.';
  else if (!table.active) hint = table.waiting;
  else if (why) hint = why;
  else if (sel.from !== null) {
    const can = sel.targets.some((t) => prey(board, sel.from!, t) >= 0);
    hint = can ? 'Jump to a red point to catch a goat.' : 'Choose where to move.';
  } else if (quiet >= QUIET_LIMIT - 20)
    hint = `Draw after ${QUIET_LIMIT - quiet} more moves without a catch.`;
  else if (!last) hint = `${table.turnOf(mover)} Place a goat. Trap all four tigers to win.`;
  else if (last.took >= 0)
    hint = `A goat was caught! ${table.turnOf(mover)}${placing ? ' Place a goat.' : ''}`;
  else if (placing) hint = `${table.turnOf(mover)} Place a goat.`;
  else if (hunting) hint = `${table.turnOf(mover)} A tiger can catch a goat.`;
  else if (tigerTurn && caught === 0 && hand > 15)
    hint = `${table.turnOf(mover)} Jump over five goats to win.`;
  else if (tigerTurn) hint = `${table.turnOf(mover)} Move a tiger.`;
  else hint = `${table.turnOf(mover)} Move a goat one step.`;

  const trapped = G.cells.filter((i) => board[i] === TIGER && !room(board, i)).length;
  const seats = [0, 1];

  return (
    <Board accent="sand">
      <Seats
        scores={seats.map((seat) =>
          seat === tigers ? (
            <>
              <Animal kind={TIGER} />
              Tigers
            </>
          ) : (
            <>
              <Animal kind={GOAT} />
              Goats
            </>
          ),
        )}
        notes={seats.map((seat) =>
          seat === tigers ? (
            <Meter label="Caught" value={caught} max={GOAL} />
          ) : hand > 0 ? (
            `${hand} to place`
          ) : (
            <Meter label="Trapped" value={over === 'trapped' ? 4 : trapped} max={4} />
          ),
        )}
      />
      <Grid
        columns={5}
        points={G.links}
        look="pegs"
        maxCell={104}
        label="Board"
        trail={last && last.from >= 0 ? [[last.from, last.to]] : []}
        paths={last && last.from >= 0 ? [[last.from, last.to]] : []}
        onCell={press}
        onKey={(k) => {
          if (k !== 'Escape' || sel.from === null) return false;
          sel.clear();
          setWhy('');
          return true;
        }}
        cell={(i): Cell => {
          const p = board[i];
          let pick: Cell;
          if (placing) pick = { disabled: !table.active || p !== EMPTY };
          else pick = sel.cell(i);
          const target = pick.mark === 'dot';
          const strike = target && prey(board, sel.from!, i) >= 0;
          const no = again(i);
          const held = stuck(i);
          const words = [G.name(i), p === TIGER ? 'tiger' : p === GOAT ? 'goat' : 'empty'];
          if (placing && !pick.disabled) words.push('place here');
          else if (target) words.push(strike ? 'catch here' : 'move here');
          else if (no || held) words.push('would repeat');
          const winner = !!over && over !== 'quiet' && p === side;
          return {
            ...pick,
            disabled: no || held ? false : pick.disabled,
            label: words.join(', '),
            last: !!last && last.to === i,
            mark: strike ? 'ring' : no ? 'cross' : pick.mark,
            won: winner,
            content: p ? <Animal kind={p} /> : null,
          };
        }}
      />
      <Status turn={table.active && mover} done={!!result} error={!!why && table.active}>
        {hint}
      </Status>
    </Board>
  );
}
