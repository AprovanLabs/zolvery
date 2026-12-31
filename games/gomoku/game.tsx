import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  Row,
  Seats,
  Status,
  Token,
  useConfirm,
  useDraft,
  useKeepFocus,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  BLACK,
  center,
  colorOf,
  mover,
  OPENING,
  outcome,
  place,
  SIZES,
  seatOf,
  shape,
  start,
  stone,
  take,
  WHITE,
} from './board';
import { choose, chooseColor } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Gomoku',
  description: 'Take turns placing stones. Five in a row wins.',
  seats: 2,
  settings: {
    board: {
      type: 'choice',
      label: 'Board',
      options: [
        { value: 'small', label: '13 × 13' },
        { value: 'classic', label: '15 × 15' },
      ],
      default: 'small',
    },
    opening: {
      type: 'choice',
      label: 'Opening',
      description:
        'Placing three stones first and letting one player pick a side evens out the game.',
      options: [
        { value: 'dealt', label: 'Choose a color' },
        { value: 'swap', label: 'Set your own' },
        { value: 'free', label: 'Empty board' },
      ],
      default: 'dealt',
    },
  },
  setup: ({ settings, random }) =>
    start(SIZES[String(settings.board)] ?? 13, random.int(0, 1), String(settings.opening), random),
  turn: mover,
  moves: {
    place(s, at: number) {
      place(s, at);
    },
    take(s, color: number) {
      take(s, color);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) =>
    s.swap === 'pick'
      ? ['take', chooseColor(s, strength, random)]
      : ['place', choose(s, strength, random)],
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

const named = (color: number) => (color === BLACK ? 'black' : 'white');
const fill = (color: number) => (color === BLACK ? 'dark' : 'light');

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [hover, setHover] = useDraft<number | null>(null);
  const { held, press, confirm } = useConfirm<number>((i) => send(() => move('place', i)));
  const { size, board, moves, last, line, swap, opener } = state;
  const g = shape(size);
  const mid = center(size);
  const turn = mover(state);
  const color = stone(state);
  const picking = swap === 'pick' && table.active;
  const can = (i: number) => table.active && !picking && !board[i];
  const aim = held ?? hover;
  const edge = (size - 1) / 2 - 3;
  useKeepFocus(table.active && (swap ?? 'play'));

  let hint: string;
  if (line.length) {
    const who = seatOf(state, board[line[0]]);
    hint = `${table.say(who, 'made', 'made')} ${line.length === 5 ? 'five' : line.length} in a row.`;
  } else if (moves === size * size) hint = 'The board is full. It is a draw.';
  else if (result) hint = 'The match ended early.';
  else if (!table.active)
    hint =
      swap === 'set'
        ? `${table.name(turn)} is setting the opening…`
        : swap === 'pick'
          ? `${table.name(turn)} is choosing a color…`
          : table.waiting;
  else if (picking)
    hint = `${table.shared ? `${table.name(turn)}, choose` : 'Choose'} a color. White moves next.`;
  else if (held !== null) hint = 'Tap again to place.';
  else if (swap === 'set') {
    const other = table.name(1 - opener);
    const lead = table.shared ? `${table.turnOf(turn)} ` : '';
    hint = moves
      ? `${lead}Now place ${named(color)} (${moves + 1} of ${OPENING}).`
      : `${lead}Set out three stones, black first. ${other} then picks a color.`;
  } else if (moves < 5) hint = `${table.turnOf(turn)} Make five in a row with ${named(color)}.`;
  else hint = table.turnOf(turn);

  const cell = (i: number): Cell => {
    const p = board[i];
    const won = line.includes(i);
    const open = can(i);
    const r = g.row(i);
    const c = g.col(i);
    const far = size - 1 - edge;
    const star = i === mid || ((r === edge || r === far) && (c === edge || c === far));
    const words = [g.name(i), p ? `${named(p)} stone` : 'empty'];
    if (i === last) words.push('last move');
    if (won) words.push('in the winning line');
    if (held === i) words.push('tap again to place');
    return {
      label: words.join(', '),
      disabled: !open,
      last: i === last && !line.length && swap !== 'pick',
      won,
      tone: won ? 'good' : undefined,
      dim: line.length > 0 && !won,
      selected: held === i || undefined,
      piece: p || false,
      className: star && !p ? 'g-cell g-star' : 'g-cell',
      content: p ? (
        <Token color={fill(p)} />
      ) : open && aim === i ? (
        <Token color={fill(color)} className={held === i ? 'g-held' : 'g-ghost'} />
      ) : null,
    };
  };

  return (
    <Board accent="sand" width={560} className="gomoku">
      <Seats
        scores={[0, 1].map((s) =>
          swap ? (
            <span key={s} className="g-none" />
          ) : (
            <Token
              key={s}
              color={fill(colorOf(state, s))}
              size={22}
              label={`${named(colorOf(state, s))} stones`}
            />
          ),
        )}
      />
      <Grid
        columns={size}
        points
        maxCell={Math.round(540 / size)}
        motion="place"
        label="Board"
        trail={line.length ? [{ cells: line, color: 'var(--z-ink)', width: 0.3 }] : undefined}
        cell={cell}
        onCell={press}
        onAim={setHover}
      />
      <div className="g-foot">
        <Status turn={table.active && turn} done={!!result}>
          {hint}
        </Status>
        {held !== null && table.active && (
          <Button primary onClick={confirm}>
            Place
          </Button>
        )}
        {picking && (
          <Row className="g-pick">
            {[BLACK, WHITE].map((c) => (
              <Button
                key={c}
                aria-label={`Play ${named(c)}`}
                onClick={() => send(() => move('take', c))}
              >
                <Token color={fill(c)} size={20} />
                {c === BLACK ? 'Black' : 'White'}
              </Button>
            ))}
          </Row>
        )}
      </div>
    </Board>
  );
}
