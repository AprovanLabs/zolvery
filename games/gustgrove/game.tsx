import type { CSSProperties } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Figure,
  type FigureLayers,
  Grid,
  Meter,
  Seats,
  Status,
  seatColor,
  Text,
  Tile,
  type Trail,
  useConfirm,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  blow,
  COLS,
  choices,
  dirOf,
  EACH,
  FORECAST,
  flights,
  g,
  left,
  OPEN,
  outcome,
  over,
  ROCK,
  ROWS,
  reachOf,
  start,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Gustgrove',
  description: 'Pick gusts of wind to spread your grove across the meadow.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    blow(s, slot: number, { seat, random }) {
      blow(s, seat, slot, random);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['blow', choose(s, strength, random)],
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

const WAYS = ['up', 'right', 'down', 'left'];
/** Each grove grows its own kind of tree. */
const PINE: FigureLayers = ['wM21 34h6v10h-6z', 'bM24 4l11 15h-5l10 16H8l10-16h-5z'];
const head = (x: number) => `bM${x} 9h10l14 15-14 15H${x}l14-15z`;
/** Pointing right, with one arrowhead for each square the gust carries. */
const ARROWS: FigureLayers[] = [[head(12)], [head(3), head(21)]];
const GAP = 3;
/** Height taken by everything around the meadow's squares, stacked and side by side. */
const AROUND = 310;
const AROUND_WIDE = 90;
const SIDE = 340;

/** The place of the gust button an event came from. */
const slotAt = (target: EventTarget) => {
  const button = (target as Element).closest('button');
  return button?.parentElement ? [...button.parentElement.children].indexOf(button) : null;
};

const trees = (n: number) => `${n} ${n === 1 ? 'tree' : 'trees'}`;

