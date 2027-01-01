import {
  Board,
  bestOf,
  defineGame,
  Figure,
  Grid,
  grid,
  ALL_DIRS,
  refuse,
  Seats,
  Status,
  seatColor,
  useMove,
  useSend,
  useTable,
  type Random,
  type Seat,
  type ViewProps,
} from 'zolvery';

const g = grid(7);
const GOAL = 5;
const LIMIT = 100;
const HOME = [6, 0];
const LAYOUTS = [
  [15, 19, 29, 33],
  [17, 21, 27, 31],
  [9, 23, 25, 39],
];

type Boat = { seat: number; pos: number; cargo: boolean; robbed: boolean };
type State = {
  islands: number[];
  boats: Boat[];
  chests: number[];
  score: number[];
  turn: number;
  played: number;
  last: number[] | null;
  news: string;
};

const open = (s: State, i: number) => !s.islands.includes(i) && !s.boats.some((b) => b.pos === i);

const legal = (s: State, seat: number) =>
  s.boats
    .filter((b) => b.seat === seat)
    .flatMap((b) =>
      g
        .neighbors(b.pos, ALL_DIRS)
        .filter((to) => open(s, to))
        .map((to) => ({ from: b.pos, to })),
    );

function spawn(s: State, random: Random) {
  while (s.chests.length < 3) {
    const free = g.cells.filter(
      (i) => g.row(i) >= 2 && g.row(i) <= 4 && open(s, i) && !s.chests.includes(i),
    );
    if (!free.length) return;
    s.chests.push(random.pick(free));
  }
}

// Moves one boat and settles pickups, theft, and scoring.
function sail(s: State, from: number, to: number) {
  const boat = s.boats.find((b) => b.pos === from)!;
  boat.pos = to;
  s.news = '';
  if (!boat.cargo && s.chests.includes(to)) {
    s.chests = s.chests.filter((c) => c !== to);
    boat.cargo = true;
    s.news = 'Treasure aboard!';
  }
  if (!boat.cargo && !boat.robbed) {
    const victim = s.boats.find((b) => b.seat !== boat.seat && b.cargo && g.distance(to, b.pos) === 1);
    if (victim) {
      victim.cargo = false;
      victim.robbed = true;
      boat.cargo = true;
      s.news = 'Treasure stolen!';
    }
  }
  if (boat.cargo && g.row(to) === HOME[boat.seat]) {
    boat.cargo = false;
    s.score[boat.seat]++;
    s.news = 'Treasure delivered!';
  }
  for (const b of s.boats) if (b.seat === boat.seat) b.robbed = false;
  s.last = [from, to];
}

function rate(s: State, seat: number) {
  let total = (s.score[seat] - s.score[1 - seat]) * 1000;
  for (const b of s.boats) {
    const mine = b.seat === seat;
    const sign = mine ? 1 : -1;
    if (b.cargo) {
      total += sign * (300 - 30 * Math.abs(g.row(b.pos) - HOME[b.seat]));
      const threatened = s.boats.some(
        (e) =>
          e.seat !== b.seat &&
          !e.cargo &&
          !e.robbed &&
          g.neighbors(e.pos, ALL_DIRS).some((n) => open(s, n) && g.distance(n, b.pos) === 1),
      );
      if (mine && threatened) total -= 260;
    } else if (mine) {
      const targets = [...s.chests, ...s.boats.filter((e) => e.seat !== seat && e.cargo).map((e) => e.pos)];
      if (targets.length) total -= 9 * Math.min(...targets.map((t) => g.distance(b.pos, t)));
    }
  }
  return total;
}

