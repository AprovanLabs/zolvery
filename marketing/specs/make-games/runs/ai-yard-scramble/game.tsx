import {
  Board,
  bestOf,
  defineGame,
  Figure,
  Grid,
  grid,
  type Random,
  refuse,
  routes,
  Seats,
  Status,
  teamWins,
  useMove,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';

const g = grid(7);
const HOMES = [43, 47, 1, 5];
const BUSHES = [15, 24, 33];
const GOAL = 5;
const LIMIT = 40;

interface State {
  pos: number[];
  zoom: boolean[];
  treats: number[];
  score: number[];
  turn: number;
  turns: number;
  last: number[] | null;
  news: 'treat' | 'chase' | null;
}

const owner = (piece: number) => (piece < 2 ? 0 : 1);

function reach(s: State, piece: number) {
  const zoom = s.zoom[piece];
  const rival = (c: number) => {
    const p = s.pos.indexOf(c);
    return p >= 0 && owner(p) !== owner(piece);
  };
  return routes(g, s.pos[piece]!, {
    open: (c) => !BUSHES.includes(c) && (!s.pos.includes(c) || (zoom && rival(c))),
    halt: rival,
    most: zoom ? 3 : 2,
  }).reached;
}

function legal(s: State, seat: number) {
  return [0, 1, 2, 3]
    .filter((p) => owner(p) === seat)
    .flatMap((p) => reach(s, p).map((to) => ({ from: s.pos[p]!, to })));
}

function step(s: State, from: number, to: number) {
  const piece = s.pos.indexOf(from);
  const seat = owner(piece);
  const caught = s.pos.indexOf(to);
  s.news = null;
  s.pos[piece] = to;
  // Zoomies last for one turn of your own.
  s.zoom[seat * 2] = false;
  s.zoom[seat * 2 + 1] = false;
  if (caught >= 0) {
    const home = HOMES[caught]!;
    const free = (c: number) => !BUSHES.includes(c) && !s.pos.includes(c) && !s.treats.includes(c);
    s.pos[caught] = -1;
    s.pos[caught] = free(home) ? home : g.neighbors(home).find(free) ?? g.cells.find(free)!;
    s.zoom[caught] = false;
    if (s.score[1 - seat]! > 0) {
      s.score[1 - seat]!--;
      s.score[seat]!++;
    }
    s.news = 'chase';
  }
  if (s.treats.includes(to)) {
    s.treats = s.treats.filter((t) => t !== to);
    s.score[seat]!++;
    s.zoom[piece] = true;
    s.news = 'treat';
  }
  s.last = [from, to];
  s.turn = 1 - seat;
  s.turns++;
}

function drop(s: State, random: Random) {
  const free = g.cells.filter(
    (c) => !BUSHES.includes(c) && !HOMES.includes(c) && !s.pos.includes(c) && !s.treats.includes(c),
  );
  const far = free.filter((c) => s.pos.every((p) => g.distance(p, c) >= 3));
  s.treats.push(random.pick(far.length ? far : free));
}

function rate(s: State, seat: number, from: number, to: number) {
  const n: State = { ...s, pos: s.pos.slice(), zoom: s.zoom.slice(), treats: s.treats.slice(), score: s.score.slice() };
  step(n, from, to);
  if (n.score[seat]! >= GOAL) return 10000;
  let total = (n.score[seat]! - n.score[1 - seat]!) * 60;
  const near = routes(g, n.treats, { open: (c) => !BUSHES.includes(c) }).steps;
  for (let p = 0; p < 4; p++) {
    const mine = owner(p) === seat;
    const d = near[n.pos[p]!]!;
    if (mine) total -= d * 2;
    if (!mine && d >= 0 && d <= (n.zoom[p] ? 3 : 2)) total -= n.score[1 - seat] === GOAL - 1 ? 500 : 18;
    if (n.zoom[p]) {
      const hits = reach(n, p).filter((c) => n.pos.includes(c)).length;
      total += mine ? 8 + hits * 10 : -hits * 45;
    }
  }
  return total;
}

export const game = defineGame({
  name: 'Yard Scramble',
  description: 'Cats and dogs race for treats, and a fresh snack lets you chase your rivals home.',
  seats: 2,
  setup: (): State => ({
    pos: HOMES.slice(),
    zoom: [false, false, false, false],
    treats: [22, 26],
    score: [0, 0],
    turn: 0,
    turns: 0,
    last: null,
    news: null,
  }),
  turn: (s) => s.turn,
  moves: {
    go(s, m: { from: number; to: number }, ctx) {
      if (!legal(s, ctx.seat).some((x) => x.from === m?.from && x.to === m?.to)) refuse('You can’t move there');
      step(s, m.from, m.to);
      if (s.news === 'treat') drop(s, ctx.random);
    },
  },
  end: (s) => {
    const [cats, dogs] = s.score as [number, number];
    if (cats < GOAL && dogs < GOAL && s.turns < LIMIT) return null;
    if (cats === dogs) return { winners: [], label: `A draw at ${cats} treats each` };
    const winner = cats > dogs ? 0 : 1;
    return { ...teamWins(winner, 2), label: `${winner ? 'Dogs' : 'Cats'} win, ${Math.max(cats, dogs)} to ${Math.min(cats, dogs)}` };
  },
  bot: (s, { seat, random, strength }) => {
    const moves = legal(s, seat);
    const slip = strength === 'easy' ? 0.45 : strength === 'medium' ? 0.15 : 0;
    const move = random.next() < slip ? random.pick(moves) : bestOf(moves, (m) => rate(s, seat, m.from, m.to), random)!;
    return ['go', move];
  },
});

export default function View({ state, move, me, myTurn, result }: ViewProps<typeof game>) {
  const table = useTable();
  const sel = useMove(myTurn ? legal(state, state.turn) : [], (m) => move('go', { from: m.from, to: m.to }));
  useSound(state.turns, () => (state.news === 'chase' ? 'hit' : state.news === 'treat' ? 'good' : null));
  const left = Math.ceil((LIMIT - state.turns) / 2);
  const animal = state.turn ? 'dog' : 'cat';
  const news = state.news === 'chase' ? 'Chased home! ' : state.news === 'treat' ? 'Zoomies! ' : '';
  return (
    <Board width={440} accent="stone" material="soft">
      <Seats scores={state.score} goal={GOAL} notes={[`Cats · ${left} moves`, `Dogs · ${left} moves`]} />
      <Grid
        columns={7}
        look="framed"
        label="Backyard"
        paths={state.last ? [state.last] : []}
        onCell={myTurn ? sel.pick : undefined}
        cell={(i) => {
          const p = state.pos.indexOf(i);
          const bush = BUSHES.includes(i);
          const treat = state.treats.includes(i);
          const zoom = p >= 0 && state.zoom[p];
          const name = p >= 0 ? (owner(p) ? 'dog' : 'cat') : bush ? 'tree' : treat ? 'cake' : null;
          const what = bush ? 'Bush' : treat ? 'Treat' : p < 0 ? 'Grass' : `${owner(p) ? 'Dog' : 'Cat'}${zoom ? ' with zoomies' : ''}`;
          return {
            ...sel.cell(i),
            label: `${what}, ${g.name(i)}`,
            content: name && (
              <Figure name={name} seat={p >= 0 ? owner(p) : undefined} still={p < 0} />
            ),
            tone: zoom ? 'hold' : bush ? 'soft' : undefined,
            note: zoom ? 'zoom' : undefined,
            last: state.last?.includes(i),
          };
        }}
      />
      <Status done={!!result} turn={myTurn ? me : null}>
        {result
          ? result.label
          : news + (myTurn ? `Move a ${animal}.` : table.waiting)}
      </Status>
    </Board>
  );
}
