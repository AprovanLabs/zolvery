import { useState } from 'react';
import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  Pile,
  type PlayingCard,
  rankValue,
  Seats,
  SeatTag,
  Status,
  SuitMark,
  TableBar,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  COLORS,
  LENGTHS,
  next,
  outcome,
  type Played,
  pileOf,
  playCard,
  replay,
  type View as Seen,
  see,
  start,
  takes,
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
const NONE: Played[] = [];

function Side({
  side,
  cards,
  last,
  aim,
}: {
  side: number;
  cards: PlayingCard[];
  last?: Played;
  aim: PlayingCard | null;
}) {
  const table = useTable();
  const top = topOf(cards);
  const high = rankValue(top);
  const under = cards.slice(0, -1);
  const total = worth(cards);
  const hit = last && pileOf(last.card) === side ? last : undefined;
  const aimed = aim && pileOf(aim) === side ? aim : null;
  const gain = aimed ? takes(aimed, cards) : 0;
  return (
    <div className="u-side">
      <h3>
        <SuitMark suit={side ? 'S' : 'H'} />
        <SuitMark suit={side ? 'C' : 'D'} />
        <span>{COLORS[side]}</span>
      </h3>
      <div className="u-stack">
        <Pile cards={cards} label={`${COLORS[side]} pile`} target={!!aimed} />
        <div
          className="u-worth"
          role="img"
          aria-label={`${COLORS[side]} pile worth ${pts(total)}`}
          data-gain={gain > 0 || undefined}
        >
          <b key={`${total}${top}`}>{gain ? `+${gain}` : total}</b>
          <small>{gain ? 'to take' : 'points'}</small>
        </div>
      </div>
      <p className="u-under">
        {under.length > 4
          ? `On top of ${under.length} cards`
          : under.length
            ? `On top of ${under.map(rankValue).join(' + ')}`
            : 'Only card'}
      </p>
      <p className="u-news">
        {hit ? (
          <SeatTag seat={hit.seat}>
            {hit.took ? `${table.name(hit.seat)} +${hit.took}` : `${table.name(hit.seat)} covered`}
          </SeatTag>
        ) : (
          <span>{high === 9 ? 'Nothing beats a 9' : `Beat ${high} to take it`}</span>
        )}
      </p>
    </div>
  );
}

function Scores({ state }: { state: Seen }) {
  return (
    <table className="u-scores" aria-label="Scores">
      <thead>
        <tr>
          <td>Hand</td>
          {[0, 1].map((s) => (
            <th key={s} scope="col">
              <SeatTag seat={s} />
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
  const { hand, cards, played, over } = state;
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useState<PlayingCard | null>(null);
  // The whole hand is paced as one run of plays, so cards that arrive
  // together land one by one and the last card stays a moment.
  const end = over ? { plays: played, winner: played[played.length - 1].seat } : null;
  const pace = useTrick(over ? NONE : played, end, over ? hand : null, { hold: 1300, step: 600 });
  const busy = pace.busy;
  const seen = busy ? played.slice(0, pace.trick.plays.length) : played;
  const piles = busy ? replay(state.opening, seen) : state.piles;
  const last: Played | undefined = seen[seen.length - 1];

  const canPlay = table.active && !over && !busy;
  useKeepFocus(table.active && !busy && `${hand}.${played.length}`);

  const play = (c: PlayingCard) => {
    setAim(null);
    send(() => move('play', c));
  };
  // Each hand holds one card of every rank, so number keys pick it.
  useKeys((k, e) => {
    if (!canPlay || e.repeat || !/^[2-9]$/.test(k)) return;
    const c = cards.find((x) => rankValue(x) === Number(k));
    if (!c) return;
    play(c);
    return true;
  });

  const gainOf = (c: PlayingCard) => takes(c, piles[pileOf(c)]);
  const scores = [0, 1].map((s) => {
    const late = played.slice(seen.length).reduce((n, p) => n + (p.seat === s ? p.took : 0), 0);
    return state.scores[s] + (over ? 0 : state.taken[s]) - late;
  });

  if ((result || over) && !busy) {
    return (
      <Board fill className="unseat" width={480}>
        <Seats scores={scores} />
        <CardTable label="Scores so far">
          <h2>{result ? 'Final scores' : `Hand ${hand + 1} scored`}</h2>
          {state.history.length > 0 && <Scores state={state} />}
          {!result && table.active && (
            <Button primary onClick={() => send(() => move('next'))}>
              Deal hand {hand + 2}
            </Button>
          )}
        </CardTable>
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
  const aimed = canPlay && aim && cards.includes(aim) ? aim : null;
  let hint: string;
  if (busy) hint = pace.waiting || (over ? `${news} That was the last card.` : news);
  else if (!canPlay) hint = last?.seat === me ? `${news} ${table.waiting}` : table.waiting;
  else if (aimed) {
    const gain = gainOf(aimed);
    const v = rankValue(aimed);
    hint = gain
      ? `Takes ${pts(gain)} and leaves the ${v} on top.`
      : `Covers. The pile grows to ${worth(piles[pileOf(aimed)]) + v} with ${v} on top.`;
  } else if (!cards.some((c) => gainOf(c) > 0))
    hint = `${news} Nothing beats a top card, so cover one.`.trim();
  else if (!last) hint = `${table.turnOf(me!)} Marked cards take a pile.`;
  else hint = `${news} ${cards.length === 1 ? 'Your last card.' : table.turnOf(me!)}`;

  const left = Math.max(...state.left);
  return (
    <Board fill className="unseat" width={480}>
      <Seats scores={scores} turn={pace.lit} />
      <TableBar>
        <span>
          Hand {hand + 1} of {state.length}
        </span>
        <span>{left === 1 ? '1 card left' : `${left} cards left`}</span>
      </TableBar>
      <CardTable className="u-table">
        {piles.map((p, i) => (
          <Side key={i} side={i} cards={p} last={last} aim={aimed} />
        ))}
      </CardTable>
      <Status className="u-hint" turn={canPlay && me}>
        {hint}
      </Status>
      {me !== null && (
        <Hand
          cards={cards}
          deal={hand}
          group={pileOf}
          onAim={setAim}
          onPlay={canPlay ? play : undefined}
          mark={canPlay ? (c) => (gainOf(c) ? `takes ${pts(gainOf(c))}` : undefined) : undefined}
        />
      )}
    </Board>
  );
}
