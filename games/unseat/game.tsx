import { type CSSProperties, type KeyboardEvent, useEffect, useRef } from 'react';
import {
  Board,
  Button,
  Card,
  cardName,
  defineGame,
  type PlayingCard,
  rankValue,
  Seats,
  Status,
  seatColor,
  useKeys,
  useLinger,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  beats,
  COLORS,
  LENGTHS,
  next,
  outcome,
  type Played,
  pileOf,
  playCard,
  type View as Seen,
  see,
  start,
  topOf,
  worth,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Unseat',
  description: 'Beat the top card to take the pile. A lower card makes the pile richer.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'two', label: 'Two hands' },
        { value: 'four', label: 'Four hands' },
      ],
      default: 'two',
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 2, random),
  turn: acting,
  moves: {
    play(s, card: PlayingCard, { seat }) {
      playCard(s, seat, card);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) =>
    v.over ? ['next'] : ['play', choose(v, seat, strength, random)],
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

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;

const SHAPES = [
  [
    'M12 21C5 15.5 2 12.3 2 8.3 2 5.3 4.3 3 7.2 3c2 0 3.8 1.1 4.8 2.8C13 4.1 14.8 3 16.8 3 19.7 3 22 5.3 22 8.3c0 4-3 7.2-10 12.7z',
    'M12 2l8 10-8 10-8-10z',
  ],
  [
    'M12 2c5 5 10 8 10 12.3 0 2.7-2 4.7-4.6 4.7-1.6 0-3-.7-4-1.9.2 2 .9 3.6 2.1 4.9h-7c1.2-1.3 1.9-2.9 2.1-4.9-1 1.2-2.4 1.9-4 1.9C4 19 2 17 2 14.3 2 10 7 7 12 2z',
    'M12 2a5 5 0 0 1 4.3 7.6A5 5 0 1 1 13.3 16c.2 2.6.9 4.5 2.2 6h-7c1.3-1.5 2-3.4 2.2-6A5 5 0 1 1 7.7 9.6 5 5 0 0 1 12 2z',
  ],
];

function Mark({ pile }: { pile: number }) {
  return (
    <span className="u-mark" data-red={pile === 0 || undefined} aria-hidden="true">
      {SHAPES[pile].map((d) => (
        <svg key={d} viewBox="0 0 24 24" aria-hidden="true">
          <path d={d} fill="currentColor" />
        </svg>
      ))}
    </span>
  );
}

/** Keeps keyboard players in place from turn to turn. */
function useKeepFocus(ready: string) {
  const keyed = useRef(false);
  const at = useRef(0);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      keyed.current = true;
      const list = [...document.querySelectorAll('.u-hand button')];
      const i = list.indexOf(e.target as Element);
      if (i >= 0) at.current = i;
    };
    const point = () => {
      keyed.current = false;
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', point, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', point, true);
    };
  }, []);
  useEffect(() => {
    if (!ready || !keyed.current) return;
    const now = document.activeElement;
    if (now && now !== document.body) return;
    const list = document.querySelectorAll<HTMLButtonElement>('.unseat button');
    list[Math.min(at.current, list.length - 1)]?.focus();
  }, [ready]);
}

function arrows(e: KeyboardEvent<HTMLElement>) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  const list = [...e.currentTarget.querySelectorAll('button')];
  const to = list[list.indexOf(e.target as HTMLButtonElement) + by];
  if (!to) return;
  e.preventDefault();
  to.focus();
}

function Pile({ pile, cards, last }: { pile: number; cards: PlayingCard[]; last?: Played }) {
  const table = useTable();
  const top = topOf(cards);
  const under = cards.slice(0, -1);
  const total = worth(cards);
  const hit = last && pileOf(last.card) === pile ? last : undefined;
  return (
    <section
      className="u-pile"
      aria-label={`${COLORS[pile]} pile: ${cardName(top)} on top, worth ${pts(total)}`}
      data-hit={hit ? true : undefined}
      style={hit ? tint(hit.seat) : undefined}
    >
      <h2>
        <Mark pile={pile} />
        {COLORS[pile]}
      </h2>
      <div className="u-stack" data-depth={Math.min(under.length, 2)} aria-hidden="true">
        <Card key={top} card={top} />
        <span className="u-worth" key={`w${total}${top}`}>
          <b>{total}</b>
          <small>points</small>
        </span>
      </div>
      <p className="u-under" aria-hidden="true">
        {under.length > 4
          ? `On top of ${under.length} cards`
          : under.length
            ? `On top of ${under.map(rankValue).join(' + ')}`
            : 'Only card'}
      </p>
      <p className="u-news" aria-hidden="true">
        {hit && (
          <span key={hit.card} data-took={hit.took > 0 || undefined}>
            {hit.took ? `${table.name(hit.seat)} +${hit.took}` : `${table.name(hit.seat)} covered`}
          </span>
        )}
      </p>
    </section>
  );
}

