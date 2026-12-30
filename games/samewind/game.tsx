import { type CSSProperties, useEffect, useRef } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  Meter,
  Seats,
  Status,
  seatColor,
  type Trail,
  useDraft,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  EACH,
  g,
  left,
  open,
  outcome,
  over,
  ROCK,
  remaining,
  SIZE,
  sail,
  start,
  voyage,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Samewind',
  description: 'Sail to catch fish, while the same wind carries your rival the same way.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    sail(s, to: number, { seat }) {
      sail(s, seat, to);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => ['sail', choose(s, seat, strength, random)],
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

const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;

/** Each seat's boat has a sail of its own shape. */
function Boat({ seat, ghost }: { seat: number; ghost?: boolean }) {
  return (
    <svg
      className={ghost ? 'w-boat w-ghost' : 'w-boat'}
      data-piece={ghost ? undefined : `boat${seat}`}
      viewBox="0 0 48 48"
      style={tint(seat)}
      aria-hidden="true"
    >
      <path d="M23 4v28" />
      {seat === 0 ? (
        <path className="w-fill" d="M23 6c9 5 15 13 16 22H23z" />
      ) : (
        <path className="w-fill" d="M23 7h15v21H23z" />
      )}
      <path className="w-jib" d="M19 11v17H8z" />
      <path className="w-fill" d="M5 32h38l-7 10H12z" />
    </svg>
  );
}

function Fish({ value }: { value: number }) {
  return (
    <span className="w-fish" data-piece={`fish${value}`} data-value={value} aria-hidden="true">
      <svg viewBox="0 0 48 40" aria-hidden="true">
        <path d="M3 20C9 5 27 3 36 15l9-8v26l-9-8C27 37 9 35 3 20z" />
      </svg>
      <b>{value}</b>
    </span>
  );
}

/** Whether the latest press came from a finger, which can't hover to preview. */
function useTouch() {
  const touch = useRef(false);
  useEffect(() => {
    const on = new AbortController();
    const o = { signal: on.signal, capture: true };
    document.addEventListener('pointerdown', (e) => (touch.current = e.pointerType !== 'mouse'), o);
    document.addEventListener('keydown', () => (touch.current = false), o);
    return () => on.abort();
  }, []);
  return touch;
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const touch = useTouch();
  const [hover, setHover] = useDraft<number | null>(null);
  const [held, setHeld] = useDraft<number | null>(null);
  const { sea, boats, turn, last, scores } = state;
  const list = table.active ? open(state) : [];
  const find = (i: number | null) => (i === null ? undefined : list.find((c) => c.to === i));
  const course = find(held) ?? find(hover);
  const ahead = course ? voyage(state, course) : null;

  useKeys((k) => {
    if (k === 'Escape' && held !== null) {
      setHeld(null);
      return true;
    }
  });

  // The mouse and keyboard preview before pressing, so they sail at once.
  const press = (i: number) => {
    if (!find(i)) return;
    if (held === i || !touch.current) {
      setHeld(null);
      send(() => move('sail', i));
    } else setHeld(i);
  };

  const shown = ahead ?? last;
  const overlap = !!shown && shown.paths[0].some((i) => shown.paths[1].includes(i));
  const trail: Trail[] = shown
    ? shown.paths.flatMap((cells, seat) =>
        cells.length > 1
          ? [
              {
                cells,
                color: seatColor(seat),
                width: ahead ? 0.26 : 0.12,
                offset: overlap ? 0.14 : 0,
              },
            ]
          : [],
      )
    : [];

  const cell = (i: number): Cell => {
    const where = g.name(i);
    const v = sea[i];
    const boat = boats.indexOf(i);
    const c = find(i);
    const by = ahead ? ahead.paths.findIndex((p) => p.indexOf(i) > 0) : -1;
    const stops = ahead ? ahead.paths.findIndex((p) => p.length > 1 && p[p.length - 1] === i) : -1;
    const what =
      boat >= 0
        ? `${table.whose(boat)} boat`
        : v === ROCK
          ? 'rock'
          : v
            ? `fish worth ${v}`
            : 'open water';
    const offer = c ? `, sail here to catch ${c.gain} and give ${c.gift}` : '';
    const gain = ahead && stops >= 0 ? ahead.caught[stops] : 0;
    return {
      label: `${where}, ${what}${offer}`,
      content:
        boat >= 0 ? (
          <Boat seat={boat} />
        ) : v === ROCK ? (
          <Figure name="rock" />
        ) : stops >= 0 ? (
          <>
            {v > 0 ? <Fish value={v} /> : <Boat seat={stops} ghost />}
            {gain > 0 && <em className="w-gain">+{gain}</em>}
          </>
        ) : v ? (
          <Fish value={v} />
        ) : null,
      piece: v === ROCK ? false : undefined,
      disabled: !c,
      mark: c && !v && !ahead ? 'dot' : undefined,
      seat: stops >= 0 ? stops : undefined,
      className: [
        'w-cell',
        boat >= 0 && 'w-home',
        c && 'w-open',
        by >= 0 && 'w-ahead',
        stops >= 0 && 'w-stop',
        v === ROCK && 'w-rock',
      ]
        .filter(Boolean)
        .join(' '),
    };
  };

  const tally = (caught: number[], first: number, past: boolean) =>
    [first, 1 - first]
      .map((s, k) => {
        const said = `${table.say(s, past ? 'caught' : 'catch', past ? 'caught' : 'catches')} ${caught[s]}`;
        return k && table.name(s) === 'You' ? said.toLowerCase() : said;
      })
      .join(' and ');
  const news = last ? `${tally(last.caught, last.seat, true)}.` : '';
  const done = over(state);

  let hint: string;
  if (done) {
    hint = remaining(sea) ? 'Both boats are out of sails.' : 'Every fish is caught.';
  } else if (result) hint = 'The match ended early.';
  else if (!table.active) hint = news ? `${news} ${table.waiting}` : table.waiting;
  else if (ahead)
    hint = `${tally(ahead.caught, turn, false)}.${held !== null ? ' Tap again to sail.' : ''}`;
  else if (!last) hint = `${table.turnOf(turn)} Sail straight. The wind carries both boats.`;
  else if (left(state, turn) === 1) hint = `${news} ${table.whose(turn)} last sail.`;
  else hint = `${news} ${table.turnOf(turn)}`;

  return (
    <Board accent="sea" width={510} className="samewind">
      <Seats
        scores={scores}
        notes={[0, 1].map((s) => (
          <Meter key={s} label="Sails left" value={left(state, s)} max={EACH} seat={s} hideLabel />
        ))}
      />
      <Grid
        columns={SIZE}
        look="framed"
        gap={4}
        maxCell={76}
        label="Sea"
        flip={table.bottom === 1}
        cell={cell}
        trail={trail}
        paths={last?.paths.filter((p) => p.length > 1)}
        onCell={press}
        onAim={setHover}
      />
      <Status className="w-hint" turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
