import {
  Board,
  type Cell,
  Dice,
  defineGame,
  Grid,
  type Places,
  type Race,
  raceStart,
  raceTurns,
  refuse,
  Seats,
  Status,
  seatColor,
  Token,
  Tower,
  type Trail,
  useDraft,
  useRoll,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  advance,
  CENTER,
  choices,
  earnsThrow,
  GATE,
  HOME,
  holder,
  isBig,
  landing,
  NAMES,
  opening,
  route,
  START,
  STICKS,
  spotOf,
  stepsOf,
  throwSticks,
} from './track';
import './style.css';

interface Last {
  seat: number;
  from: number;
  to: number;
  steps: number;
  /** Pieces moved together. */
  moved: number;
  /** The seat whose pieces were captured, or -1. */
  hit: number;
  taken: number;
}

export interface State extends Race {
  pieces: number;
  sides: number[][];
  last: Last | null;
}

const TURNS = [2, 3, 4].map((seats) =>
  raceTurns<State>({ seats, roll: throwSticks, canMove: () => true, auto: true }),
);
const turnsOf = (s: State) => TURNS[s.sides.length - 2];
const winnerOf = (s: State) => s.sides.findIndex((side) => side[HOME] === s.pieces);

export const game = defineGame({
  name: 'Yut Nori',
  description:
    "Throw sticks, cut across the corners, and stack your pieces in Korea's New Year race.",
  seats: [2, 4],
  settings: {
    pieces: {
      type: 'choice',
      label: 'Pieces each',
      options: [
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ],
      default: '3',
    },
  },
  setup: ({ random, seats, settings }): State => {
    const pieces = Math.min(4, Math.max(2, Number(settings.pieces) || 3));
    const s: State = { ...raceStart(), pieces, sides: opening(pieces, seats), last: null };
    turnsOf(s).start(s, random);
    return s;
  },
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      turnsOf(s).roll(s, random);
    },
    move(s, from: number, { seat, random }) {
      const turns = turnsOf(s);
      turns.ready(s);
      if (!Number.isInteger(from) || from < START || from >= HOME)
        refuse('Pick one of your pieces');
      const mine = s.sides[seat];
      if (!mine[from]) refuse('You have no piece there');
      const steps = stepsOf(s.dice);
      const to = landing(from, steps);
      const moved = from === START ? 1 : mine[from];
      const there = to === HOME ? -1 : holder(s.sides, to);
      const taken = advance(s.sides, seat, from, to);
      s.last = { seat, from, to, steps, moved, hit: taken ? there : -1, taken };
      if (mine[HOME] === s.pieces) s.dice = [];
      else turns.done(s, random, taken > 0 || earnsThrow(steps));
    },
  },
  end: (s) => {
    const winner = winnerOf(s);
    return winner < 0 ? null : { winners: [winner] };
  },
  bot: (s, { seat, strength, random }) =>
    s.dice.length
      ? ['move', choose(s.sides, seat, stepsOf(s.dice), s.pieces, strength, random)]
      : ['roll'],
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

// The drawn board. Cells 1-29 are stations, 30 is the way home, and each
// seat's waiting pieces follow.
const EDGE = 0.68;
const GAP = 1.15;
const SIDE = EDGE * 2 + GAP * 5;
const BENCH = SIDE + 0.5;
const benchOf = (seat: number) => HOME + 1 + seat;

const STATIONS: [number, number][] = Array.from({ length: HOME }, (_, at) => {
  const [x, y] = spotOf(at || GATE);
  return [EDGE + x * GAP, EDGE + y * GAP];
});
const EXIT: [number, number] = [SIDE - EDGE, BENCH];

const LAYOUTS: Places[] = [2, 3, 4].map((seats) => ({
  width: SIDE,
  height: BENCH + EDGE,
  at: [
    ...STATIONS,
    EXIT,
    ...Array.from({ length: seats }, (_, s): [number, number] => [EDGE + s * 1.2, BENCH]),
  ],
}));

