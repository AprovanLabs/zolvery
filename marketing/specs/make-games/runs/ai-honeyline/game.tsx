import {
  Board,
  Controls,
  type Dir,
  defineGame,
  Figure,
  Grid,
  grid,
  refuse,
  Stat,
  Stats,
  Status,
  ToolButton,
  useKeys,
  useSend,
  useSound,
  type ViewProps,
} from 'zolvery';

const g = grid(7);
const DIRS: Dir[] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
const COUNT = 7;

// The cells a bee crosses. It stops before a hedge or the edge, and always at the hive.
function flight(hedges: number[], hive: number, from: number, d: number) {
  const path: number[] = [];
  let next = g.step(from, DIRS[d]);
  while (next >= 0 && !hedges.includes(next)) {
    path.push(next);
    if (next === hive) break;
    next = g.step(next, DIRS[d]);
  }
  return path;
}

function flights(hedges: number[], hive: number) {
  return g.cells.map((from) => DIRS.map((_, d) => flight(hedges, hive, from, d)));
}

// The places the bee can stop, or null if it could ever be unable to get home.
function safeStops(table: number[][][], hive: number) {
  const stops = [hive];
  for (let i = 0; i < stops.length; i++)
    for (const path of table[stops[i]]) {
      const to = path[path.length - 1];
      if (to !== undefined && !stops.includes(to)) stops.push(to);
    }
  const home = [hive];
  for (let i = 0; i < home.length; i++)
    for (const s of stops)
      if (!home.includes(s) && table[s].some((p) => p[p.length - 1] === home[i])) home.push(s);
  return home.length === stops.length ? stops : null;
}

// The fewest flights that gather every flower and end at the hive.
function shortest(table: number[][][], hive: number, flowers: number[]) {
  const bits = g.fill(0);
  flowers.forEach((f, i) => (bits[f] = 1 << i));
  const moves = table.map((dirs) =>
    dirs
      .filter((p) => p.length)
      .map((p) => [p[p.length - 1], p.reduce((m, c) => m | bits[c], 0)]),
  );
  const size = 1 << flowers.length;
  const goal = hive * size + size - 1;
  const steps: number[] = new Array(g.size * size).fill(-1);
  const queue = [hive * size];
  steps[hive * size] = 0;
  for (let i = 0; i < queue.length; i++) {
    const key = queue[i];
    const mask = key % size;
    for (const [to, add] of moves[(key - mask) / size]) {
      const next = to * size + (mask | add);
      if (steps[next] >= 0) continue;
      steps[next] = steps[key] + 1;
      if (next === goal) return steps[next];
      queue.push(next);
    }
  }
  return -1;
}

export const game = defineGame({
  name: 'Honeyline',
  description: 'Zip your bee through the garden, gather every flower, and get home in few flights.',
  daily: {},
  setup: ({ random }) => {
    // A simple open garden, used only if no hedged one works out.
    let hive = 42;
    let hedges: number[] = [];
    let flowers = [2, 4, 14, 20, 27, 44, 46];
    let par = 0;
    let solves = 0;
    for (let t = 0; t < 30 && solves < 4 && par < 9; t++) {
      const cells = random.shuffle(g.cells);
      const h = cells[0];
      const walls = cells.slice(1, 9);
      const table = flights(walls, h);
      const stops = safeStops(table, h);
      if (!stops || stops.length < 8) continue;
      const crossed: number[] = [];
      for (const s of stops)
        for (const p of table[s])
          for (const c of p) if (c !== h && !crossed.includes(c)) crossed.push(c);
      if (crossed.length < 16) continue;
      const picks = random.shuffle(crossed).slice(0, COUNT);
      const best = shortest(table, h, picks);
      solves++;
      if (best > par) {
        par = best;
        hive = h;
        hedges = walls;
        flowers = picks;
      }
    }
    if (!par) par = shortest(flights(hedges, hive), hive, flowers);
    return {
      hive,
      hedges,
      flowers,
      par,
      bee: hive,
      got: [] as number[],
      past: [] as { bee: number; got: number }[],
    };
  },
  moves: {
    fly(s, d: number) {
      if (!Number.isInteger(d) || d < 0 || d > 3) refuse('Pick a direction');
      const path = flight(s.hedges, s.hive, s.bee, d);
      if (!path.length) refuse('Something is in the way');
      s.past.push({ bee: s.bee, got: s.got.length });
      for (const c of path) if (s.flowers.includes(c) && !s.got.includes(c)) s.got.push(c);
      s.bee = path[path.length - 1];
    },
    undo(s) {
      const last = s.past.pop();
      if (!last) refuse('Nothing to undo');
      s.bee = last.bee;
      s.got.length = last.got;
    },
    reset(s) {
      if (!s.past.length) refuse('You are at the start');
      s.bee = s.hive;
      s.got = [];
      s.past = [];
    },
  },
  end: (s) =>
    s.got.length === s.flowers.length && s.bee === s.hive
      ? { winners: [0], label: `Home in ${s.past.length} flights (par ${s.par})` }
      : null,
  // Heads for the nearest flight that gathers something new, then for the hive.
  bot: (v) => {
    const table = flights(v.hedges, v.hive);
    const done = v.got.length === v.flowers.length;
    const queue = [{ at: v.bee, first: -1 }];
    const seen = [v.bee];
    for (let i = 0; i < queue.length; i++) {
      const { at, first } = queue[i];
      for (let d = 0; d < 4; d++) {
        const path = table[at][d];
        if (!path.length) continue;
        const to = path[path.length - 1];
        const start = first < 0 ? d : first;
        if (done ? to === v.hive : path.some((c) => v.flowers.includes(c) && !v.got.includes(c)))
          return ['fly', start];
        if (!seen.includes(to)) {
          seen.push(to);
          queue.push({ at: to, first: start });
        }
      }
    }
    return null;
  },
  boards: {
    today: {
      title: 'Fewest flights',
      period: 'day',
      keep: 'first',
      order: 'asc',
      score: (s, { won }) => (won ? s.past.length : null),
    },
  },
});

