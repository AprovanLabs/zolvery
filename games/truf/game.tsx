import {
  type BidChoice,
  BidPicker,
  Board,
  Card,
  CardChip,
  CardTable,
  defineGame,
  Hand,
  HandRecap,
  Heading,
  type PlayingCard,
  plainScore,
  Seats,
  SeatTag,
  SIDE_WINS,
  Status,
  SuitMark,
  seatOrder,
  signedScore,
  sortHand,
  suitName,
  suitOf,
  TableBar,
  Trick,
  type TrickPlay,
  useDraft,
  useKeepFocus,
  useSend,
  useSound,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { chooseBid, chooseCard, chooseShift } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Truf',
  description:
    'Bid in secret with a card. Too many tricks bid and everyone chases them; too few and everyone dodges.',
  seats: [3, 4],
  settings: {
    hands: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '3', label: '3 hands' },
        { value: '1', label: '1 hand' },
        { value: '4', label: '4 hands' },
      ],
      default: '3',
    },
  },
  setup: ({ seats, settings, random }) => r.start(seats, Number(settings.hands), random),
  turn: r.acting,
  moves: {
    bid: (s, card: PlayingCard, { seat }) => r.bid(s, seat, card),
    shift: (s, by: number) => r.shift(s, by),
    play: (s, card: PlayingCard, { seat }) => r.playCard(s, seat, card),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'scored') return ['next'];
    if (v.phase === 'bid') return ['bid', chooseBid(v, strength, random)];
    if (v.phase === 'shift') return ['shift', chooseShift(v, seat)];
    return ['play', chooseCard(v, seat, strength, random)];
  },
  boards: { wins: SIDE_WINS },
});

