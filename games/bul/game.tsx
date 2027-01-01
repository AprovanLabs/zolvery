import {
  type Beat,
  BINARY,
  Board,
  type Cell,
  countLots,
  Dice,
  defineGame,
  Grid,
  type Race,
  raceStart,
  raceTurns,
  refuse,
  rollDice,
  Seats,
  Status,
  seatColor,
  Tower,
  type Trail,
  useBeat,
  useDraft,
  usePassed,
  useRoll,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  advance,
  along,
  choices,
  DICE,
  type Field,
  free,
  HOME,
  held,
  indexOf,
  LIMIT,
  landing,
  OFF,
  opening,
  type Stack,
  winner,
} from './road';
import './style.css';

interface Last {
  seat: number;
  from: number;
  to: number;
  /** Enemy pieces captured, or carried off when the piece left the road. */
  foes: number;
  /** Own pieces rescued, or brought home when the piece left the road. */
  friends: number;
}

interface State extends Race, Field {
  last: Last | null;
  moves: number;
}

const turns = raceTurns<State>({
  roll: (random) => rollDice(random, DICE, BINARY),
  canMove: (s) => choices(s, s.turn, countLots(s.dice)).length > 0,
  auto: true,
});

const over = (s: State) => winner(s) >= 0 || s.moves >= LIMIT;

export const game = defineGame({
  name: 'Bul',
  description: 'Throw corn kernels and carry off enemy pieces in this Maya race.',
  seats: 2,
  setup: ({ random }): State => {
    const s: State = { ...raceStart(), ...opening(), last: null, moves: 0 };
    turns.start(s, random);
    return s;
  },
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      turns.roll(s, random);
    },
    move(s, from: number, { seat, random }) {
      turns.ready(s);
      if (!Number.isInteger(from) || from < HOME || from >= OFF) refuse('Pick one of your pieces');
      if (from === HOME ? !s.home[seat] : s.road[indexOf(seat, from)]?.seat !== seat)
        refuse('You have no piece there');
      const to = landing(s, seat, from, countLots(s.dice));
      if (to < 0) refuse('Your own piece is in the way');
      const hit = advance(s, seat, from, to);
      s.last = {
        seat,
        from,
        to,
        foes: !hit ? 0 : to === OFF ? hit.foes : 1 + hit.friends,
        friends: !hit ? 0 : to === OFF ? hit.friends : hit.foes,
      };
      s.moves++;
      if (over(s)) {
        s.dice = [];
        s.passed = [];
      } else turns.done(s, random);
    },
  },
  end: (s) => {
    const w = winner(s);
    if (w >= 0) return { winners: [w] };
    if (s.moves < LIMIT) return null;
    const lead = free(s, 0) - free(s, 1) || s.taken[0] - s.taken[1];
    return { winners: lead > 0 ? [0] : lead < 0 ? [1] : [] };
  },
  bot: (s, { seat, strength, random }) =>
    s.dice.length ? ['move', choose(s, seat, countLots(s.dice), strength, random)] : ['roll'],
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

// The road winds up a board four cells wide from seat 0's home at the bottom left.
const COLS = 4;
const ROWS = 3;
const ROUTE = Array.from({ length: OFF + 1 }, (_, k) => {
  const row = Math.floor(k / COLS);
  const col = row % 2 ? COLS - 1 - (k % COLS) : k % COLS;
  return (ROWS - 1 - row) * COLS + col;
});
const cellFor = (seat: number, at: number) => ROUTE[seat === 0 ? at : OFF - at];
/** Degrees clockwise from pointing right, for the way seat 0 leaves each stop. */
const HEADING = ROUTE.map((c, k) => {
  const next = ROUTE[k + 1];
  if (next === undefined) return 0;
  return next === c + 1 ? 0 : next === c - 1 ? 180 : -90;
});
const between = (seat: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, k) => cellFor(seat, from + k));

const ROAD: Trail[] = [
  { cells: ROUTE, color: 'var(--z-ink)', width: 0.3 },
  { cells: ROUTE, color: 'var(--z-paper)', width: 0.25 },
];

const layersOf = (s: Stack) => [
  ...Array<number>(s.friends).fill(s.seat),
  ...Array<number>(s.foes).fill(1 - s.seat),
  s.seat,
];

const many = (n: number, one: string) => (n === 1 ? `a ${one}` : `${n} ${one}s`);
const spaces = (n: number) => (n === 1 ? '1 space' : `${n} spaces`);

/** What a move did, without a subject, or an empty string. */
function news(l: Last | null): string {
  if (!l) return '';
  if (l.to === OFF) {
    if (l.foes && l.friends)
      return `carried off ${many(l.foes, 'prisoner')} and freed ${l.friends}`;
    if (l.foes) return `carried off ${many(l.foes, 'prisoner')}`;
    if (l.friends) return `freed ${many(l.friends, 'piece')}`;
    return '';
  }
  if (!l.foes) return '';
  const took = `captured ${many(l.foes, 'piece')}`;
  return l.friends ? `${took} and rescued ${l.friends}` : took;
}

