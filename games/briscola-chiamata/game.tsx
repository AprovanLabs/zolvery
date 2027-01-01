import {
  type BidChoice,
  BidPicker,
  Board,
  Card,
  CardChip,
  CardTable,
  cardName,
  defineGame,
  Hand,
  HandRecap,
  Heading,
  openBids,
  type PlayingCard,
  plainScore,
  Seats,
  SeatTag,
  SIDE_WINS,
  Status,
  type Suit,
  seatOrder,
  sortHand,
  suitName,
  suitOf,
  TableBar,
  Trick,
  useDraft,
  useKeepFocus,
  useSend,
  useSound,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { bestSuit, chooseBid, chooseCall, chooseCard } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Briscola Chiamata',
  description:
    'Win the bid and call a card. Whoever holds it is your secret partner against the other three.',
  seats: 5,
  settings: {
    hands: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '3', label: '3 hands' },
        { value: '2', label: '2 hands' },
        { value: '5', label: '5 hands' },
      ],
      default: '3',
    },
  },
  setup: ({ settings, random }) => r.start(Number(settings.hands), random),
  turn: r.acting,
  moves: {
    bid: (s, n: number, { seat }) => r.bid(s, seat, n),
    pass: (s, _, { seat }) => r.pass(s, seat),
    call: (s, card: PlayingCard) => r.call(s, card),
    play: (s, card: PlayingCard, { seat }) => r.playCard(s, seat, card),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'scored') return ['next'];
    if (v.phase === 'bid') {
      const n = chooseBid(v, strength, random);
      return n === null ? ['pass'] : ['bid', n];
    }
    if (v.phase === 'call') return ['call', chooseCall(v)];
    return ['play', chooseCard(v, seat, strength, random)];
  },
  boards: { wins: SIDE_WINS },
});

const SUITS: Suit[] = ['S', 'H', 'C', 'D'];
// Ranks as the numbers that choose them from the keyboard, strongest first.
const RANKS = [14, 3, 13, 12, 11, 7, 6, 5, 4, 2];
const KEYS = [2, 4, 5, 6, 7, 11, 12, 13, 3, 14];
const pickOf = (n: number, s: Suit) => r.cardAt(KEYS.indexOf(n), s);
const VALUES = [
  ['A', 11],
  ['3', 10],
  ['K', 4],
  ['Q', 3],
  ['J', 2],
] as const;
const NONE: BidChoice = { bid: null, suit: null };
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

