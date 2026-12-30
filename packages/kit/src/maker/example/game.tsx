import {
  Board,
  bestOf,
  defineGame,
  FASTEST_SOLVE,
  Figure,
  Grid,
  grid,
  Meter,
  refuse,
  Stat,
  Stats,
  Status,
  solved,
  type ViewProps,
} from 'zolvery';

const g = grid(5);
const GOAL = 6;

export const game = defineGame({
  name: 'Orchard',
  description: 'Pick six apples before the bugs get you.',
  daily: {},
  setup: ({ random }) => ({
    bugs: random.shuffle(g.cells).slice(0, 5),
    picked: [] as number[],
    hints: 0,
  }),
  moves: {
    pick(s, i: number) {
      if (!g.isCell(i)) refuse('Pick a tree');
      if (s.picked.includes(i)) refuse('Already picked');
      s.picked.push(i);
    },
  },
  view: (s) => {
    const bitten = s.picked.filter((i) => s.bugs.includes(i));
    const apples = s.picked.length - bitten.length;
    const over = apples >= GOAL || bitten.length >= 3;
    return { picked: s.picked, bitten, apples, bugs: over ? s.bugs : bitten, over };
  },
  end: (s) => {
    const bites = s.picked.filter((i) => s.bugs.includes(i)).length;
    if (bites >= 3) return { winners: [], label: 'The bugs won' };
    return s.picked.length - bites >= GOAL ? solved(s.hints, 'Picked') : null;
  },
  bot: (v, { random }) => [
    'pick',
    bestOf(
      g.cells.filter((i) => !v.picked.includes(i)),
      (i) => -g.neighbors(i).filter((n) => v.bitten.includes(n)).length,
      random,
    )!,
  ],
  boards: { today: FASTEST_SOLVE },
});

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  const last = state.picked.at(-1);
  return (
    <Board width={420} accent="leaf">
      <Stats>
        <Stat label="Apples" value={`${state.apples}/${GOAL}`} figure="fruit" />
        <Stat
          label="Lives"
          value={
            <Meter label="Lives" hideLabel figure="heart" value={3 - state.bitten.length} max={3} />
          }
        />
      </Stats>
      <Grid
        columns={5}
        look="framed"
        label="Orchard"
        onCell={myTurn ? (i) => move('pick', i) : undefined}
        cell={(i) => {
          const bug = state.bugs.includes(i);
          const done = state.picked.includes(i);
          return {
            label: bug ? 'Bug' : done ? 'Apple' : 'Tree',
            content: <Figure key={String(done)} name={bug ? 'bug' : done ? 'fruit' : 'tree'} />,
            tone: bug ? 'bad' : done ? 'good' : undefined,
            last: i === last,
            dim: state.over && !done && !bug,
            disabled: done,
          };
        }}
      />
      <Status done={!!result}>{result ? result.label : 'Tap a tree to pick from it.'}</Status>
    </Board>
  );
}
