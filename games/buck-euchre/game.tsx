import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  Pile,
  type PlayingCard,
  Seats,
  Status,
  type Suit,
  SuitMark,
  sortHand,
  suitName,
  TableBar,
  Trick,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { chooseBid, chooseCard, chooseTrump, wantsWidow } from './bot';
import * as t from './table';
import './style.css';

export const game = defineGame({
  name: 'Buck Euchre',
  description: 'Bid on tricks, name trump, and race your score down to zero.',
  seats: t.SEATS,
  setup: ({ random }) => t.open(random),
  turn: (s) => s.turn,
  moves: {
    bid: (s, n: number, { seat }) => t.bid(s, seat, n),
    pass: (s, _, { seat }) => t.pass(s, seat),
    swap: (s, _, { seat }) => t.swap(s, seat),
    trump: (s, suit: Suit, { seat }) => t.name(s, seat, suit),
    play: (s, card: PlayingCard, { seat, random }) => t.playCard(s, seat, card, random),
  },
  view: t.view,
  end: (s) => (s.phase === 'over' ? { winners: t.winners(s) } : null),
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'bid') {
      const n = chooseBid(v, strength, random);
      return n ? ['bid', n] : ['pass'];
    }
    if (v.phase === 'trump')
      return wantsWidow(v, strength) ? ['swap'] : ['trump', chooseTrump(v, strength, random)];
    return ['play', chooseCard(v, seat, strength, random)];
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
const BIDS = [1, 2, 3, 4, 5];

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const plain = (n: number) => (n < 0 ? `−${-n}` : String(n));
const tricks = (n: number) => `${n} trick${n === 1 ? '' : 's'}`;
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);