const NONE: BidChoice = { bid: null, suit: null };
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { phase, hand, trump, mode } = v;
  const rules = r.rulesFor(trump);
  const done = v.history.length / v.seats;
  const trick = r.laid(v);
  const hidden = v.trick.some((p) => !p.card);
  const cover = (p: r.Laid): TrickPlay =>
    p.card
      ? { seat: p.seat, card: p.card }
      : { seat: p.seat, card: `2${trump}` as PlayingCard, down: 'Face-down trump' };
  const shown = useTrick(v.trick.map(cover), v.lastTrick, v.lastTrick ? `${hand}:${done}` : null, {
    rules,
    hold: v.lastTrick?.plays.some((p) => p.card[1] === trump) ? 1500 : 1100,
  });
  const busy = shown.busy;
  const active = myTurn && !result && !busy;
  const [error, setError] = useDraft('');
  const [choice, setChoice] = useDraft<BidChoice>(NONE, `${hand}:${me}`);
  useKeepFocus(active && `${hand}:${phase}:${done}`);
  useSound(v.shown.length, (was, now) => (now > was ? 'flip' : null));

  // Trumps stay hidden until every card of the trick has landed.
  const plays: readonly TrickPlay[] = shown.taken
    ? shown.trick.plays
    : shown.trick.plays.map((p) =>
        p.card[1] === trump && p.seat !== me ? cover({ seat: p.seat, card: null }) : p,
      );
  const leading = plays.some((p) => p.down) ? null : shown.trick.leading;

  const cards = sortHand(v.cards);
  const bidding = active && phase === 'bid';
  const shifting = active && phase === 'shift';
  const playing = active && phase === 'play';
  const options = playing ? r.legal(cards, trick, trump, v.broken) : [];
  const recap = busy ? null : v.scored;
  const led = trick.length ? suitOf(trick[0].card) : null;
  const suits = (n: number) => r.bidSuits(cards, n, v.seats);
  const fits = choice.bid === null ? [] : suits(choice.bid);
  const chosen =
    choice.bid === null
      ? null
      : r.bidCard(
          cards,
          choice.bid,
          choice.suit && fits.includes(choice.suit)
            ? choice.suit
            : fits.length === 1
              ? fits[0]
              : null,
        );

  const news = shown.taken ? `${table.name(shown.taken.winner)} took the trick.` : '';
  const goal = mode === 'chase' ? 'Win tricks.' : 'Avoid tricks.';

  let hint: string;
  if (busy) hint = news || shown.waiting;
  else if (error) hint = error;
  else if (result) {
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (!result.winners.length) hint = 'Everyone finished level.';
    else if (me !== null && result.winners.includes(me))
      hint = result.winners.length > 1 ? 'You tied for the win.' : 'You won!';
    else
      hint =
        result.winners.length > 1 ? 'The leaders tied.' : `${table.name(result.winners[0])} won.`;
  } else if (recap)
    hint = active
      ? `${v.length - hand} ${v.length - hand === 1 ? 'hand' : 'hands'} to go.`
      : 'Waiting for the others…';
  else if (phase === 'bid') {
    if (!bidding) hint = 'Waiting for the other bids…';
    else if (chosen) hint = `Top bid makes ${suitName(suitOf(chosen))} trump.`;
    else if (choice.bid !== null) hint = 'Now pick a suit for trump.';
    else hint = 'Pick a bid or tap a card in your hand.';
  } else if (phase === 'shift')
    hint = shifting
      ? 'Raise bids to chase, lower them to dodge.'
      : `${table.name(v.turn)} is choosing…`;
  else if (!done && !trick.length)
    hint = playing ? `Your lead. ${goal}` : `${table.name(v.turn)} leads. ${goal}`;
  else if (!playing) hint = news || `${table.name(v.turn)} is playing…`;
  else if (!led) hint = news ? `${news} Your lead.` : `Your lead. ${goal}`;
  else if (suitOf(options[0]) === led)
    hint =
      hidden && led !== trump
        ? `Hidden trump. Follow ${suitName(led)}.`
        : `Your turn. Follow ${suitName(led)}.`;
  else hint = `No ${suitName(led)}. Trump or throw any card.`;

  const tricks = v.tricks.slice();
  if (shown.held && !shown.taken) tricks[shown.held.winner]--;
  const scores = v.scores.map((n, i) => (busy && v.scored ? n - v.scored.change[i] : n));
  const seats = seatOrder(v.seats);
  const notes = seats.map((i) =>
    phase === 'bid'
      ? v.bidders.includes(i)
        ? 'Ready'
        : '–'
      : phase === 'shift'
        ? `Bid ${v.bids[i]}`
        : `${tricks[i]} of ${plainScore(v.bids[i])}`,
  );
  const mine = me !== null && recap ? recap.change[me] : 0;
  const handName = v.length > 1 ? `Hand ${hand} of ${v.length}` : 'One hand';

  return (
    <Board accent="stone" className="truf">
      <Seats
        compact
        scores={scores.map(plainScore)}
        notes={notes}
        turn={recap && !result ? [] : shown.lit}
        label="Scores"
      />
      <TableBar>
        <span>{handName}</span>
        {mode && !recap && (
          <b className="tf-mode" data-mode={mode}>
            {mode === 'chase' ? '▲ Chase tricks' : '▼ Dodge tricks'}
          </b>
        )}
        <span>
          {trump ? (
            <>
              <SuitMark suit={trump} /> {capital(suitName(trump))} trump
            </>
          ) : (
            'Secret bids'
          )}
        </span>
      </TableBar>

      <CardTable steady={!result || busy}>
        {recap ? (
          <HandRecap
            title={
              me === null
                ? 'Hand over'
                : mine > 0
                  ? `You gained ${mine}`
                  : mine < 0
                    ? `You lost ${-mine}`
                    : 'You broke even'
            }
            columns={['Bid', 'Took']}
            rows={seatOrder(v.seats, table.bottom).map((i) => ({
              seat: i,
              note: i === v.top ? 'Top bid' : undefined,
              values: [recap.bids[i], recap.tricks[i]],
              change: recap.change[i],
              total: v.length > 1 ? v.scores[i] : undefined,
            }))}
            next={`Deal hand ${hand + 1}`}
            onNext={active ? () => move('next') : undefined}
            waiting={result || me === null ? undefined : 'Waiting…'}
          />
        ) : phase === 'bid' ? (
          bidding ? (
            <BidPicker
              kicker="J, Q, K bid 0 · Aces bid 1"
              title="Your secret bid"
              bids={r.BIDS}
              suits={suits}
              suitLabel="Suit"
              value={choice}
              onChange={setChoice}
              onBid={(n, s) => move('bid', r.bidCard(cards, n, s)!)}
            />
          ) : (
            <Heading
              kicker={`${v.bidders.length} of ${v.seats} bids in`}
              detail={<>Over 13 in all, everyone chases tricks. Under 13, everyone dodges them.</>}
            >
              {v.mine ? (
                <>
                  You bid {r.bidOf(v.mine)} <CardChip card={v.mine} />
                </>
              ) : (
                'Bidding'
              )}
            </Heading>
          )
        ) : phase === 'shift' ? (
          <BidPicker
            kicker="The bids add up to exactly 13"
            title="Chase or dodge?"
            bids={r.SHIFTS}
            text={signedScore}
            verb="Move bids"
            label="Change to every bid"
            caption={(n) => (n > 0 ? 'Chase' : 'Dodge')}
            about={(n) =>
              n === null
                ? 'Every bid moves by the same amount.'
                : `Your bid becomes ${plainScore(v.bids[v.top] + n)}.`
            }
            confirm={(n) => `${n > 0 ? 'Chase' : 'Dodge'} at ${signedScore(n)}`}
            onBid={shifting ? (n) => move('shift', n) : undefined}
          />
        ) : !plays.length ? (
          <div className="tf-open">
            <Heading
              kicker={
                v.shift ? `Every bid moved ${signedScore(v.shift)}` : `${r.sum(v.bids)} tricks bid`
              }
              detail={
                mode === 'chase'
                  ? 'Score a point for each trick over your bid.'
                  : 'Score a point for each trick under your bid.'
              }
            >
              {mode === 'chase' ? 'Chase tricks' : 'Dodge tricks'}
            </Heading>
            <ul className="tf-shown" aria-label="Bid cards">
              {seatOrder(v.seats, table.bottom).map((i) => (
                <li key={i}>
                  <SeatTag seat={i} />
                  <Card card={v.shown[i]} small mark={i === v.top ? 'top bid' : undefined} />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <Trick {...shown.trick} plays={plays} leading={leading} />
        )}
      </CardTable>

      <Status error={!!error && !busy} turn={active && !recap && me} done={!!result && !busy}>
        {hint}
      </Status>

      {me !== null && !recap && (
        <Hand
          cards={cards}
          deal={hand}
          group={suitOf}
          onPlay={
            bidding
              ? (c) => setChoice({ bid: r.bidOf(c), suit: suitOf(c) })
              : playing
                ? (c) => send(() => move('play', c))
                : undefined
          }
          selected={bidding ? (c) => c === chosen : undefined}
          playable={playing ? (c) => options.includes(c) : undefined}
          onRefuse={() =>
            setError(
              led
                ? `Follow suit with ${suitName(led)}.`
                : "Trump can't be led until someone plays one.",
            )
          }
        />
      )}
    </Board>
  );
}
