import {
  Board,
  type Cell,
  defineGame,
  Grid,
  refuse,
  Seats,
  Status,
  Token,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { advance, G, type Jump, jumps, lift, liftable, route, start } from './board';
import { choose, chooseLift } from './bot';

export const game = defineGame({
  name: 'Kōnane',
  description: 'Every move is a jump in this Hawaiian game. Make the last one to win.',
  seats: 2,
  setup: () => start(),
  turn: (s) => s.turn,
  moves: {
    lift(s, at: number) {
      if (s.opened.length > 1) refuse('The board is already open');
      if (!G.isCell(at) || !liftable(s).includes(at))
        refuse(
          s.opened.length
            ? 'Lift a stone next to the gap'
            : 'Lift one of your stones in the center or a corner',
        );
      lift(s, at);
    },
    jump(s, m: Jump) {
      if (s.opened.length < 2) refuse('Lift a stone first');
      if (!m || typeof m !== 'object' || !G.isCell(m.from) || !G.isCell(m.to))
        refuse('Pick a stone and where it lands');
      if (!jumps(s.board, s.turn).some((j) => j.from === m.from && j.to === m.to))
        refuse('Jump over a stone in a straight line');
      advance(s, { from: m.from, to: m.to });
    },
  },
  end: (s) => (s.over ? { winners: [s.turn] } : null),
  bot: (s, { strength, random }) =>
    s.opened.length < 2
      ? ['lift', chooseLift(s, strength, random)]
      : ['jump', choose(s, strength, random)],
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

/** Directions each seat can jump in. */
function options(board: number[], seat: number) {
  return jumps(board, seat).filter((m) => route(m).length === 2).length;
}

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const { board, turn, opened, last, over } = state;
  const table = useTable();
  const send = useSend();
  const lifting = opened.length < 2;
  const lifts = table.active ? liftable(state) : [];
  const all = lifting ? [] : jumps(board, turn);
  const sel = useMove(table.active ? all : [], (m) => send(() => move('jump', m)));
  const path = last ? [last.from, ...route(last)] : opened.slice(-1);
  const mover = over ? turn : 1 - turn;

  let hint: string;
  if (over) hint = `${table.say(1 - turn, 'have', 'has')} no jumps left.`;
  else if (result) hint = 'The game is over.';
  else if (!table.active) hint = table.waiting;
  else if (opened.length === 0) hint = `${table.turnOf(turn)} Lift a highlighted stone.`;
  else if (lifting) hint = `${table.turnOf(turn)} Lift a stone beside the gap.`;
  else if (sel.from !== null) hint = 'Choose where to land.';
  else if (last && last.taken.length > 1)
    hint = `${table.say(mover, 'took', 'took')} ${last.taken.length} stones. ${table.turnOf(turn)}`;
  else hint = `${table.turnOf(turn)} Choose a highlighted stone.`;

  const left = [0, 1].map((seat) => options(board, seat));

  return (
    <Board accent="stone">
      <Seats
        scores={lifting ? ['–', '–'] : left}
        notes={left.map((n) => (n === 1 ? 'jump open' : 'jumps open'))}
      />
      <Grid
        columns={8}
        look="framed"
        gap={3}
        maxCell={72}
        label="Board"
        paths={last ? [[last.from, ...route(last).filter((_, k) => k % 2 === 1)]] : []}
        onCell={lifting ? (i) => send(() => move('lift', i)) : sel.pick}
        onKey={(k) => {
          if (k !== 'Escape' || sel.from === null) return false;
          sel.clear();
          return true;
        }}
        cell={(i): Cell => {
          const p = board[i];
          const pick = lifting ? { disabled: !lifts.includes(i) } : sel.cell(i);
          const ready = table.active && !pick.disabled;
          const words = [G.name(i), p ? `${table.whose(p - 1)} stone` : 'empty'];
          if (ready && lifting) words.push('lift');
          else if (ready && pick.mark)
            words.push(`jump here to take ${route({ from: sel.from!, to: i }).length / 2}`);
          else if (ready) words.push('can jump');
          return {
            ...pick,
            label: words.join(', '),
            last: path.includes(i),
            tone: ready && p && sel.from === null ? 'hold' : undefined,
            dim: !!p && table.active && !ready && lifting,
            content: p ? <Token seat={p - 1} marked /> : null,
          };
        }}
      />
      <Status turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