export default function View({ state, me, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const { phase, scores, bids, bid, bidder, trump, trick, lastTrick, last } = state;
  const [error, setError] = useDraft('');
  const send = useSend((out) => setError(out.ok ? '' : out.reason));

  const name = (i: number) => seats[i].name;

  const rules = trump ? t.RULES[trump] : {};
  const shown = useTrick(
    trick,
    lastTrick,
    lastTrick ? `${state.hand}:${Math.floor(state.history.length / t.SEATS)}` : null,
    { rules },
  );
  const active = myTurn && !result && !shown.busy;
  useKeepFocus(active && `${state.hand}:${phase}:${state.history.length}:${state.swapped}`);

  const cards = sortHand(state.cards, {
    ...rules,
    suits: trump ? [trump, ...ORDER.filter((s) => s !== trump)] : ORDER,
  });
  const playing = active && phase === 'play';
  const playable = playing ? t.legal(cards, trick, trump!) : [];

  const placeBid = (n: number) => {
    if (active && phase === 'bid' && n > bid) send(() => move('bid', n));
  };
  const pass = () => {
    if (active && phase === 'bid') send(() => move('pass'));
  };
  const swap = () => {
    if (active && phase === 'trump' && !state.swapped) send(() => move('swap'));
  };
  const nameTrump = (s: Suit) => {
    if (active && phase === 'trump') send(() => move('trump', s));
  };
  const playCard = (c: PlayingCard | undefined) => {
    if (c && playable.includes(c)) send(() => move('play', c));
  };

  useKeys((key, e) => {
    if (e.repeat || !active) return;
    const k = key.toUpperCase();
    const n = /^[1-5]$/.test(k) ? Number(k) : 0;
    if (phase === 'bid') {
      if (n) placeBid(n);
      else if (k === 'P') pass();
    } else if (phase === 'trump') {
      if (ORDER.includes(k as Suit)) nameTrump(k as Suit);
      else if (k === 'W') swap();
    } else if (n) playCard(cards[n - 1]);
  });

  const recap =
    last && (phase === 'bid' || phase === 'over') && result?.forfeit === undefined ? last : null;
  const made = recap ? recap.tricks[recap.bidder] >= recap.bid : false;
  const led = trick.length && trump ? t.RULES[trump].suit(trick[0].card) : null;

  let hint: string;
  if (error) hint = error;
  else if (shown.busy)
    hint = shown.taken ? `${name(shown.taken.winner)} took the trick.` : shown.waiting;
  else if (result)
    hint =
      result.forfeit !== undefined
        ? 'The match ended early.'
        : `Final scores after ${state.hand} hand${state.hand === 1 ? '' : 's'}. Lowest wins.`;
  else if (phase === 'bid') {
    if (!active) hint = `${name(state.turn)} is bidding…`;
    else hint = bid ? `Bid more than ${bid}, or pass.` : 'How many tricks will you take?';
  } else if (phase === 'trump') {
    if (!active) hint = `${name(state.turn)} is naming trump…`;
    else if (state.swapped) hint = 'New hand. Now name trump.';
    else if (state.forced) hint = 'Everyone passed, so you bid 1. Name trump.';
    else hint = `You won the bid at ${bid}. Name trump.`;
  } else if (active) {
    if (!led) hint = lastTrick ? `${name(lastTrick.winner)} took it. Lead again.` : 'Your lead.';
    else
      hint =
        t.RULES[trump!].suit(playable[0]) === led
          ? `Your turn. Follow ${suitName(led)}.`
          : `No ${suitName(led)}. Play any card.`;
  } else if (shown.taken) hint = `${name(shown.taken.winner)} took the trick.`;
  else hint = `${name(state.turn)} is playing…`;

  const notes = seats.map(({ seat: i }) => {
    if (phase === 'bid' || phase === 'trump')
      return bids[i] === null ? '–' : bids[i] ? `Bid ${bids[i]}` : 'Pass';
    return i === bidder ? (
      <span key={i} className="e-bidder">
        {state.tricks[i]} of {bid}
      </span>
    ) : (
      tricks(state.tricks[i])
    );
  });
  const widow = (
    <Pile
      count={t.HAND}
      label="Widow"
      note="Widow"
      className={state.swapped ? 'e-used' : undefined}
    />
  );

  return (
    <Board fill className="euchre">
      <Seats
        scores={scores.map(plain)}
        notes={notes}
        turn={shown.lit}
        label="Scores, lowest is best"
      />

      <TableBar className="e-bar">
        <span>Hand {state.hand}</span>
        <span className="e-contract">
          {trump && (
            <>
              <SuitMark suit={trump} /> {title(trump)}
              <span className="e-dot">·</span>
            </>
          )}
          {bidder === null ? 'No bids yet' : `${name(bidder)} bid ${bid}`}
          {state.swapped && <span className="e-extra">· took widow</span>}
        </span>
      </TableBar>

      <CardTable steady={phase !== 'over'} className={phase === 'over' ? 'e-over' : undefined}>
        {recap && (
          <div className="e-recap">
            <p>
              {phase === 'over' ? '' : 'Last hand: '}
              <SuitMark suit={recap.trump} /> {name(recap.bidder)} bid {recap.bid} and{' '}
              {made ? 'made it' : `took ${recap.tricks[recap.bidder]}`}
            </p>
            <ol aria-label="Score changes">
              {recap.change.map((c, i) => (
                <li key={i} data-good={c < 0 || undefined}>
                  <span className="e-name">{name(i)}</span>
                  <b>{signed(c)}</b>
                  <small>{tricks(recap.tricks[i])}</small>
                </li>
              ))}
            </ol>
          </div>
        )}

        {(phase === 'play' || (phase === 'over' && result?.forfeit !== undefined)) && (
          <Trick {...shown.trick} />
        )}

        {phase === 'bid' && !result && (
          <div className="e-panel">
            {!recap && widow}
            {active && (
              <fieldset className="e-choices" aria-label="Bid">
                {BIDS.map((n) => (
                  <Button
                    key={n}
                    disabled={n <= bid}
                    aria-label={`Bid ${n}`}
                    onClick={() => placeBid(n)}
                  >
                    {n}
                  </Button>
                ))}
              </fieldset>
            )}
            {active && <Button onClick={pass}>Pass</Button>}
          </div>
        )}

        {phase === 'trump' && !result && (
          <div className="e-panel">
            {widow}
            {active && (
              <>
                <fieldset className="e-choices e-suits" aria-label="Trump">
                  {ORDER.map((s) => {
                    const n = t.trumpsIn(cards, s);
                    return (
                      <Button
                        key={s}
                        aria-label={`${title(s)}, ${n} trump`}
                        onClick={() => nameTrump(s)}
                      >
                        <SuitMark suit={s} />
                        <small>{n} trump</small>
                      </Button>
                    );
                  })}
                </fieldset>
                {!state.swapped && <Button onClick={swap}>Swap for the widow</Button>}
              </>
            )}
          </div>
        )}
      </CardTable>

      <Status error={!!error} turn={active && me}>
        {hint}
      </Status>

      {me !== null && phase !== 'over' && (
        <Hand
          cards={cards}
          deal={`${state.hand}${state.swapped && bidder === me}`}
          group={(c) => (trump ? t.RULES[trump].suit(c) : c[1])}
          onPlay={playing ? playCard : undefined}
          playable={playing ? (c) => playable.includes(c) : undefined}
          onRefuse={() => led && setError(`Follow suit with ${suitName(led)}.`)}
          empty="No cards left"
        />
      )}
    </Board>
  );
}
