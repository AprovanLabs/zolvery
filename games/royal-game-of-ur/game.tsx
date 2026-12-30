import {
  BINARY,
  Board,
  type Cell,
  Dice,
  defineGame,
  Grid,
  grid,
  type Race,
  raceStart,
  raceTurns,
  refuse,
  rollDice,
  Seats,
  Status,
  sumDice,
  Token,
  usePassed,
  useRoll,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  advance,
  cellOf,
  choices,
  DICE,
  HOME,
  isRosette,
  isShared,
  landing,
  opening,
  PIECES,
  START,
} from './track';
import './style.css';

interface Last {
  seat: number;
  from: number;
  to: number;
  captured: boolean;
}

interface State extends Race {
  sides: number[][];
  last: Last | null;
}

const turns = raceTurns<State>({
  roll: (random) => rollDice(random, DICE, BINARY),
  canMove: (s) => choices(s.sides, s.turn, sumDice(s.dice)).length > 0,
  auto: true,
});

export const game = defineGame({
  name: 'Royal Game of Ur',
  description: 'Race seven pieces home on a board 4,500 years old.',
  seats: 2,
  setup: ({ random }): State => {
    const s: State = { ...raceStart(), sides: opening(), last: null };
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
      if (!Number.isInteger(from) || from < START || from >= HOME)
        refuse('Pick one of your pieces');
      if (!s.sides[seat][from]) refuse('You have no piece there');
      const to = landing(s.sides, seat, from, sumDice(s.dice));
      if (to < 0) refuse("That piece can't move");
      const captured = advance(s.sides, seat, from, to);
      s.last = { seat, from, to, captured };
      if (s.sides[seat][HOME] === PIECES) {
        s.dice = [];
        s.passed = [];
      } else turns.done(s, random, isRosette(to));
    },
  },
  end: ({ sides }) => {
    const winner = sides.findIndex((side) => side[HOME] === PIECES);
    return winner < 0 ? null : { winners: [winner] };
  },
  bot: (s, { seat, strength, random }) =>
    s.dice.length ? ['move', choose(s.sides, seat, sumDice(s.dice), strength, random)] : ['roll'],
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

const board = grid(3, 8);

function Rosette() {
  return (
    <svg className="u-rosette" viewBox="-12 -12 24 24" aria-hidden="true">
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <ellipse key={a} cx="0" cy="-6.2" rx="2.3" ry="4" transform={`rotate(${a})`} />
      ))}
      <circle r="2.4" />
    </svg>
  );
}

