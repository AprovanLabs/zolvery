import type { ReactNode } from 'react';
import {
  aceLow,
  Board,
  Button,
  CardChip,
  CardTable,
  cardName,
  defineGame,
  Hand,
  Heading,
  Pile,
  Piles,
  type PlayingCard,
  Row,
  Seats,
  SeatTag,
  Spread,
  Status,
  type Suit,
  SuitMark,
  sortHand,
  suitName,
  suitOf,
  TableBar,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  canDraw,
  drawCards,
  isEight,
  next,
  outcome,
  type PlayArgs,
  playable,
  playCard,
  type Scored,
  see,
  start,
  TARGETS,
  type Turn,
  total,
} from './table';
import './style.css';

export const game = defineGame({
  name: 'Crazy Eights',
  description: 'Match the suit or rank, use eights as wild cards, and empty your hand first.',
  seats: [2, 4],
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'one', label: 'One hand' },
        { value: 'hundred', label: 'To 100 points' },
      ],
      default: 'one',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, TARGETS[String(settings.length)] ?? 0, random),
  turn: acting,
  moves: {
    play(s, args: PlayArgs, { seat }) {
      playCard(s, seat, args);
    },
    draw(s, _, { seat, random }) {
      drawCards(s, seat, random);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.scored) return ['next'];
    const m = choose(v, seat, strength, random);
    return m ? ['play', m] : ['draw'];
  },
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

const ORDER: Suit[] = ['S', 'H', 'C', 'D'];
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);
const cardsText = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
const sorted = (cards: readonly PlayingCard[]) => sortHand(cards, { low: true, power: aceLow });
const rankText = (c: PlayingCard) => cardName(c).split(' ')[0].toLowerCase();

