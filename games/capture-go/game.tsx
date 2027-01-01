import { useMemo } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  Meter,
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
  GOALS,
  group,
  legal,
  limit,
  outcome,
  pass,
  place,
  SIZES,
  shape,
  start,
} from './board';
import { choose } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Capture Go',
  description: 'Surround stones to capture them. The quick way into Go.',
  seats: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'To win',
      options: [
        { value: 'one', label: 'Capture 1 stone' },
        { value: 'three', label: 'Capture 3 stones' },
        { value: 'five', label: 'Capture 5 stones' },
      ],
      default: 'one',
    },
    board: {
      type: 'choice',
      label: 'Board',
      options: [
        { value: 'small', label: '7 × 7' },
        { value: 'large', label: '9 × 9' },
      ],
      default: 'small',
    },
    opening: {
      type: 'choice',
      label: 'Opening',
      description: 'Crossed stones starts with two stones each in the middle, for an early fight.',
      options: [
        { value: 'empty', label: 'Empty board' },
        { value: 'cross', label: 'Crossed stones' },
      ],
      default: 'empty',
    },
    warn: {
      type: 'toggle',
      label: 'Show stones in danger',
      description: 'Marks stones that are one move from being captured.',
      default: true,
    },
  },
  setup: ({ settings }) =>
    start(
      SIZES[String(settings.board)] ?? 7,
      GOALS[String(settings.goal)] ?? 1,
      settings.opening === 'cross',
    ),
  turn: (s) => s.turn,
  moves: {
    place(s, at: number) {
      place(s, at);
    },
    pass(s) {
      pass(s);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => {
    const at = choose(s, strength, random);
    return at < 0 ? ['pass'] : ['place', at];
  },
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

const named = (color: number) => (color === BLACK ? 'black' : 'white');
const fill = (color: number) => (color === BLACK ? 'dark' : 'light');
const stones = (n: number) => `${n} stone${n === 1 ? '' : 's'}`;

export default function View({ state, move, result, settings }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [why, setWhy] = useDraft('');
  const { size, goal, board, turn, taken, ko, last, lost, passes, moves } = state;
  const { g, near } = shape(size);
  const confirm = useConfirm<number>((i) => send(() => move('place', i)));
  const held = confirm.held;
  useKeepFocus(table.active && moves);

  const look = useMemo(() => {
    const libs = g.fill(0);
    const prey = g.fill(false);
    let mine = false;
    let theirs = false;
    for (const i of g.cells) {
      if (!board[i] || libs[i]) continue;
      const grp = group(near, board, i);
      for (const p of grp.stones) libs[p] = grp.libs.length;
      if (grp.libs.length === 1) {
        if (board[i] === turn + 1) mine = true;
        else if (grp.libs[0] !== ko) {
          theirs = true;
          prey[grp.libs[0]] = true;
        }
      }
    }
    const open = g.cells.map((i) => legal(state, i));
    return { libs, prey, mine, theirs, open };
  }, [state, g, near, board, turn, ko]);

  const warn = settings.warn !== false;
  const over = outcome(state);
  const prev = 1 - turn;
  const press = (i: number) => {
    if (!look.open[i]) {
      confirm.clear();
      setWhy(
        i === ko
          ? 'Play somewhere else before you take that stone back.'
          : 'A stone there would have no open points beside it.',
      );
      return;
    }
    setWhy('');
    if (size > 7) confirm.press(i);
    else send(() => move('place', i));
  };

  const news = lost.length
    ? `${table.say(prev, 'captured', 'captured')} ${stones(lost.length)}. `
    : passes
      ? `${table.say(prev, 'passed', 'passed')}. `
      : '';
  let hint: string;
  if (over) {
    if (taken[prev] >= goal)
      hint = `${table.say(prev, 'captured', 'captured')} ${stones(taken[prev])}.`;
    else
      hint = `${passes >= 2 ? 'Both players passed.' : 'The move limit is up.'} ${over.winners.length ? 'More captures wins.' : "It's a draw."}`;
  } else if (result) hint = 'The match ended early.';
  else if (!table.active) hint = table.waiting;
  else if (why) hint = why;
  else if (held !== null) hint = 'Tap again to place.';
  else if (!look.open.some(Boolean)) hint = `${news}No moves left. Pass.`;
  else if (passes) hint = `${news}Pass too to end the game.`;
  else if (warn && look.theirs) hint = `${news}${table.turnOf(turn)} A capture is open.`;
  else if (warn && look.mine)
    hint = `${news}${table.turnOf(turn)} ${turn ? 'White' : 'Black'} is in danger.`;
  else if (moves >= limit(size) - 10) hint = `${news}${limit(size) - moves} moves left.`;
  else if (moves < 4)
    hint = `${table.turnOf(turn)} Surround ${goal === 1 ? 'one stone' : stones(goal)} to win.`;
  else hint = `${news}${table.turnOf(turn)}`;

  const cell = (i: number): Cell => {
    const p = board[i];
    const gone = lost.includes(i);
    if (p) {
      const danger = warn && !over && look.libs[i] === 1;
      const words = [g.name(i), `${named(p)} stone`];
      if (warn) words.push(`${look.libs[i]} ${look.libs[i] === 1 ? 'liberty' : 'liberties'}`);
      if (i === last) words.push('last move');
      return {
        label: words.join(', '),
        disabled: true,
        tone: danger ? 'bad' : undefined,
        last: i === last,
        piece: p,
        content: <Token color={fill(p)}>{danger ? '!' : i === last ? '•' : null}</Token>,
      };
    }
    const words = [g.name(i), gone ? 'captured' : 'empty'];
    if (warn && table.active && look.prey[i]) words.push('capture here');
    if (held === i) words.push('tap again to place');
    return {
      label: words.join(', '),
      disabled: !table.active,
      selected: held === i || undefined,
      mark: gone ? 'cross' : warn && table.active && look.prey[i] ? 'ring' : undefined,
      tone: gone && over ? 'bad' : undefined,
      piece: false,
      content: held === i || (gone && over) ? <Token color={fill(turn + 1)} /> : null,
    };
  };

  return (
    <Board accent="sand" width={520} className="capture-go">
      <Seats
        scores={[0, 1].map((s) => (
          <span key={s} className="cg-side">
            <Token color={fill(s + 1)} size={20} />
            {s ? 'White' : 'Black'}
          </span>
        ))}
        notes={
          goal > 1
            ? [0, 1].map((s) => (
                <Meter key={s} label="Captured" value={Math.min(taken[s], goal)} max={goal} />
              ))
            : undefined
        }
      />
      <Grid
        columns={size}
        points
        maxCell={size > 7 ? 56 : 72}
        motion="place"
        label="Board"
        cell={cell}
        onCell={press}
      />
      <div className="cg-foot">
        <Status turn={table.active && turn} done={!!result} error={!!why && table.active}>
          {hint}
        </Status>
        {table.active && held !== null ? (
          <Button primary onClick={confirm.confirm}>
            Place
          </Button>
        ) : (
          !result && (
            <Button
              primary={table.active && !look.open.some(Boolean)}
              disabled={!table.active}
              onClick={() => send(() => move('pass'))}
            >
              Pass
            </Button>
          )
        )}
      </div>
    </Board>
  );
}