const LINKS: [number, number][] = [];
for (let at = 1; at < GATE; at++) LINKS.push([at, at + 1]);
LINKS.push([GATE, 1], [5, 15], [10, GATE]);

const cellOf = (seat: number, at: number) => (at === START ? benchOf(seat) : at);
const pathOf = (seat: number, from: number, steps: number) => [
  cellOf(seat, from),
  ...(from === START ? [GATE] : []),
  ...route(from, steps),
];

const ARROW = 'M-0.3 0H0.3M0.12-0.18 0.3 0 0.12 0.18';

function Ground() {
  const [gx, gy] = STATIONS[GATE];
  return (
    <>
      <path className="yn-way" d={`M${gx} ${gy + 0.5}V${BENCH - 0.45}`} />
      {/* Arrows show the way around and the way in at each shortcut. */}
      {[5, 10].map((at) => {
        const [x, y] = STATIONS[at];
        return (
          <path
            key={at}
            className="yn-arrow"
            transform={`translate(${x} ${y}) rotate(${at === 5 ? 135 : 45}) translate(0.74 0) scale(0.75)`}
            d={ARROW}
          />
        );
      })}
      {STATIONS.slice(1).map(([x, y], k) => (
        <circle
          key={k}
          className={isBig(k + 1) ? 'yn-big' : 'yn-stop'}
          cx={x}
          cy={y}
          r={isBig(k + 1) ? 0.4 : 0.24}
        />
      ))}
      <path
        className="yn-arrow"
        transform={`translate(${gx} ${gy}) rotate(-90) scale(0.7)`}
        d={ARROW}
      />
    </>
  );
}

const nameOf = (at: number) =>
  at === GATE
    ? 'Starting corner'
    : at === CENTER
      ? 'Center'
      : at === 5
        ? 'First corner'
        : at === 10
          ? 'Far corner'
          : at === 15
            ? 'Last corner'
            : at > GATE
              ? `Shortcut ${at - GATE}`
              : `Station ${at}`;

const count = (n: number) => (n === 1 ? 'a piece' : `${n} pieces`);

function Stack({ seat, n }: { seat: number; n: number }) {
  return n === 1 ? (
    <Token seat={seat} marked />
  ) : (
    <Tower layers={Array<number>(n).fill(seat)} marked count />
  );
}

