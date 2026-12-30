import {
  Board,
  type Cell,
  defineGame,
  Grid,
  refuse,
  Seats,
  Status,
  Token,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { advance, count, EMPTY, flips, G, moves, start } from './board';
import { choose } from './bot';

export const game = defineGame({
  name: 'Reversi',
  description: 'Trap discs between yours to flip them, and finish with the most.',
  seats: 2,
  setup: () => start(),
  turn: (s) => s.turn,
  moves: {
    place(s, at: number) {
      if (!G.isCell(at)) refuse('Pick a square on the board');
      if (s.board[at] !== EMPTY) refuse('That square is taken');
      if (!flips(s.board, at, s.turn).length) refuse('A move must flip at least one disc');
      advance(s, at);
    },
  },
  end: (s) => {
    if (!s.over) return null;
    const a = count(s.board, 0);
    const b = count(s.board, 1);
    if (a === b) return { winners: [], label: `Tied ${a} to ${b}` };
    return { winners: [a > b ? 0 : 1] };
  },
  bot: (s, { strength, random }) => ['place', choose(s, strength, random)],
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

const discs = (n: number) => (n === 1 ? '1 disc' : `${n} discs`);

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const { board, turn, last, passed, over } = state;
  const table = useTable();
  const send = useSend();
  const open = table.active ? moves(board, turn) : [];
  const scores = [count(board, 0), count(board, 1)];

  let hint: string;
  if (over) {
    const why = scores[0] + scores[1] === 64 ? 'The board is full' : 'No moves left';
    hint = `${why}: ${Math.max(...scores)} to ${Math.min(...scores)}.`;
  } else if (result) hint = 'The game is over.';
  else if (!table.active)
    hint =
      passed >= 0 ? `${table.say(passed, 'have', 'has')} no move. ${table.waiting}` : table.waiting;
  else if (passed >= 0)
    hint = `${table.say(passed, 'have', 'has')} no move. ${table.say(turn, 'go', 'goes')} again.`;
  else if (last && last.seat !== turn)
    hint = `${table.say(last.seat, 'flipped', 'flipped')} ${discs(last.flipped.length)}. ${table.turnOf(turn)}`;
  else hint = `${table.turnOf(turn)} Trap discs to flip them.`;

  return (
    <Board accent="lilac">
      <Seats scores={scores} />
      <Grid
        columns={8}
        look="framed"
        gap={3}
        maxCell={72}
        motion="place"
        label="Board"
        onCell={(i) => send(() => move('place', i))}
        cell={(i): Cell => {
          const p = board[i];
          const can = open.includes(i);
          const what = p
            ? `${table.whose(p - 1)} disc`
            : can
              ? `play here to flip ${flips(board, i, turn).length}`
              : 'empty';
          return {
            label: `${G.name(i)}, ${what}${last?.at === i ? ', last move' : ''}`,
            last: last?.at === i,
            seat: last?.at === i ? last.seat : undefined,
            mark: can ? 'dot' : undefined,
            disabled: !can,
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