/** Seat 1's pieces carry a ring, so color isn't the only difference. */
const Piece = ({ seat, count }: { seat: number; count?: number }) => (
  <Token seat={seat} crowned={seat === 1 && count === undefined} count={count} />
);

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const { sides, last } = state;
  const table = useTable();
  const send = useSend();
  const thrower = useRoll(state, () => send(() => move('roll')));
  const { turn, dice } = thrower.race;
  const passed = usePassed(thrower.race.passed, sumDice);
  const roll = sumDice(dice);
  const bottom = table.bottom;

  const cellFor = (seat: number, at: number) => {
    const edge = seat === bottom ? 2 : 0;
    if (at === START) return board.at(edge, 4);
    if (at === HOME) return board.at(edge, 5);
    const { along, lane } = cellOf(at);
    return board.at(lane ? 1 : edge, along);
  };

  // What each cell is: the seat whose edge it is on, and its place on the path.
  const spots: { seat: number; at: number }[] = [];
  for (let seat = 0; seat < 2; seat++)
    for (let at = START; at <= HOME; at++)
      spots[cellFor(seat, at)] = { seat: isShared(at) ? turn : seat, at };

  const paths: number[][] = [];
  if (last)
    paths.push(
      Array.from({ length: last.to - last.from + 1 }, (_, k) => cellFor(last.seat, last.from + k)),
    );

  const open = table.active ? choices(sides, turn, roll) : [];
  const source = new Map<number, number>();
  const dest = new Map<number, number>();
  for (const from of open) {
    source.set(cellFor(turn, from), from);
    dest.set(cellFor(turn, from + roll), from);
  }

  const cell = (i: number): Cell => {
    const { seat, at } = spots[i];
    const movable = source.has(i);
    const target = dest.has(i);
    const was = last && !result && cellFor(last.seat, last.to) === i;

    if (at === START || at === HOME) {
      const n = sides[seat][at];
      const where = at === START ? 'waiting' : 'home';
      return {
        className: 'u-off',
        count: n,
        won: at === HOME && !!result?.winners.includes(seat) && n === PIECES,
        label: `${table.whose(seat)} pieces ${where}: ${n}${movable ? ', enter one' : ''}`,
        content: n ? (
          <Piece seat={seat} count={n} />
        ) : (
          <svg className="u-none" viewBox="0 0 24 24" aria-hidden="true">
            <path d={at === START ? 'M18 12H6m5-5-5 5 5 5' : 'M6 12.5l4 4 8-9'} />
          </svg>
        ),
        tone: movable ? 'hold' : undefined,
        mark: target ? 'dot' : undefined,
        disabled: !movable && !target,
      };
    }

    const holder = isShared(at)
      ? sides[0][at]
        ? 0
        : sides[1][at]
          ? 1
          : -1
      : sides[seat][at]
        ? seat
        : -1;
    const rosette = isRosette(at);
    const name = isShared(at) ? `Middle square ${at - 4}` : `${table.whose(seat)} square ${at}`;
    const parts = [name];
    if (rosette) parts.push(at === 8 ? 'safe rosette' : 'rosette');
    if (holder >= 0) parts.push(`${table.whose(holder)} piece`);
    if (movable) parts.push(`can move ${roll}`);
    else if (target) parts.push(holder >= 0 ? 'capture here' : 'move here');
    return {
      label: parts.join(', '),
      className: was ? 'u-was' : undefined,
      content: (
        <>
          {rosette && <Rosette />}
          {holder >= 0 && <Piece seat={holder} />}
        </>
      ),
      tone: movable ? 'hold' : undefined,
      mark: target ? (holder >= 0 ? 'ring' : 'dot') : undefined,
      disabled: !movable && !target,
    };
  };

  const again = last && isRosette(last.to) && last.seat === turn && !thrower.race.passed.length;
  let hint = '';
  if (result) hint = '';
  else if (!table.active) hint = passed || table.waiting;
  else if (!dice.length) {
    const news = passed || (again ? 'Another throw!' : '');
    const hit = !news && last?.captured && last.seat !== turn;
    const lead = news || (hit ? `${table.name(last.seat)} captured a piece.` : '');
    hint = `${lead ? `${lead} ` : ''}${again && !table.shared ? '' : `${table.turnOf(turn)} `}Roll the dice.`;
  } else if (again) hint = `Another throw! Move a piece ${roll}.`;
  else if (passed) hint = `${passed} ${table.shared ? `${table.turnOf(turn)} ` : ''}Move ${roll}.`;
  else if (last?.captured && last.seat !== turn)
    hint = `${table.name(last.seat)} captured a piece. Move ${roll}.`;
  else hint = `${table.turnOf(turn)} Move a piece ${roll}.`;

  return (
    <Board fill className="ur">
      <Seats scores={sides.map((s) => `${s[HOME]}/${PIECES}`)} />
      <Grid
        className="u-board"
        label="Board"
        columns={8}
        rows={3}
        look="tiles"
        gap={4}
        maxCell={64}
        cell={cell}
        paths={paths}
        onCell={(i) => {
          const from = source.get(i) ?? dest.get(i);
          if (from !== undefined) send(() => move('move', from));
        }}
      />
      <Dice {...thrower.dice} count={DICE} pyramid total />
      <Status>{hint}</Status>
    </Board>
  );
}
