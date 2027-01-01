import { type CSSProperties, type KeyboardEvent, useState } from 'react';
import {
  Board,
  defineGame,
  Seats,
  SeatTag,
  Status,
  seatColor,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { gain, left, STACKS, type State, start, step, TILES, take, top } from './rules';
import './style.css';

export const game = defineGame({
  name: 'Upslope',
  description: 'Take tiles from shared stacks. Only a step uphill scores.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    take(s, at: number, { seat }) {
      take(s, seat, at);
    },
  },
  end: (s) => {
    if (left(s)) return null;
    const [a, b] = s.scores;
    return { winners: a === b ? [] : [a > b ? 0 : 1] };
  },
  bot: (s, { seat, strength, random }) => ['take', choose(s, seat, strength, random)],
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

function Climb({ state, seat, live }: { state: State; seat: number; live: boolean }) {
  const table = useTable();
  const tiles = state.taken[seat];
  const from = step(state, seat);
  const need =
    from === 0 ? 'Any tile scores' : from === 10 ? 'Step down next' : `Scores above ${from}`;
  return (
    <section
      className="u-climb"
      style={tint(seat)}
      aria-label={`${table.whose(seat)} climb`}
      data-now={(live && state.turn === seat) || undefined}
    >
      <header>
        <SeatTag seat={seat} />
        {live && tiles.length < TILES / 2 && <span>{need}</span>}
      </header>
      <ol>
        {Array.from({ length: TILES / 2 }, (_, i) => {
          const t = tiles[i];
          if (t === undefined) return <li key={i} aria-hidden="true" />;
          const g = gain(t, tiles[i - 1] ?? 0);
          return (
            <li
              key={i}
              data-up={g > 0 || undefined}
              data-now={i === tiles.length - 1 || undefined}
              style={{ '--h': t } as CSSProperties}
              aria-label={g ? `${t}, scored ${g}` : `${t}, no points`}
            >
              <span>{t}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useState<number | null>(null);
  const { stacks, turn, taken } = state;
  const from = step(state, turn);
  const can = (i: number) => table.active && stacks[i].length > 0;
  const play = (i: number) => {
    if (!can(i)) return;
    setAim(null);
    send(() => move('take', i));
  };

  useKeys((k, e) => {
    const i = Number(k) - 1;
    if (!e.repeat && /^[1-9]$/.test(k) && i < STACKS && table.active) {
      play(i);
      return true;
    }
  });

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const list = [...e.currentTarget.querySelectorAll('button')];
    list[list.indexOf(e.target as HTMLButtonElement) + by]?.focus();
  };

  const prev = 1 - turn;
  const prevTiles = taken[prev];
  const prevTile = top(prevTiles);
  const news = prevTile
    ? gain(prevTile, prevTiles[prevTiles.length - 2] ?? 0)
      ? `${table.name(prev)} scored ${prevTile}.`
      : `${table.name(prev)} took ${prevTile} for nothing.`
    : '';

  let hint = '';
  if (result) hint = result.forfeit !== undefined ? 'The match ended early.' : '';
  else if (!table.active) hint = table.waiting;
  else if (aim !== null && can(aim)) {
    const t = top(stacks[aim]);
    hint = `${gain(t, from) ? `Scores ${t}` : 'Scores nothing'}. Next tile must beat ${t}.`;
    if (left(state) <= 2)
      hint = gain(t, from) ? `Scores ${t} on the last tile.` : 'Scores nothing.';
    else if (t === 10) hint = 'Scores 10. Nothing is higher.';
  } else if (!prevTile) hint = `${table.turnOf(turn)} Take any top tile.`;
  else if (from === 10) hint = `${news} Take a lower tile to start over.`;
  else hint = `${news} ${table.turnOf(turn)}`;

  return (
    <Board fill className="upslope" width={480}>
      <Seats scores={state.scores} />
      <Climb state={state} seat={1 - table.bottom} live={!result} />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
      <div
        className="u-stacks"
        role="group"
        aria-label="Stacks"
        onKeyDown={onKey}
        style={tint(prev)}
      >
        {stacks.map((st, i) => {
          const live = can(i);
          const t = top(st);
          const g = gain(t, from);
          const below = st.slice(0, -1).reverse();
          const label = !st.length
            ? `Stack ${i + 1}, empty`
            : `Stack ${i + 1}, take ${t}${live ? (g ? `, scores ${g}` : ', scores nothing') : ''}${
                below.length ? `. Below: ${below.join(', ')}` : ''
              }`;
          return (
            <button
              key={i}
              type="button"
              className="u-stack"
              data-at={i}
              data-live={live || undefined}
              data-last={(state.last === i && !result) || undefined}
              aria-disabled={!live}
              aria-label={label}
              onClick={() => play(i)}
              onPointerMove={(e) => e.pointerType === 'mouse' && setAim(i)}
              onPointerLeave={() => setAim(null)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAim(i)}
              onBlur={() => setAim(null)}
            >
              {st.length ? (
                <>
                  <b data-up={(live && g > 0) || undefined}>
                    {t}
                    {live && <small>{g ? `▲ +${g}` : '▼ 0'}</small>}
                  </b>
                  {below.map((x, j) => (
                    <span key={below.length - j}>{x}</span>
                  ))}
                </>
              ) : (
                <i />
              )}
            </button>
          );
        })}
      </div>
      <Climb state={state} seat={table.bottom} live={!result} />
      {hint && <Status className="u-hint">{hint}</Status>}
    </Board>
  );
}
