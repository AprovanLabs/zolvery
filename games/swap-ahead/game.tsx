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
  Token,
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
  COLS,
  cellOf,
  choices,
  DICE,
  GOAL,
  home,
  LIMIT,
  LOTUS,
  landing,
  left,
  OFF,
  opening,
  type Path,
  paired,
  ROWS,
  SQUARES,
  sinks,
  WATER,
  winner,
} from './path';
import './style.css';

interface Last {
  seat: number;
  from: number;
  /** The square the throw reached. */
  to: number;
  /** Where the mover ended up, which differs from `to` after falling in the water. */
  end: number;
  /** Where the enemy it hit ended up, or -1. */
  hit: number;
}

interface State extends Race {
  path: Path;
  last: Last | null;
  moves: number;
}

const turns = raceTurns<State>({
  roll: (random) => rollDice(random, DICE, BINARY),
  canMove: (s) => choices(s.path, s.turn, countLots(s.dice)).length > 0,
  auto: true,
});

const over = (s: State) => winner(s.path) >= 0 || s.moves >= LIMIT;

export const game = defineGame({
  name: 'Swap Ahead',
  description: 'Race home on an ancient Egyptian path by swapping places with lone rivals.',
  seats: 2,
  setup: ({ random }): State => {
    const s: State = { ...raceStart(), path: opening(), last: null, moves: 0 };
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
      if (!Number.isInteger(from) || from < 0 || from >= SQUARES) refuse('Pick one of your pieces');
      if (s.path[from] !== seat) refuse('You have no piece there');
      const to = landing(s.path, seat, from, countLots(s.dice));
      if (to < 0)
        refuse(
          s.path[from + countLots(s.dice)] === seat
            ? 'Your own piece is in the way'
            : 'Pieces side by side are safe',
        );
      const before = s.path.slice();
      const hit = advance(s.path, from, to);
      const moved = (who: number) =>
        s.path.findIndex((x, i) => i < SQUARES && x === who && before[i] !== who);
      s.last = {
        seat,
        from,
        to,
        end: to === WATER ? moved(seat) : to,
        hit: hit ? moved(1 - seat) : -1,
      };
      s.moves++;
      if (over(s)) {
        s.dice = [];
        s.passed = [];
      } else turns.done(s, random, hit);
    },
  },
  end: (s) => {
    const w = winner(s.path);
    if (w >= 0) return { winners: [w] };
    if (s.moves < LIMIT) return null;
    const lead = home(s.path, 0) - home(s.path, 1) || left(s.path, 1) - left(s.path, 0);
    return { winners: lead > 0 ? [0] : lead < 0 ? [1] : [] };
  },
  bot: (s, { seat, strength, random }) =>
    s.dice.length ? ['move', choose(s.path, seat, countLots(s.dice), strength, random)] : ['roll'],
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

const ROUTE = Array.from({ length: OFF + 1 }, (_, i) => cellOf(i));
const SQUARE_AT: number[] = [];
ROUTE.forEach((c, i) => {
  SQUARE_AT[c] = i;
});
const between = (a: number, b: number) =>
  a <= b ? ROUTE.slice(a, b + 1) : ROUTE.slice(b, a + 1).reverse();
/** Degrees clockwise from pointing right. */
const HEADING = ROUTE.map((c, i) => {
  const next = ROUTE[i + 1] ?? c - 1;
  return next === c + 1 ? 0 : next === c - 1 ? 180 : -90;
});

/** Walls part the rows everywhere but at the turns. */
function wall(c: number): string {
  const i = SQUARE_AT[c];
  const below = c + COLS;
  return below < ROUTE.length && Math.abs(SQUARE_AT[below] - i) !== 1 ? 'sa-wall' : '';
}

const Glyph = ({ d, turn = 0 }: { d: string; turn?: number }) => (
  <svg className="sa-glyph" viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${turn}deg` }}>
    <path d={d} />
  </svg>
);
const WAY = 'M10 7l5 5-5 5';
const WAVES = 'M3 7c3-3 6 3 9 0s6 3 9 0M3 12c3-3 6 3 9 0s6 3 9 0M3 17c3-3 6 3 9 0s6 3 9 0';
const FLOWER =
  'M12 18c-4-4-4-9 0-14 4 5 4 10 0 14zM12 18c-5 0-8-3-9-8 3 0 5 1 6.5 2.5M12 18c5 0 8-3 9-8-3 0-5 1-6.5 2.5M7 21h10';
const FLAG = 'M6 21V4M6 4h12l-3 4.5 3 4.5H6';

const spaces = (n: number) => (n === 1 ? '1 square' : `${n} squares`);

/** What a move did, without a subject, or an empty string. */
function news(l: Last | null): string {
  if (!l) return '';
  if (l.to === WATER) return 'fell in the water';
  if (l.to === OFF) return 'brought a piece home';
  if (l.hit < 0) return '';
  return sinks(l.to) ? 'knocked a piece in the water' : 'swapped places';
}

export default function View({ state, move, result, me }: ViewProps<typeof game>) {
  const { path, last } = state;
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
    const good = (l.seat === me) !== (l.to === WATER);
    return {
      by: l.seat,
      at: l.hit >= 0 ? 1 - l.seat : null,
      text: `${table.name(l.seat)} ${what}.`,
      tone: table.shared ? undefined : good ? 'good' : 'bad',
      hold: false,
    };
  });

  const open = table.active ? choices(path, turn, by) : [];
  const source = new Set(open);
  const dest = new Map<number, number[]>();
  for (const from of open) {
    const to = landing(path, turn, from, by);
    dest.set(to, [...(dest.get(to) ?? []), from]);
  }
  // Every piece that can reach the finish does the same thing there.
  const moveAt = (i: number) => (source.has(i) ? i : dest.get(i)?.[0]);

  const trail: Trail[] = [];
  const aimed = moveAt(aim);
  if (aimed !== undefined)
    trail.push({
      cells: between(aimed, landing(path, turn, aimed, by)),
      color: 'var(--z-ink)',
      width: 0.09,
      arrow: true,
      inset: 0.36,
    });
  else if (last && !result)
    trail.push({
      cells: between(last.from, last.to),
      color: `color-mix(in srgb, ${seatColor(last.seat)} 45%, white)`,
      width: 0.12,
    });
  // A band joins pieces that protect each other.
  for (let i = 0; i < SQUARES - 1; i++) {
    if (path[i] < 0 || path[i + 1] !== path[i]) continue;
    let j = i + 1;
    while (j < SQUARES - 1 && path[j + 1] === path[i]) j++;
    const cells = between(i, j);
    trail.push({ cells, color: 'var(--z-ink)', width: 0.22 });
    i = j;
  }

  const paths: number[][] = [];
  if (last) {
    const way = between(last.from, last.to);
    paths.push(last.end === last.to ? way : [...way, ROUTE[last.end]]);
    if (last.hit >= 0)
      paths.push(
        sinks(last.to) ? [ROUTE[last.to], ROUTE[WATER], ROUTE[last.hit]] : way.slice().reverse(),
      );
  }

  const cell = (c: number): Cell => {
    const i = SQUARE_AT[c];
    const movable = source.has(i);
    const target = dest.has(i);
    const disabled = !movable && !target;
    const was = !!last && !result && last.end === i;

    if (i === OFF) {
      const arrived = last?.to === OFF ? last.seat : -1;
      return {
        className: `sa-finish ${wall(c)}`,
        label: `Finish${target ? ', bring a piece home' : ''}`,
        mark: target ? 'dot' : undefined,
        won: !!result && arrived >= 0,
        disabled,
        content: arrived >= 0 && !target ? <Token seat={arrived} marked /> : <Glyph d={FLAG} />,
      };
    }

    const holder = path[i];
    const safe = paired(path, i);
    const parts = [`Square ${i + 1}`];
    if (i === WATER) parts.push('water');
    if (i === LOTUS) parts.push('lotus');
    if (holder >= 0) parts.push(`${table.whose(holder)} piece`);
    if (safe) parts.push('safe');
    if (movable) parts.push(`can move ${by}`);
    else if (target)
      parts.push(
        i === WATER
          ? 'fall in here'
          : holder < 0
            ? 'move here'
            : sinks(i)
              ? 'knock in the water'
              : 'swap here',
      );
    const glyph =
      i === WATER ? (
        <Glyph d={WAVES} />
      ) : i === LOTUS ? (
        <Glyph d={FLOWER} />
      ) : holder < 0 && !target ? (
        <Glyph d={WAY} turn={HEADING[i]} />
      ) : null;
    return {
      className: `${wall(c)} ${i === WATER ? 'sa-water' : i === LOTUS ? 'sa-lotus' : ''}`,
      label: parts.join(', '),
      tone: movable ? 'hold' : undefined,
      mark: target ? (holder >= 0 ? 'ring' : 'dot') : undefined,
      last: was,
      disabled,
      content: (
        <>
          {glyph}
          {holder >= 0 && <Token seat={holder} marked />}
        </>
      ),
    };
  };

  const what = news(last);
  const again = !!last && last.hit >= 0 && last.seat === turn && !thrower.race.passed.length;
  const told = last && what ? `${table.name(last.seat)} ${what}.` : '';
  const lead =
    passed ||
    (again ? (sinks(last!.to) ? 'Splash! Another throw.' : 'Swap! Another throw.') : told);
  let hint: string;
  if (result) {
    const w = winner(path);
    hint =
      w >= 0
        ? `${table.say(w, 'have', 'has')} ${GOAL} pieces home.`
        : state.moves >= LIMIT
          ? `${LIMIT} moves played.`
          : 'The game is over.';
  } else if (!table.active) hint = passed || table.waiting;
  else if (!dice.length) hint = `${lead || table.turnOf(turn)} Roll the dice.`;
  else if (lead) hint = `${lead} Move ${by}.`;
  else hint = `${table.turnOf(turn)} Move ${spaces(by)}.`;

  return (
    <Board accent="stone" width={440}>
      <Seats
        beat={beat}
        scores={[0, 1].map((seat) => `${home(path, seat)}/${GOAL}`)}
        notes={['home', 'home']}
      />
      <Grid
        className="sa-board"
        label="Path"
        columns={COLS}
        rows={ROWS}
        maxCell={84}
        cell={cell}
        trail={trail}
        paths={paths}
        onAim={(c) => setAim(c === null ? -1 : SQUARE_AT[c])}
        onCell={(c) => {
          const from = moveAt(SQUARE_AT[c]);
          if (from !== undefined) send(() => move('move', from));
        }}
      />
      <Dice {...thrower.dice} count={DICE} sticks total={countLots} />
      <Status beat={beat} done={!!result} turn={table.active && !result && turn}>
        {hint}
      </Status>
    </Board>
  );
}
