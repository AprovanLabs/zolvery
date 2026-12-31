import {
  Board,
  defineGame,
  EdgeBoard,
  refuse,
  Seats,
  Status,
  Token,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { advance, boardOf, finished, latestTurn, leaders, start } from './board';
import { choose } from './bot';

const count = (n: number) => `${n} ${n === 1 ? 'box' : 'boxes'}`;

export const game = defineGame({
  name: 'Dots and Boxes',
  description: 'Join the dots, close the most boxes, and go again each time you do.',
  seats: [2, 4],
  settings: {
    size: {
      type: 'choice',
      label: 'Board',
      options: [
        { value: '3', label: '3 × 3' },
        { value: '4', label: '4 × 4' },
        { value: '5', label: '5 × 5' },
      ],
      default: '5',
    },
  },
  setup: ({ seats, settings }) => start(Number(settings.size), seats),
  turn: (s) => s.turn,
  moves: {
    draw(s, line: number) {
      if (!boardOf(s.size).isEdge(line)) refuse('Pick two neighboring dots to join');
      if (s.lines[line]) refuse('That line is already drawn');
      advance(s, line);
    },
  },
  end: (s) => {
    if (!finished(s)) return null;
    const winners = leaders(s.scores);
    const top = count(s.scores[winners[0]]);
    return winners.length > 1
      ? {
          winners: winners.length === s.scores.length ? [] : winners,
          label: `Tied with ${top} each`,
        }
      : { winners, label: `Closed ${top}` };
  },
  bot: (s, { strength, random }) => ['draw', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

export default function View({ state: s, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const g = boardOf(s.size);
  const active = table.active;
  const over = finished(s);
  const ended = !!result;
  const turn = latestTurn(s);
  const took = turn.took.length;
  const winners = over ? leaders(s.scores) : [];

  let hint: string;
  if (over) {
    const top = count(s.scores[winners[0]]);
    hint =
      winners.length > 1
        ? `Tied with ${top} each.`
        : `${table.say(winners[0], 'win', 'wins')} with ${top}.`;
  } else if (ended) hint = 'The game is over.';
  else if (!active) hint = table.waiting;
  else if (!s.order.length) hint = `${table.turnOf(s.turn)} Join two neighboring dots.`;
  else if (turn.seat === s.turn) hint = `${table.say(s.turn, 'go', 'goes')} again.`;
  else if (took)
    hint = `${table.say(turn.seat, 'took', 'took')} ${count(took)}. ${table.turnOf(s.turn)}`;
  else hint = `${table.turnOf(s.turn)} Draw a line.`;

  return (
    <Board accent="stone">
      <Seats scores={s.scores} compact={s.scores.length > 2} />
      <EdgeBoard
        grid={g}
        label="Board"
        aim={s.turn}
        maxCell={s.size === 3 ? 140 : 120}
        onEdge={(e) => send(() => move('draw', e))}
        edge={(e) => {
          const by = s.lines[e] - 1;
          if (by < 0) return { disabled: !active };
          const last = !over && e === s.order[s.order.length - 1];
          return {
            on: true,
            seat: last ? by : undefined,
            last,
            disabled: true,
            label: `${g.edgeName(e)}, ${table.whose(by)} line`,
          };
        }}
        cell={(i) => {
          const by = s.boxes[i] - 1;
          if (by < 0) return null;
          return {
            seat: by,
            last: !over && turn.took.includes(i),
            won: winners.length === 1 && winners[0] === by,
            label: `${g.name(i)}, ${table.whose(by)} box`,
            content: <Token seat={by} shape="glyph" marked />,
          };
        }}
      />
      <Status turn={active && s.turn} done={ended}>
        {hint}
      </Status>
    </Board>
  );
}