const KEYS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  const send = useSend();
  const paths = DIRS.map((_, d) => flight(state.hedges, state.hive, state.bee, d));
  const dirTo = (i: number) => paths.findIndex((p) => p.includes(i));
  const fly = (d: number) => send(() => move('fly', d));
  const from = state.past[state.past.length - 1]?.bee;
  const all = state.got.length === state.flowers.length;

  useKeys(
    myTurn
      ? (key) => {
          const d = KEYS.indexOf(key);
          if (d < 0) return false;
          if (paths[d].length) fly(d);
          return true;
        }
      : undefined,
  );
  useSound(state.got.length, (was, now) => (now > was ? 'good' : null));

  return (
    <Board width={440} accent="leaf" material="soft">
      <Stats>
        <Stat label="Pollen" value={`${state.got.length}/${state.flowers.length}`} figure="flower" />
        <Stat label="Flights" value={state.past.length} />
        <Stat label="Par" value={state.par} />
      </Stats>
      <Grid
        columns={7}
        look="framed"
        label="Flower garden"
        motion="glide"
        paths={from === undefined ? [] : [[from, state.bee]]}
        trail={from === undefined ? [] : [{ cells: [from, state.bee], width: 0.15 }]}
        onCell={
          myTurn
            ? (i) => {
                const d = dirTo(i);
                if (d >= 0) fly(d);
              }
            : undefined
        }
        cell={(i) => {
          const hedge = state.hedges.includes(i);
          const bee = i === state.bee;
          const hive = i === state.hive;
          const flower = state.flowers.includes(i);
          const picked = state.got.includes(i);
          const what = hedge
            ? 'Hedge'
            : hive
              ? 'Hive'
              : flower
                ? picked
                  ? 'Gathered flower'
                  : 'Flower'
                : 'Grass';
          return {
            label: bee ? `Bee on ${what.toLowerCase()}` : what,
            content: bee ? (
              <Figure name="bee" />
            ) : hedge ? (
              <Figure name="tree" still />
            ) : hive ? (
              <Figure name="house" still />
            ) : flower ? (
              <Figure name={picked ? 'sprout' : 'flower'} still />
            ) : null,
            tone: hedge ? 'used' : hive ? 'hold' : undefined,
            mark: !result && paths.some((p) => p[p.length - 1] === i) ? 'dot' : undefined,
            disabled: dirTo(i) < 0,
          };
        }}
      />
      <Status done={!!result}>
        {result
          ? result.label
          : all
            ? 'All pollen gathered. Now fly home!'
            : 'Tap a dot or use arrow keys to fly.'}
      </Status>
      <Controls>
        <ToolButton
          tool="undo"
          disabled={!state.past.length}
          onClick={() => send(() => move('undo'))}
        />
        <ToolButton
          tool="reset"
          disabled={!state.past.length}
          onClick={() => send(() => move('reset'))}
        />
      </Controls>
    </Board>
  );
}