const KEYS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const { sides, last, pieces } = state;
  const table = useTable();
  const send = useSend();
  const thrower = useRoll(state, () => send(() => move('roll')));
  const { turn, dice } = thrower.race;
  const steps = stepsOf(dice);
  const [aim, setAim] = useDraft<number | null>(null);

  const open = table.active && steps ? choices(sides, turn) : [];
  const source = new Map<number, number>();
  const dest = new Map<number, number[]>();
  for (const from of open) {
    source.set(cellOf(turn, from), from);
    const to = landing(from, steps);
    dest.set(to, [...(dest.get(to) ?? []), from]);
  }
  const moveAt = (i: number) => {
    const from = source.get(i);
    if (from !== undefined) return from;
    const ways = dest.get(i);
    return ways?.length === 1 ? ways[0] : undefined;
  };

  const aimed = aim === null ? undefined : moveAt(aim);
  const trail: Trail[] = [];
  if (last && !open.length)
    trail.push({
      cells: pathOf(last.seat, last.from, last.steps).slice(last.from === START ? 1 : 0),
      color: seatColor(last.seat),
      width: 0.2,
    });
  for (const from of open)
    if (aimed === undefined || aimed === from)
      trail.push({
        cells: pathOf(turn, from, steps).slice(from === START ? 1 : 0),
        color: seatColor(turn),
        width: aimed === from || open.length === 1 ? 0.24 : 0.14,
      });

  const cell = (i: number): Cell => {
    if (i === START) return { hidden: true };
    const from = moveAt(i);
    const movable = source.has(i);
    const target = !movable && from !== undefined;
    if (i > HOME) {
      const seat = i - HOME - 1;
      const n = sides[seat][START];
      return {
        className: 'yn-bench',
        count: n,
        piece: `p${seat}`,
        label: `${table.whose(seat)} pieces waiting: ${n}${movable ? ', enter one' : ''}`,
        content: n ? (
          <Tower layers={Array<number>(n).fill(seat)} marked count />
        ) : (
          <span className="yn-none" style={{ borderColor: seatColor(seat) }} />
        ),
        tone: movable ? 'hold' : undefined,
        disabled: !movable,
      };
    }
    if (i === HOME)
      return {
        className: 'yn-exit',
        label: `Home${target ? ', finish here' : ''}`,
        mark: target ? 'dot' : undefined,
        disabled: !target,
        content: (
          <svg className="yn-flag" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 21V4m0 1h11l-3 4 3 4H7" />
          </svg>
        ),
      };
    const who = holder(sides, i);
    const n = who < 0 ? 0 : sides[who][i];
    const words = [nameOf(i)];
    if (who >= 0)
      words.push(n === 1 ? `${table.whose(who)} piece` : `${table.whose(who)} ${n} pieces`);
    if (movable) words.push(`can move ${steps}`);
    else if (target) words.push(who >= 0 ? 'capture here' : 'move here');
    return {
      label: words.join(', '),
      className: isBig(i) ? 'yn-wide' : undefined,
      seat: target && who < 0 ? turn : undefined,
      piece: who >= 0 ? `p${who}` : false,
      content: who >= 0 ? <Stack seat={who} n={n} /> : null,
      tone: movable ? 'hold' : undefined,
      mark: target ? (who >= 0 ? 'ring' : 'dot') : undefined,
      disabled: from === undefined,
    };
  };

  // Arrow keys hop from one piece that can move to the next.
  const hop = (key: string, i: number) => {
    const by = KEYS[key];
    if (!by || !open.length) return false;
    const at = open.indexOf(moveAt(i) ?? -1);
    const next = at < 0 ? 0 : (at + by + open.length) % open.length;
    document
      .querySelector<HTMLElement>(`.yn-board [data-cell="${cellOf(turn, open[next])}"]`)
      ?.focus();
    return true;
  };

  const again = !!last && last.seat === turn;
  const lead = table.shared ? `${table.turnOf(turn)} ` : '';
  let news = '';
  if (last?.taken && last.seat !== turn)
    news = `${table.say(last.seat, 'captured', 'captured')} ${count(last.taken)}. `;
  else if (last && last.to === HOME && last.seat !== turn)
    news = `${table.say(last.seat, 'brought', 'brought')} ${count(last.moved)} home. `;
  const why = again
    ? last.taken
      ? `Captured ${count(last.taken)}! `
      : `${NAMES[last.steps]}! `
    : '';

  let hint: string;
  if (result)
    hint = winnerOf(state) < 0 ? 'The match ended early.' : `All ${pieces} pieces are home.`;
  else if (!table.active) hint = table.waiting;
  else if (!steps) hint = again ? `${why}Throw again.` : `${news || lead}Throw the sticks.`;
  else if (again) hint = `${why}Extra throw: move ${steps}.`;
  else if (news) hint = `${news}Move ${steps}.`;
  else hint = `${lead}${NAMES[steps]}: move ${steps}.`;

  return (
    <Board accent="stone" width={680} className="yut">
      <Seats
        compact
        scores={sides.map((side, seat) => (
          <span key={seat} className="yn-score">
            <Token seat={seat} marked size={20} label="Home" />
            {side[HOME]}/{pieces}
          </span>
        ))}
      />
      <Grid
        className="yn-board"
        label="Board"
        places={LAYOUTS[sides.length - 2]}
        points={LINKS}
        ground={<Ground />}
        maxCell={56}
        cell={cell}
        trail={trail}
        paths={last ? [pathOf(last.seat, last.from, last.steps)] : []}
        onAim={setAim}
        onKey={hop}
        onCell={(i) => {
          const from = moveAt(i);
          if (from !== undefined) send(() => move('move', from));
        }}
      />
      <Dice {...thrower.dice} count={STICKS} sticks total={stepsOf} />
      <Status turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