export default function View({ state, move, result, me }: ViewProps<typeof game>) {
  const { last } = state;
  const table = useTable();
  const send = useSend();
  const thrower = useRoll(state, () => send(() => move('roll')));
  const { turn, dice } = thrower.race;
  const passed = usePassed(thrower.race.passed, countLots);
  const by = countLots(dice);
  const [aim, setAim] = useDraft(-1);

  const beat = useBeat(state, (was, now): Beat | null => {
    const l = now.last;
    const what = news(l);
    if (!l || !what || now.moves === was.moves) return null;
    const mine = !table.shared && l.seat === me;
    return {
      by: l.seat,
      at: l.foes ? 1 - l.seat : null,
      text: `${table.name(l.seat)} ${what}.`,
      tone: table.shared ? undefined : mine ? 'good' : 'bad',
      hold: false,
    };
  });

  const open = table.active ? choices(state, turn, by) : [];
  const source = new Map<number, number>();
  const dest = new Map<number, number[]>();
  for (const from of open) {
    source.set(cellFor(turn, from), from);
    const to = cellFor(turn, landing(state, turn, from, by));
    dest.set(to, [...(dest.get(to) ?? []), from]);
  }
  const moveAt = (i: number) => {
    const into = dest.get(i);
    return source.get(i) ?? (into?.length === 1 ? into[0] : undefined);
  };

  const aimed = moveAt(aim);
  const trail = ROAD.slice();
  if (aimed !== undefined)
    trail.push({
      cells: between(turn, aimed, landing(state, turn, aimed, by)),
      color: 'var(--z-ink)',
      width: 0.25,
    });
  else if (last && !result)
    trail.push({
      cells: between(last.seat, last.from, last.to),
      color: seatColor(last.seat),
      width: 0.13,
    });

  const paths: number[][] = [];
  if (last) {
    const way = between(last.seat, last.from, last.to);
    // A piece that leaves the road comes back to its own home.
    paths.push(last.to === OFF ? [...way, cellFor(last.seat, HOME)] : way);
  }

  const cell = (i: number): Cell => {
    const k = ROUTE.indexOf(i);
    const movable = source.has(i);
    const target = dest.has(i);
    const disabled = moveAt(i) === undefined;

    if (k === HOME || k === OFF) {
      const seat = k === HOME ? 0 : 1;
      const n = state.home[seat];
      const parts = [`${table.whose(seat)} home: ${n} waiting`];
      if (movable) parts.push('enter one');
      if (target) parts.push('leave the road here');
      return {
        className: 'bul-home',
        label: parts.join(', '),
        seat,
        tone: movable ? 'hold' : undefined,
        mark: target ? 'ring' : undefined,
        count: n,
        won: !!result?.winners.includes(seat) && n > 0,
        disabled,
        content: n ? (
          <Tower layers={Array<number>(n).fill(seat)} count={false}>
            {n}
          </Tower>
        ) : undefined,
      };
    }

    const s = state.road[k - 1];
    const parts = [`Space ${along(table.bottom, k - 1)}`];
    if (s) {
      parts.push(`${table.whose(s.seat)} piece`);
      if (s.foes) parts.push(`holding ${many(s.foes, 'prisoner')}`);
      if (s.friends) parts.push(`carrying ${many(s.friends, 'rescued piece')}`);
    }
    if (movable) parts.push(`can move ${by}`);
    else if (target) parts.push(s ? 'capture here' : 'move here');
    return {
      className: 'bul-space',
      label: parts.join(', '),
      tone: movable ? 'hold' : undefined,
      mark: target ? (s ? 'ring' : 'dot') : undefined,
      last: !!last && last.to < OFF && cellFor(last.seat, last.to) === i,
      won: !!s && !!result?.winners.includes(s.seat),
      disabled,
      content: s ? (
        <Tower layers={layersOf(s)} marked count={s.foes + s.friends >= 3} />
      ) : target ? undefined : (
        <svg
          className="bul-way"
          viewBox="0 0 24 24"
          aria-hidden="true"
          // Turning the board around for seat 1 also turns seat 0's way into theirs.
          style={{ rotate: `${HEADING[table.bottom === 1 ? k - 1 : k]}deg` }}
        >
          <path d="M10 7l5 5-5 5" />
        </svg>
      ),
    };
  };

  const what = news(last);
  const told = last && what ? `${table.name(last.seat)} ${what}.` : '';
  let hint: string;
  if (result) {
    const w = winner(state);
    hint =
      w >= 0
        ? `${table.say(1 - w, 'have', 'has')} no free pieces left.`
        : state.moves >= LIMIT
          ? `${LIMIT} moves played.`
          : 'The game is over.';
  } else if (!table.active) hint = passed || table.waiting;
  else if (!dice.length) hint = `${passed || told || table.turnOf(turn)} Roll the dice.`;
  else if (passed || told) hint = `${passed || told} Move ${by}.`;
  else hint = `${table.turnOf(turn)} Move ${spaces(by)}.`;

  const counts = [0, 1].map((seat) => ({ free: free(state, seat), held: held(state, seat) }));
  return (
    <Board accent="stone" width={460}>
      <Seats
        beat={beat}
        scores={counts.map((c) => c.free)}
        notes={counts.map((c) =>
          c.held ? `free, ${c.held} captured` : c.free === 1 ? 'free piece' : 'free pieces',
        )}
      />
      <Grid
        className="bul-road"
        label="Road"
        columns={COLS}
        rows={ROWS}
        points={[]}
        flip={table.bottom === 1}
        maxCell={100}
        cell={cell}
        trail={trail}
        paths={paths}
        onAim={(i) => setAim(i ?? -1)}
        onCell={(i) => {
          const from = moveAt(i);
          if (from !== undefined) send(() => move('move', from));
        }}
      />
      <Dice {...thrower.dice} count={DICE} kernels total={countLots} />
      <Status beat={beat} done={!!result} turn={table.active && !result && turn}>
        {hint}
      </Status>
    </Board>
  );
}
