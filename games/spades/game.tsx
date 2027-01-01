import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  Heading,
  type PlayingCard,
  Scorecard,
  Seats,
  SIDE_WINS,
  Status,
  SuitMark,
  sortHand,
  suitName,
  suitOf,
  TableBar,
  Trick,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { chooseBid, chooseCard } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Spades',
  description: 'Team up with a partner, bid how many tricks you will take, and make your bid.',
  seats: 4,
  teams: 2,
  settings: {
    target: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '200', label: 'To 200 points' },
        { value: '0', label: 'One hand' },
        { value: '350', label: 'To 350 points' },
      ],
      default: '200',
    },
  },
  setup: ({ settings, random }) => r.start(Number(settings.target), random),
  turn: r.acting,
  moves: {
    bid: (s, n: number, { seat }) => r.bid(s, seat, n),
    play: (s, card: PlayingCard, { seat }) => r.playCard(s, seat, card),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'scored') return ['next'];
    if (v.phase === 'bid') return ['bid', chooseBid(v, seat, strength, random)];
    return ['play', chooseCard(v, seat, strength, random)];
  },
  boards: { wins: SIDE_WINS },
});

const signed = (n: number) => (n > 0 ? `+${n}` : r.plain(n));
const bidText = (n: number) => (n ? String(n) : 'Nil');
const BIDS = Array.from({ length: 14 }, (_, i) => i);

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { phase, hand, trick } = v;
  const done = Math.floor(v.history.length / 4);
  const shown = useTrick(trick, v.lastTrick, v.lastTrick ? `${hand}:${done}` : null, {
    rules: r.RULES,
  });
  const busy = shown.busy;
  const active = myTurn && !result && !busy;
  const [error, setError] = useDraft('');
  const [choice, setChoice] = useDraft<number | null>(null, hand);
  useKeepFocus(active && `${hand}:${phase}:${done}`);

  const us = r.teamOf(table.bottom);
  const them = 1 - us;
  const sideName = (t: number) =>
    me === null ? `${table.name(t)} & ${table.name(t + 2)}` : t === us ? 'Us' : 'Them';

  const cards = sortHand(v.cards);
  const bidding = active && phase === 'bid';
  const playing = active && phase === 'play';
  const options = playing ? r.legal(cards, trick, v.broken) : [];
  const recap = busy ? null : v.scored;
  const led = trick.length ? suitOf(trick[0].card) : null;

  const placeBid = () => bidding && choice !== null && send(() => move('bid', choice));
  useKeys((k, e) => {
    if (e.repeat || !active) return;
    if (bidding && /^[0-9]$/.test(k)) setChoice(Number(k));
    else if (bidding && k === 'Enter' && choice !== null) placeBid();
    else if (recap && k === 'Enter') send(() => move('next'));
    else return;
    return true;
  });

  const mate = me === null ? null : r.partnerOf(me);
  const mateBid = mate === null ? null : v.bids[mate];
  const news = shown.taken ? `${table.name(shown.taken.winner)} took the trick.` : '';

  let hint: string;
  if (busy) hint = news || shown.waiting;
  else if (error) hint = error;
  else if (result) {
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (!result.winners.length) hint = 'Both teams finished level.';
    else if (me === null) hint = `${sideName(result.winners[0])} won.`;
    else hint = result.winners.includes(me) ? 'Your team won!' : 'The other team won.';
  } else if (recap) hint = active ? `Game to ${v.target}.` : 'Waiting for the others…';
  else if (phase === 'bid') {
    if (!bidding) hint = `${table.name(v.turn)} is bidding…`;
    else if (choice === 0) hint = 'Nil: win 100 for taking no tricks, or lose 100.';
    else if (choice !== null && mateBid) hint = `Your team will need ${choice + mateBid} tricks.`;
    else if (choice !== null) hint = `Worth ${choice * 10} points if your team makes its bid.`;
    else hint = 'How many tricks will you take?';
  } else if (!playing) hint = news || `${table.name(v.turn)} is playing…`;
  else if (!led) hint = news ? `${news} Your lead.` : 'Your lead.';
  else
    hint =
      suitOf(options[0]) === led
        ? `Your turn. Follow ${suitName(led)}.`
        : `No ${suitName(led)}. Trump with a spade or throw any card.`;

  // Hold back the trick still being shown.
  const tricks = v.tricks.slice();
  if (shown.held && !shown.taken) tricks[shown.held.winner]--;
  const scores = v.scores.map((n, t) => (busy && v.scored ? n - v.scored.sides[t].total : n));

  const notes = r.SEATS.map((i) => {
    const b = v.bids[i];
    const text =
      b === null
        ? i === mate
          ? 'Partner'
          : '–'
        : phase === 'bid'
          ? `Bid ${bidText(b)}`
          : v.target || recap
            ? `${tricks[i]} of ${bidText(b)}`
            : `of ${bidText(b)}`;
    return i === mate ? (
      <span key={i} className="s-mate" title="Your partner">
        {text !== 'Partner' && <span className="z-hidden">Partner, </span>}
        {text}
      </span>
    ) : (
      text
    );
  });

  const side = (t: number) => {
    const c = r.contract(v.bids, tricks, t);
    return (
      <span
        className="s-side"
        data-made={(phase !== 'bid' && c.bid > 0 && c.took >= c.bid) || undefined}
      >
        <span className={t === us && me !== null ? 's-mate' : undefined}>{sideName(t)}</span>
        <b>{phase === 'bid' ? `bid ${c.bid}` : `${c.took}/${c.bid}`}</b>
        {v.bags[t] > 0 && (
          <small>
            {v.bags[t]} {v.bags[t] === 1 ? 'bag' : 'bags'}
          </small>
        )}
      </span>
    );
  };

  const both = (f: (s: r.Side, t: number) => string | number) =>
    [us, them].map((t) => f(recap!.sides[t], t));
  const rows = recap
    ? [
        { label: 'Bid', value: both((s) => s.bid) },
        { label: 'Tricks', value: both((s) => s.took) },
        { label: 'Contract', value: both((s) => signed(s.contract)) },
        ...(recap.bids.includes(0) ? [{ label: 'Nil', value: both((s) => signed(s.nil)) }] : []),
        ...(recap.sides.some((s) => s.penalty)
          ? [{ label: '10 bags', value: both((s) => signed(-s.penalty)) }]
          : []),
        { label: 'This hand', value: both((s) => signed(s.total)), total: true },
        ...(v.target ? [{ label: 'Score', value: both((_, t) => r.plain(v.scores[t])) }] : []),
      ]
    : [];

  return (
    <Board accent="stone" className="spades">
      <Seats
        compact
        scores={r.SEATS.map((i) => (v.target || recap ? r.plain(scores[r.teamOf(i)]) : tricks[i]))}
        notes={notes}
        turn={recap && !result ? [] : shown.lit}
        label={v.target || recap ? 'Team scores' : 'Tricks taken'}
      />
      <TableBar className="s-bar">
        {recap ? (
          <>
            <span>Hand {hand}</span>
            <span>
              <SuitMark suit="S" /> Spades are trump
            </span>
          </>
        ) : (
          <>
            {side(us)}
            {side(them)}
          </>
        )}
      </TableBar>

      <CardTable steady={!result || busy}>
        {recap ? (
          <div className="s-recap">
            <Heading kicker={v.target ? `Hand ${hand}` : 'Final hand'}>
              {me === null || !recap.sides[us].bid
                ? 'Hand over'
                : recap.sides[us].took >= recap.sides[us].bid
                  ? 'Your team made its bid'
                  : 'Your team fell short'}
            </Heading>
            <Scorecard columns={[sideName(us), sideName(them)]} rows={rows} />
            {active && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {hand + 1}
              </Button>
            )}
          </div>
        ) : phase === 'bid' ? (
          <div className="s-bidding">
            <Heading
              kicker={
                mate === null
                  ? `Hand ${hand}`
                  : mateBid !== null
                    ? `${table.name(mate)} bid ${bidText(mateBid)}`
                    : `${table.name(mate)} is your partner`
              }
            >
              {bidding ? 'Your bid' : 'Bidding'}
            </Heading>
            {bidding && (
              <>
                <fieldset className="s-bids" aria-label="Bid">
                  {BIDS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={choice === n}
                      aria-label={n ? `Bid ${n}` : 'Bid nil'}
                      onClick={() => setChoice(n)}
                    >
                      {bidText(n)}
                    </button>
                  ))}
                </fieldset>
                <Button primary disabled={choice === null} onClick={placeBid}>
                  {choice === null ? 'Choose a bid' : `Confirm ${choice ? choice : 'nil'}`}
                </Button>
              </>
            )}
          </div>
        ) : (
          <Trick {...shown.trick} />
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
          onPlay={playing ? (c) => send(() => move('play', c)) : undefined}
          playable={playing ? (c) => options.includes(c) : undefined}
          onRefuse={() =>
            setError(led ? `Follow suit with ${suitName(led)}.` : "Spades aren't broken yet.")
          }
        />
      )}
    </Board>
  );
}