function Scores({ state }: { state: Seen }) {
  const table = useTable();
  return (
    <table className="u-scores" aria-label="Scores">
      <thead>
        <tr>
          <td>Hand</td>
          {[0, 1].map((s) => (
            <th key={s} scope="col" style={tint(s)}>
              <span>{table.name(s)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {state.history.map((h, i) => (
          <tr key={i}>
            <th scope="row">{i + 1}</th>
            {h.map((p, s) => (
              <td key={s} data-top={p > h[1 - s] || undefined}>
                {p}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {state.history.length > 1 && (
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {state.scores.map((p, s) => (
              <td key={s}>{p}</td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const { hand, cards, piles, played, over } = state;
  const table = useTable();
  const send = useSend();
  const lingering = useLinger(over ? hand : null, 1400);
  const canPlay = table.active && !over;
  useKeepFocus(table.active && !lingering ? `${hand}.${played.length}` : '');

  const play = (c: PlayingCard) => send(() => move('play', c));
  // Each hand holds one card of every rank, so number keys pick it.
  useKeys((k, e) => {
    if (!canPlay || e.repeat || !/^[2-9]$/.test(k)) return;
    const c = cards.find((x) => rankValue(x) === Number(k));
    if (!c) return;
    play(c);
    return true;
  });

  const last: Played | undefined = played[played.length - 1];
  const scores = [0, 1].map((s) => state.scores[s] + (over ? 0 : state.taken[s]));

  if ((result || over) && !lingering) {
    return (
      <Board className="unseat" width={500}>
        <Seats scores={scores} />
        <section className="u-done" aria-label="Scores so far">
          <h2>{result ? 'Final scores' : `Hand ${hand + 1} scored`}</h2>
          {state.history.length > 0 && <Scores state={state} />}
          {!result && table.active && (
            <Button primary onClick={() => send(() => move('next'))}>
              Deal hand {hand + 2}
            </Button>
          )}
        </section>
        <Status>
          {result
            ? result.forfeit !== undefined
              ? 'The match ended early.'
              : 'Highest total wins.'
            : table.active
              ? `${table.say((hand + 1) % 2, 'play', 'plays')} first next hand.`
              : `Waiting for ${table.name(state.ready[0] ? 1 : 0)}…`}
        </Status>
      </Board>
    );
  }

  const news = !last
    ? ''
    : last.took
      ? `${table.name(last.seat)} took ${pts(last.took)}.`
      : `${table.name(last.seat)} covered the ${COLORS[pileOf(last.card)].toLowerCase()} pile with ${rankValue(last.card)}.`;
  let hint: string;
  if (over) hint = `${news} That was the last card.`;
  else if (!canPlay) hint = last?.seat === me ? `${news} ${table.waiting}` : table.waiting;
  else if (!cards.some((c) => beats(c, piles[pileOf(c)])))
    hint = `${news} Nothing beats a top card, so cover one.`.trim();
  else if (!last) hint = `${table.turnOf(me!)} Beat a top card to take its pile.`;
  else hint = `${news} ${cards.length === 1 ? 'Your last card.' : table.turnOf(me!)}`;

  const left = Math.max(...state.left);
  return (
    <Board className="unseat" width={500}>
      <Seats scores={scores} />
      <div className="u-meta">
        <span>
          Hand {hand + 1} of {state.length}
        </span>
        <span>{left === 1 ? '1 card left' : `${left} cards left`}</span>
      </div>
      <div className="u-table">
        {piles.map((p, i) => (
          <Pile key={i} pile={i} cards={p} last={last} />
        ))}
      </div>
      <Status className="u-hint">{hint}</Status>
      {me !== null && (
        <fieldset className="u-hand" aria-label="Your hand" onKeyDown={arrows}>
          {piles.map((p, i) => {
            const mine = cards.filter((c) => pileOf(c) === i);
            return (
              <div key={i} className="u-side">
                {mine.map((c) => {
                  const take = beats(c, p) ? worth(p) : 0;
                  const does = take
                    ? `takes ${pts(take)}`
                    : `raises the pile to ${pts(worth(p) + rankValue(c))}`;
                  return (
                    <span key={c} className="u-card" data-take={(canPlay && take > 0) || undefined}>
                      <Card
                        card={c}
                        label={canPlay ? `${cardName(c)}, ${does}` : cardName(c)}
                        onClick={canPlay ? () => play(c) : undefined}
                      />
                      <b aria-hidden="true">{canPlay ? (take ? `+${take}` : 'cover') : ''}</b>
                    </span>
                  );
                })}
                {!mine.length && !over && (
                  <span className="u-none">No {COLORS[i].toLowerCase()} left</span>
                )}
              </div>
            );
          })}
        </fieldset>
      )}
    </Board>
  );
}