export const game = defineGame({
  name: 'Harbor Run',
  description: 'Gather treasure, rob your rival, and race your loot back to harbor.',
  seats: 2,
  setup: ({ random }) => {
    const s: State = {
      islands: random.pick(LAYOUTS),
      boats: [0, 1].flatMap((seat) =>
        [1, 3, 5].map((col) => ({ seat, pos: g.at(HOME[seat], col), cargo: false, robbed: false })),
      ),
      chests: [],
      score: [0, 0],
      turn: 0,
      played: 0,
      last: null,
      news: '',
    };
    spawn(s, random);
    return s;
  },
  turn: (s) => s.turn,
  moves: {
    sail(s, a: { from: number; to: number }, { seat, random }) {
      if (!a || !legal(s, seat).some((m) => m.from === a.from && m.to === a.to))
        refuse('That boat cannot sail there');
      sail(s, a.from, a.to);
      spawn(s, random);
      s.played++;
      if (legal(s, 1 - seat).length) s.turn = 1 - seat;
    },
  },
  end: (s) => {
    const [a, b] = s.score;
    const stuck = !legal(s, s.turn).length;
    if (a < GOAL && b < GOAL && s.played < LIMIT && !stuck) return null;
    const cargo = (seat: number) => s.boats.filter((x) => x.seat === seat && x.cargo).length;
    const lead = a - b || cargo(0) - cargo(1);
    return { winners: lead > 0 ? [0] : lead < 0 ? [1] : [], label: `${a} to ${b}` };
  },
  bot: (v, { seat, random, strength }) => {
    const moves = legal(v, seat);
    if (!moves.length) return null;
    if (strength === 'easy' && random.next() < 0.3) return ['sail', random.pick(moves)];
    const best = bestOf(
      moves,
      (m) => {
        const next = { ...v, boats: v.boats.map((b) => ({ ...b })), score: v.score.slice() };
        sail(next, m.from, m.to);
        const back = v.last && m.to === v.last[0] ? 1 : 0;
        return rate(next, seat) - back + random.next() * 4;
      },
      random,
    )!;
    return ['sail', best];
  },
});

function BoatArt({ seat, cargo }: { seat: Seat; cargo: boolean }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width="88%"
      aria-hidden="true"
      stroke="var(--z-ink)"
      strokeWidth={2.8}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M22 30V5" fill="none" />
      <path d={seat === 0 ? 'M22 6L39 25H22Z' : 'M10 8H34V23H10Z'} fill={seatColor(seat)} />
      <path d="M4 30H44L37 43H11Z" fill={seatColor(seat)} />
      {cargo && (
        <g fill="var(--z-hold)">
          <path d="M26 28v-5q8-7 16 0v11H26z" />
          <path d="M26 27h16M34 26v4" fill="none" />
        </g>
      )}
    </svg>
  );
}

function IslandArt() {
  return (
    <svg
      viewBox="0 0 48 48"
      width="100%"
      aria-hidden="true"
      stroke="var(--z-ink)"
      strokeWidth={2.8}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M3 43Q8 30 24 30T45 43Z" fill="#f4d58d" />
      <path d="M24 33Q27 24 23 15" fill="none" />
      <path d="M23 15Q13 9 6 19Q16 15 23 15Q20 4 9 5Q20 7 23 15Q30 3 40 7Q29 8 23 15Q37 11 42 22Q33 16 23 15Z" fill="#5fcf95" />
    </svg>
  );
}

export default function View({ state, move, me, myTurn, result, turn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const seat = turn[0] ?? 0;
  const sel = useMove(myTurn ? legal(state, seat) : [], (m) => send(() => move('sail', m)));
  const left = LIMIT - state.played;
  return (
    <Board accent="sea" width={460}>
      <Seats
        scores={state.score.map((n) => `${n}/${GOAL}`)}
        notes={[0, 1].map((s) => `${state.boats.filter((b) => b.seat === s && b.cargo).length} aboard`)}
      />
      <Grid
        columns={7}
        look="framed"
        label="Sea chart"
        flip={table.bottom === 1}
        paths={state.last ? [state.last] : []}
        onCell={myTurn ? sel.pick : undefined}
        cell={(i) => {
          const boat = state.boats.find((b) => b.pos === i);
          const island = state.islands.includes(i);
          const chest = state.chests.includes(i);
          const home = g.row(i) === HOME[0] ? 0 : g.row(i) === HOME[1] ? 1 : undefined;
          const who = boat && (boat.seat === me && !table.shared ? 'Your' : table.whose(boat.seat));
          return {
            ...sel.cell(i),
            label: `${g.name(i)}: ${
              boat ? `${who} boat${boat.cargo ? ' with treasure' : ''}` : island ? 'island' : chest ? 'treasure' : 'sea'
            }`,
            seat: home,
            tone: island ? 'soft' : undefined,
            last: state.last?.includes(i),
            piece: boat ? `boat${boat.seat}` : false,
            content: boat ? (
              <BoatArt seat={boat.seat} cargo={boat.cargo} />
            ) : island ? (
              <IslandArt />
            ) : chest ? (
              <Figure name="chest" />
            ) : null,
          };
        }}
      />
      <Status turn={!result && myTurn ? seat : null} done={!!result}>
        {result
          ? `Final score ${result.label}`
          : `${state.news} ${myTurn ? `${table.turnOf(seat)} Move a boat.` : table.waiting} ${left <= 20 ? `${left} moves left.` : ''}`}
      </Status>
    </Board>
  );
}