function Recap({ scored }: { scored: Scored }) {
  const table = useTable();
  return (
    <div className="ce-recap">
      <Heading kicker={scored.stuck ? 'Play is stuck, so the lightest hand wins' : undefined}>
        {table.say(scored.winner, 'score', 'scores')} {scored.points}
      </Heading>
      <ul aria-label="Cards held at the end">
        {scored.hands.map((h, i) =>
          h.length ? (
            <li key={i}>
              <div>
                <SeatTag seat={i} />
                <b>{total(h)}</b>
              </div>
              <Spread cards={sorted(h)} size={36} label={`${table.whose(i)} cards`} />
            </li>
          ) : null,
        )}
      </ul>
    </div>
  );
}

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const { hand, turns, target, scores } = state;
  const table = useTable();
  const [error, setError] = useDraft('');
  const [eight, setEight] = useDraft<PlayingCard | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pace = usePace(turns, hand, 520);
  const busy = pace.busy;

  // The table as far as it has been shown.
  const seen = turns.slice(0, pace.shown);
  const pile = [state.starter, ...seen.flatMap((t) => (t.card ? [t.card] : []))];
  const top = pile[pile.length - 1];
  const last: Turn | undefined = seen[seen.length - 1];
  const suit = last ? last.suit : suitOf(state.starter);
  const left = state.left.slice();
  let stock = state.stock;
  for (const t of turns.slice(pace.shown)) {
    left[t.seat] += t.card ? 1 : -t.drew;
    stock += t.drew;
  }
  stock = Math.min(stock, 52);

  const scored = busy ? null : state.scored;
  const active = table.active && !busy;
  const playing = active && !scored;
  const cards = sorted(state.cards);
  const options = playing ? playable(cards, top, suit) : [];
  const stuck = playing && !options.length;
  const drawable = canDraw(state, state.stock);
  useKeepFocus(active && `${hand}.${turns.length}.${!!eight}`);

  const draw = () => send(() => move('draw'));
  const play = (card: PlayingCard) => {
    if (isEight(card) && cards.length > 1) setEight(eight === card ? null : card);
    else send(() => move('play', { card }));
  };
  const name = (s: Suit) => {
    if (eight) send(() => move('play', { card: eight, suit: s }));
  };
  useKeys((k, e) => {
    if (e.repeat || !playing) return;
    const key = k.toUpperCase();
    if (eight && ORDER.includes(key as Suit)) name(key as Suit);
    else if (eight && k === 'Escape') setEight(null);
    else if (stuck && key === 'D') draw();
    else return;
    return true;
  });

  const told = (t: Turn): ReactNode => {
    const who = table.name(t.seat);
    if (!t.card) return t.drew ? `${who} drew ${cardsText(t.drew)}.` : `${who} passed.`;
    const before = seen[seen.length - 2];
    const drew = before && !before.card && before.seat === t.seat ? `drew and ` : '';
    return (
      <>
        {who} {drew}played <CardChip card={t.card} />
        {isEight(t.card) ? ` and named ${suitName(t.suit)}.` : '.'}
      </>
    );
  };
  const match = `Match ${suitName(suit)} or ${/^(eight|ace)$/.test(rankText(top)) ? 'an' : 'a'} ${rankText(top)}`;

  let hint: ReactNode;
  if (error) hint = error;
  else if (busy)
    hint =
      pace.next !== null || !last
        ? `${table.name(pace.next ?? last!.seat)} is playing…`
        : told(last);
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (scored) {
    if (result)
      hint = target
        ? `Final scores after ${hand + 1} hand${hand ? 's' : ''}.`
        : scored.stuck
          ? 'The hand is over.'
          : `${table.say(scored.winner, 'went', 'went')} out first.`;
    else if (active)
      hint = `${table.say((hand + 1) % scores.length, 'go', 'goes')} first next hand.`;
    else hint = 'Waiting for the others…';
  } else if (!active) hint = table.waiting;
  else if (eight) hint = 'Tap the eight again to keep it.';
  else if (stuck)
    hint = drawable
      ? 'Nothing matches. Draw from the pile.'
      : 'Nothing matches and the pile is empty.';
  else if (state.found) hint = 'You drew a card that fits. Play it.';
  else if (last && last.seat !== me)
    hint = (
      <>
        {told(last)} {isEight(top) ? `Play ${suitName(suit)}.` : `${match}.`}
      </>
    );
  else hint = `Your turn. ${match}.`;

  const shownScores = scores.map((p, i) =>
    busy && state.scored?.winner === i ? p - state.scored.points : p,
  );

  return (
    <Board accent="leaf" className="eights">
      <Seats
        compact
        scores={target ? shownScores : left}
        notes={left.map((n) => (target ? cardsText(n) : n === 1 ? 'card' : 'cards'))}
        turn={busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label={target ? 'Scores' : 'Cards left'}
      />
      {target > 0 && (
        <TableBar>
          <span>Hand {hand + 1}</span>
          <span>First to {target}</span>
        </TableBar>
      )}

      <CardTable className="ce-table">
        {scored ? (
          <Recap scored={scored} />
        ) : eight ? (
          <>
            <Heading kicker={<CardChip card={eight} />}>Name a suit</Heading>
            <Row columns={4} className="ce-suits">
              {ORDER.map((s) => {
                const n = cards.filter((c) => c[1] === s && !isEight(c)).length;
                return (
                  <Tile
                    key={s}
                    label={`${title(s)}, ${cardsText(n)} in hand`}
                    caption={cardsText(n)}
                    onClick={() => name(s)}
                  >
                    <SuitMark suit={s} />
                  </Tile>
                );
              })}
            </Row>
          </>
        ) : (
          <Piles label="Piles">
            <Pile
              count={stock}
              label="Draw pile"
              note={
                stuck && drawable ? (
                  <span className="ce-named ce-draw">{stock ? 'Draw' : 'Reshuffle'}</span>
                ) : stock ? (
                  `${stock} left`
                ) : drawable ? (
                  'Reshuffle'
                ) : (
                  'Empty'
                )
              }
              onPick={draw}
              disabled={!stuck || !drawable}
              movable={false}
              selected={stuck && drawable ? true : undefined}
            />
            <Pile
              cards={pile}
              label="Played cards"
              note={
                isEight(top) ? (
                  <span className="ce-named">
                    <SuitMark suit={suit} /> {title(suit)}
                  </span>
                ) : (
                  title(suit)
                )
              }
            />
          </Piles>
        )}
      </CardTable>

      <Status error={!!error} turn={active && me} done={!!result && !busy}>
        {hint}
      </Status>

      {scored && !result && active && (
        <Button primary onClick={() => send(() => move('next'))}>
          Deal hand {hand + 2}
        </Button>
      )}
      {stuck && !drawable && (
        <Button primary onClick={draw}>
          Pass
        </Button>
      )}

      {me !== null && !scored && (
        <Hand
          cards={cards}
          deal={hand}
          group={suitOf}
          onPlay={playing ? play : undefined}
          playable={playing ? (c) => options.includes(c) : undefined}
          selected={eight ? (c) => c === eight : undefined}
          mark={(c) => (playing && c === state.found ? 'just drawn' : undefined)}
          onRefuse={() => setError(`${match}, or play an eight.`)}
          empty="No cards left"
        />
      )}
    </Board>
  );
}