function Values({ side }: { side?: boolean }) {
  return (
    <div
      className="bc-values"
      data-side={side || undefined}
      role="img"
      aria-label="Strongest to weakest: ace 11 points, three 10, king 4, queen 3, jack 2. Other cards are worth nothing."
    >
      <i>Points</i>
      {VALUES.map(([rank, n]) => (
        <span key={rank}>
          <b>{rank}</b> {n}
        </span>
      ))}
    </div>
  );
}

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { phase, hand, trick, trump, auction, caller, called } = v;
  const rules = r.rulesFor(trump);
  const done = v.history.length / 5;
  const shown = useTrick(trick, v.lastTrick, v.lastTrick ? `${hand}:${done}` : null, {
    rules,
    hold: v.lastTrick?.plays.some((p) => p.card === called) ? 1700 : 1100,
  });
  const busy = shown.busy;
  const active = myTurn && !result && !busy;
  const [choice, setChoice] = useDraft<BidChoice>(NONE, `${hand}:${me}`);
  useKeepFocus(active && `${hand}:${phase}:${done}`);

  const cards = sortHand(v.cards, {
    power: r.power,
    suits: trump ? [trump, ...SUITS.filter((s) => s !== trump)] : SUITS,
  });
  const bidding = active && phase === 'bid';
  const calling = active && phase === 'call';
  const playing = active && phase === 'play';
  const recap = busy ? null : v.scored;
  const live = !!called;

  // Wait for the called card to land before naming the partner.
  const landed = v.history
    .slice(0, (shown.held ? done - 1 : done) * 5)
    .concat(shown.trick.plays)
    .some((p) => p.card === called);
  const revealed = v.revealed && (!busy || landed);
  useSound(revealed, (was, now) => (!was && now ? 'flip' : null));
  const partner = revealed || (me !== null && v.partner === me) ? v.partner : null;
  const ally = me !== null && caller !== null && (me === caller || me === partner);
  const stop = r.TOTAL - v.bid + 1;

  const taken = v.taken.slice();
  if (shown.held && !shown.taken) taken[shown.held.winner] -= shown.held.points;
  const scores = v.scores.map((n, i) => (busy && v.scored ? n - v.scored.change[i] : n));
  const pair = caller === null ? 0 : taken[caller] + (partner === null ? 0 : taken[partner]);
  const rest = taken.reduce((a, b) => a + b, 0) - pair;
  const pot = shown.taken ? 0 : r.pointsIn(shown.trick.plays);

  const told = shown.taken;
  const unveiled = !!told && told.plays.some((p) => p.card === called);
  const news = !told
    ? ''
    : unveiled && v.partner !== me
      ? `${table.name(v.partner!)} is the partner!`
      : told.points
        ? `${table.name(told.winner)} took ${pts(told.points)}.`
        : `${table.name(told.winner)} took the trick.`;
  const goal = ally ? `Take ${v.bid} together.` : `Keep them under ${v.bid}.`;

  // The call being chosen.
  const suit = choice.suit ?? (calling ? bestSuit(cards) : 'S');
  const free = (n: number, s: Suit) => !cards.includes(pickOf(n, s));
  const top = (s: Suit) => KEYS[r.power(r.topMissing(cards, s))];
  const rank = choice.bid !== null && free(choice.bid, suit) ? choice.bid : top(suit);
  const pick = (c: BidChoice) => {
    const s = c.suit ?? suit;
    const n = c.bid !== null && free(c.bid, s) ? c.bid : top(s);
    setChoice({ bid: n, suit: s });
  };

  let hint: string;
  if (busy) hint = news || shown.waiting;
  else if (result) {
    const [w] = result.winners;
    const broke = v.scores.filter((n) => n === v.scores[w]).length > 1;
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (me !== null && result.winners.includes(me))
      hint =
        result.winners.length > 1
          ? 'You tied for the win.'
          : broke
            ? 'You won on card points!'
            : 'You won!';
    else
      hint =
        result.winners.length > 1
          ? 'The leaders tied.'
          : `${table.name(w)} won${broke ? ' on card points' : ''}.`;
  } else if (recap)
    hint = active
      ? `${v.length - hand} ${v.length - hand === 1 ? 'hand' : 'hands'} to go.`
      : 'Waiting for the others…';
  else if (phase === 'bid')
    hint = bidding
      ? auction.high
        ? `Beat ${auction.high} or pass.`
        : 'How many of the 120 points can you take?'
      : `${table.name(v.turn)} is bidding…`;
  else if (phase === 'call')
    hint = calling ? 'Whoever holds it is your partner.' : `${table.name(v.turn)} is calling…`;
  else if (!done && !trick.length)
    hint =
      me !== null && me === partner
        ? `You're the secret partner. ${goal}`
        : playing
          ? `Your lead. ${goal}`
          : me === null
            ? `${table.name(v.turn)} leads.`
            : goal;
  else if (!playing) hint = news || `${table.name(v.turn)} is playing…`;
  else if (!trick.length) hint = unveiled ? news : news ? `${news} Your lead.` : 'Your lead.';
  else hint = pot ? `${pts(pot)} at stake. Play any card.` : 'Your turn. Play any card.';

  const notes = r.SEATS.map((i) => {
    if (phase === 'bid')
      return auction.passed[i] ? 'Pass' : auction.made[i] !== null ? `Bid ${auction.made[i]}` : '–';
    const role = i === caller ? 'Caller' : i === partner ? 'Partner' : '';
    if (!live || recap) return role || '–';
    return role ? (
      <b key={i} className="bc-role">
        {role}
      </b>
    ) : partner !== null ? (
      'Rival'
    ) : (
      '?'
    );
  });

  const side = (label: string, n: number, of: number, mine: boolean) => (
    <span className="bc-side" data-made={n >= of || undefined} data-mine={mine || undefined}>
      <span>{label}</span>
      <b>
        {n}/{of}
      </b>
    </span>
  );
  const order = seatOrder(5, table.bottom);

  return (
    <Board accent="stone" className="briscola">
      <Seats
        compact
        scores={live && !recap ? taken : scores.map(plainScore)}
        notes={notes}
        turn={recap && !result ? [] : shown.lit}
        label={live && !recap ? 'Card points taken' : 'Scores'}
      />
      <TableBar>
        {live && !recap ? (
          <>
            {side(partner === null ? 'Caller' : ally ? 'Us' : 'Pair', pair, v.bid, ally)}
            <span>
              <CardChip card={called!} label={`Called card and trump: ${cardName(called!)}`} />{' '}
              trump
            </span>
            {partner === null ? (
              <span className="bc-side">
                <span>Others</span>
                <b>{rest}</b>
              </span>
            ) : (
              side(me === null || ally ? 'Rivals' : 'Us', rest, stop, me !== null && !ally)
            )}
          </>
        ) : (
          <>
            <span>
              Hand {hand} of {v.length}
            </span>
            <span>
              {recap ? (
                <>
                  <CardChip card={called!} /> Bid {v.bid}
                </>
              ) : (
                `${r.TOTAL} points in play`
              )}
            </span>
          </>
        )}
      </TableBar>

      <CardTable steady={!result || busy} className="bc-table">
        {recap ? (
          <HandRecap
            title={
              me === null
                ? recap.made
                  ? 'Bid made'
                  : 'Bid stopped'
                : ally
                  ? recap.made
                    ? 'You made the bid'
                    : 'You fell short'
                  : recap.made
                    ? 'They made the bid'
                    : 'You stopped the bid'
            }
            detail={`The pair took ${recap.took} of the ${v.bid} they needed.`}
            columns={['Points']}
            rows={order.map((i) => ({
              seat: i,
              note: i === caller ? 'Caller' : i === v.partner ? 'Partner' : undefined,
              values: [v.taken[i]],
              change: recap.change[i],
              total: v.scores[i],
            }))}
            next={`Deal hand ${hand + 1}`}
            onNext={active ? () => move('next') : undefined}
            waiting={result || me === null ? undefined : 'Waiting…'}
          />
        ) : phase === 'bid' ? (
          <>
            <BidPicker
              title={bidding ? 'Your bid' : 'Bidding'}
              kicker={
                auction.leader !== null ? (
                  <>
                    <SeatTag seat={auction.leader} /> bid {auction.high}
                  </>
                ) : (
                  'Points you and a partner will take'
                )
              }
              bids={r.BIDS}
              open={(n) => auction.high === null || n > auction.high}
              start={openBids(auction)[0]}
              about={(n) =>
                n === null
                  ? 'The winner picks trump and a partner.'
                  : `Win ${2 * r.stake(n)} if you make it. Lose ${2 * r.stake(n)} if not.`
              }
              onBid={bidding ? (n) => move('bid', n) : undefined}
              onPass={() => move('pass')}
            />
            <Values />
          </>
        ) : phase === 'call' ? (
          calling ? (
            <BidPicker
              className="bc-call"
              title="Call a card"
              kicker={`You won the bid at ${v.bid}`}
              bids={RANKS}
              open={(n) => free(n, suit)}
              text={(n) => r.ORDER[KEYS.indexOf(n)]}
              verb="Call"
              label="Rank"
              suits={SUITS}
              suitLabel="Trump suit"
              suitCaption={(s) => `${cards.filter((c) => c[1] === s).length} held`}
              value={{ bid: rank, suit }}
              onChange={pick}
              about={() => `Trump will be ${suitName(suit)}.`}
              confirm={(n, s) => (
                <>
                  Call <CardChip card={pickOf(n, s!)} />
                </>
              )}
              onBid={(n, s) => move('call', pickOf(n, s!))}
            />
          ) : (
            <Heading
              kicker={
                <>
                  <SeatTag seat={caller!} /> won the bid
                </>
              }
              detail="The called card sets trump. Whoever holds it is the secret partner."
            >
              {v.bid} points to take
            </Heading>
          )
        ) : (
          <>
            {!shown.trick.plays.length ? (
              <div className="bc-open">
                <Heading
                  kicker={
                    me === null
                      ? 'The called card'
                      : me === caller
                        ? 'You called'
                        : me === partner
                          ? 'Only you know'
                          : 'You oppose the pair'
                  }
                  detail={
                    me === null
                      ? `The pair needs ${v.bid} points.`
                      : me === caller
                        ? `Find your partner and take ${v.bid} points together.`
                        : me === partner
                          ? `Help the caller take ${v.bid} points. Playing this card reveals you.`
                          : `Take ${stop} points with the other two to stop the bid.`
                  }
                >
                  {me === null
                    ? 'Two against three'
                    : me === caller
                      ? 'You lead the pair'
                      : me === partner
                        ? "You're the partner"
                        : 'Stop the bid'}
                </Heading>
                <Card card={called} />
              </div>
            ) : (
              <Trick {...shown.trick} />
            )}
            <Values side />
          </>
        )}
      </CardTable>

      <Status turn={active && !recap && me} done={!!result && !busy}>
        {hint}
      </Status>

      {me !== null && !recap && (
        <Hand
          cards={cards}
          deal={hand}
          holds={8}
          group={suitOf}
          mark={(c) => (c === called ? 'the called card' : undefined)}
          onPlay={playing ? (c) => send(() => move('play', c)) : undefined}
        />
      )}
    </Board>
  );
}
