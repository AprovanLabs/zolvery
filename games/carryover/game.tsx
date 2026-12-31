import { type CSSProperties, useState } from 'react';
import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  type PlayingCard,
  rankValue,
  Seats,
  SeatTag,
  Status,
  seatColor,
  suitName,
  suitOf,
  TableBar,
  Text,
  Trick,
  trickWinner,
  useDraft,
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
  HAND,
  LENGTHS,
  legal,
  next,
  outcome,
  playCard,
  type View as Seen,
  see,
  start,
  type Taken,
  toPlay,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Carryover',
  description: 'Each trick is worth the card that won the one before.',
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

/** One slot per trick of the hand, filled with what its winner took. */
function Track({ done, now, bottom }: { done: Taken[]; now: number; bottom: number }) {
  const table = useTable();
  return (
    <ol className="c-track" aria-label="Tricks this hand">
      {Array.from({ length: HAND }, (_, i) => {
        const t = done[i];
        return (
          <li
            key={i}
            data-now={i === now || undefined}
            data-side={t ? (t.winner === bottom ? 'low' : 'high') : undefined}
            style={t ? tint(t.winner) : undefined}
            aria-label={
              t ? `Trick ${i + 1}: ${table.name(t.winner)} took ${t.points}` : `Trick ${i + 1}`
            }
          >
            {t && <b>{t.points}</b>}
          </li>
        );
      })}
    </ol>
  );
}

function Scores({ state, title }: { state: Seen; title: string }) {
  return (
    <table className="c-scores" aria-label={title}>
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
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          {state.scores.map((p, s) => (
            <td key={s}>{p}</td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const { hand, cards, trick, done, prize, over } = state;
  const table = useTable();
  const send = useSend();
  const last: Taken | undefined = done[done.length - 1];
  const shown = useTrick(trick, last, last ? `${hand}:${done.length}` : null);
  const [aim, setAim] = useState<PlayingCard | null>(null);
  const [refused, setRefused] = useDraft('');

  const lingering = shown.busy;
  const won = lingering ? shown.taken : null;
  const stake = shown.held?.points ?? prize;
  const canPlay = table.active && !over && !lingering;
  const options = canPlay ? legal(cards, trick) : [];
  useKeepFocus(table.active && !lingering && `${hand}.${done.length}.${over}`);

  const play = (c: PlayingCard) => {
    setAim(null);
    send(() => move('play', c));
  };
  // Number keys play the card of that rank, since each hand holds one of each.
  useKeys((k, e) => {
    if (e.repeat || !/^[0-9]$/.test(k)) return;
    const c = options.find((x) => rankValue(x) % 10 === Number(k));
    if (!c) return;
    play(c);
    return true;
  });

  const news = last ? `${table.name(last.winner)} took ${pts(last.points)}.` : '';
  const final = done.length === HAND - 1;
  const bottom = me ?? 0;

  if (result && !lingering) {
    return (
      <Board fill className="carryover" width={480}>
        <Seats scores={state.scores} />
        {result.forfeit === undefined && <Track done={done} now={-1} bottom={bottom} />}
        {state.history.length > 0 && <Scores state={state} title="Final scores" />}
        <Status>
          {result.forfeit !== undefined ? 'The match ended early.' : 'Highest total wins.'}
        </Status>
      </Board>
    );
  }

  const aimed = aim && options.includes(aim) ? aim : null;
  let hint: string;
  if (lingering) hint = won ? news : shown.waiting;
  else if (refused) hint = refused;
  else if (over) {
    hint = table.active
      ? `${table.say((hand + 1) % 2, 'lead', 'leads')} first next hand.`
      : `Waiting for ${table.name(state.ready[0] ? 1 : 0)}…`;
  } else if (!table.active) {
    const s = toPlay(state);
    hint = trick.length ? table.waiting : `${table.name(s)} leads…`;
  } else if (aimed && trick.length) {
    const won = trickWinner([...trick, { seat: me!, card: aimed }])!;
    const what = won.seat === me ? `Takes ${prize}` : `Gives up ${prize}`;
    hint = final
      ? `${what} on the last trick.`
      : `${what}. Next trick is worth ${rankValue(won.card)}.`;
  } else if (aimed) {
    hint = final ? 'Last trick.' : `If this wins, the next trick is worth ${rankValue(aimed)}.`;
  } else if (!trick.length) {
    hint = done.length
      ? `${news} ${final ? 'Last trick.' : 'Your lead.'}`
      : 'Your lead. Pick a card.';
  } else {
    const led = suitOf(trick[0].card);
    hint =
      suitOf(options[0]) === led
        ? `Your turn. Follow ${suitName(led)}.`
        : `No ${suitName(led)}, so play any card.`;
  }

  const scores = [0, 1].map((s) => state.scores[s] + (over ? 0 : state.taken[s]));
  const scored = over && !lingering;

  return (
    <Board fill className="carryover" width={480}>
      <Seats scores={scores} turn={shown.lit} />
      <TableBar>
        <span>
          Hand {hand + 1} of {state.length}
        </span>
        {!scored && (
          <span>
            Trick {Math.min(HAND, done.length + (lingering ? 0 : 1))} of {HAND}
          </span>
        )}
      </TableBar>
      <Track done={done} now={lingering || over ? -1 : done.length} bottom={bottom} />

      <CardTable className="c-table">
        {scored ? (
          <>
            <h2>Hand {hand + 1} scored</h2>
            <Scores state={state} title={`Hand ${hand + 1} scores`} />
            {table.active && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {hand + 2}
              </Button>
            )}
          </>
        ) : (
          <>
            <Trick {...shown.trick}>
              <div
                className="c-prize"
                role="img"
                aria-label={
                  won ? `${table.name(won.winner)} took ${pts(won.points)}` : `Prize ${pts(stake)}`
                }
                data-won={won ? true : undefined}
                style={won ? tint(won.winner) : undefined}
              >
                <span>{won ? `${table.name(won.winner)} took` : 'Prize'}</span>
                <b key={`${done.length}${!!won}`}>{won ? `+${won.points}` : stake}</b>
              </div>
            </Trick>
            <Text look="quiet">
              {won
                ? over
                  ? 'That was the last trick.'
                  : `Next trick is worth ${prize}.`
                : final
                  ? 'Last trick of the hand.'
                  : 'The winning card sets the next prize.'}
            </Text>
          </>
        )}
      </CardTable>

      <Status
        className="c-hint"
        error={!!refused && !lingering}
        turn={table.active && !lingering && me}
      >
        {hint}
      </Status>

      {me !== null && !scored && (
        <Hand
          cards={cards}
          deal={hand}
          group={suitOf}
          onAim={setAim}
          onRefuse={() => setRefused(`Follow suit with ${suitName(suitOf(trick[0].card))}.`)}
          onPlay={canPlay ? play : undefined}
          playable={canPlay ? (c) => options.includes(c) : undefined}
        />
      )}
    </Board>
  );
}