function Tree({ seat }: { seat: number }) {
  return seat === 0 ? <Figure name="tree" seat={0} /> : <Figure layers={PINE} seat={1} />;
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const room = useRoom();
  const [hover, setHover] = useDraft<number | null>(null);
  const { board, offer, forecast, scores, turn, made, last } = state;
  const flip = table.bottom === 1;
  const done = over(state);
  const live = table.active && !done;
  const open = live ? choices(board, turn, offer) : [];
  const flown = offer.map((w) => flights(board, turn, w));
  const stuck = live && flown.every((f) => !f.length);

  const play = (k: number) => {
    if (open.includes(k)) send(() => move('blow', k));
  };
  const { held, press } = useConfirm<number>(play);
  useKeepFocus(live && made + 1);
  useKeys((key) => {
    const k = Number(key) - 1;
    if (!open.includes(k)) return;
    play(k);
    return true;
  });
  useSound(made, (was, now) =>
    now > was && last ? { sound: reachOf(last.gust) > 1 ? 'whoosh' : 'swish', force: 0.5 } : null,
  );

  const pick = held ?? hover;
  const aimed = pick !== null && open.includes(pick) ? pick : null;
  const ahead = aimed === null ? null : flown[aimed];
  const coming = new Set(ahead?.map(([, to]) => to));
  const fresh = new Set(last?.flights.map(([, to]) => to));

  const way = (w: number) => (dirOf(w) + (flip ? 2 : 0)) % 4;
  const called = (w: number) => {
    const n = reachOf(w);
    return `${WAYS[way(w)]} ${n} ${n === 1 ? 'square' : 'squares'}`;
  };
  const arrow = (w: number, size?: number, color = 'var(--z-ink)') => (
    <Figure layers={ARROWS[reachOf(w) - 1]} turn={(way(w) - 1) * 90} size={size} color={color} />
  );

  const shown = ahead ?? last?.flights ?? [];
  const trail: Trail[] = shown.map((cells) => ({
    cells,
    color: ahead ? seatColor(turn) : 'color-mix(in srgb, var(--z-ink) 35%, transparent)',
    width: ahead ? 0.16 : 0.1,
  }));
  const winner = done && result?.winners.length === 1 ? result.winners[0] : -1;

  const cell = (i: number): Cell => {
    const v = board[i];
    const where = g.name(i);
    if (v === ROCK)
      return {
        label: `${where}, rock`,
        content: <Figure name="rock" />,
        piece: false,
        className: 'gg-rock',
      };
    if (v === OPEN) {
      if (!coming.has(i)) return { label: `${where}, open` };
      return {
        label: `${where}, a tree would grow here`,
        content: <Figure name="sprout" seat={turn} />,
        piece: false,
        seat: turn,
        className: 'gg-coming',
      };
    }
    const seat = v - 1;
    const isNew = fresh.has(i);
    return {
      label: `${where}, ${table.whose(seat)} ${isNew ? 'new tree' : 'tree'}`,
      content: <Tree seat={seat} />,
      seat,
      last: isNew && !ahead,
      won: seat === winner,
      className: isNew && !ahead ? 'gg-new' : undefined,
    };
  };

  const news = last
    ? last.flights.length
      ? `${table.say(last.seat, 'grew', 'grew')} ${trees(last.flights.length)}.`
      : `${table.say(last.seat, 'grew', 'grew')} nothing.`
    : '';
  let hint: string;
  if (done) hint = 'Every gust has blown.';
  else if (result) hint = 'The match ended early.';
  else if (!live) hint = news ? `${news} ${table.waiting}` : table.waiting;
  else if (ahead) {
    const what = ahead.length ? `Grows ${trees(ahead.length)}.` : 'Grows nothing.';
    hint = held !== null ? `${what} Tap again to blow.` : what;
  } else if (stuck) hint = 'No gust grows a tree. Pick one to discard.';
  else if (!last) hint = `${table.turnOf(turn)} Pick a gust to spread your grove.`;
  else if (left(state, turn) === 1) hint = `${news} ${table.whose(turn)} last gust.`;
  else hint = `${news} ${table.turnOf(turn)}`;

  // On a wide screen the scores and gusts stand beside the meadow.
  const wide = !room.portrait;
  const size = Math.max(
    30,
    Math.min(wide ? 84 : 64, Math.floor((room.height - (wide ? AROUND_WIDE : AROUND)) / ROWS)),
  );
  const across = COLS * size + (COLS - 1) * GAP + 26;

  return (
    <Board
      accent="stone"
      width={wide ? across + SIDE + 64 : Math.max(across + 24, 420)}
      fill={false}
      className={wide ? 'gustgrove gg-wide' : 'gustgrove'}
      style={{ '--gg-across': `${across}px`, '--gg-side': `${SIDE}px` } as CSSProperties}
    >
      <Seats
        scores={scores}
        notes={[0, 1].map((s) => (
          <Meter key={s} label="Gusts left" value={left(state, s)} max={EACH} seat={s} hideLabel />
        ))}
      />
      <Grid
        rows={ROWS}
        columns={COLS}
        look="framed"
        gap={GAP}
        maxCell={size}
        className="gg-meadow"
        label="Meadow"
        flip={flip}
        cell={cell}
        trail={trail}
        paths={last?.flights}
      />
      <Status className="gg-hint" turn={live && turn} done={!!result}>
        {hint}
      </Status>
      <div className="gg-wind" data-over={result ? true : undefined}>
        <fieldset
          className="gg-offer"
          aria-label="Gusts"
          data-made={made}
          onPointerMove={(e) => {
            const k = slotAt(e.target);
            if (e.pointerType === 'mouse' && k !== hover) setHover(k);
          }}
          onPointerLeave={() => setHover(null)}
          onFocus={(e) => e.target.matches(':focus-visible') && setHover(slotAt(e.target))}
          onBlur={() => setHover(null)}
        >
          {offer.map((w, k) => {
            const can = open.includes(k);
            const n = flown[k].length;
            const name = `Gust ${called(w)}`;
            return (
              <Tile
                key={k}
                label={
                  can
                    ? `${name}, grows ${n ? trees(n) : 'nothing'}`
                    : live
                      ? `${name}, grows nothing`
                      : name
                }
                disabled={!can}
                selected={held === k}
                seat={aimed === k ? turn : undefined}
                onClick={() => (stuck ? play(k) : press(k))}
              >
                <span className="gg-face">
                  {arrow(w)}
                  <span className="gg-gain">+{n}</span>
                </span>
              </Tile>
            );
          })}
        </fieldset>
        <div className="gg-next" data-empty={!forecast.length || undefined}>
          <Text look="label">Next</Text>
          <ol aria-label="Coming gusts">
            {Array.from({ length: FORECAST }, (_, k) => {
              const w = forecast[k];
              return (
                <li
                  key={made + k}
                  aria-label={w === undefined ? undefined : `Gust ${called(w)}`}
                  aria-hidden={w === undefined || undefined}
                  data-none={w === undefined || undefined}
                >
                  {w !== undefined && arrow(w, wide ? 32 : 22, 'var(--z-muted)')}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </Board>
  );
}
