import { type CSSProperties, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Card,
  defineGame,
  Hand,
  isRed,
  type Outcome,
  type PlayingCard,
  Status,
  type Suit,
  seatColor,
  sortHand,
  suitName,
  suitSymbol,
  Trick,
  useKeys,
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
const WIDOW = [0, 1, 2, 3, 4];

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const plain = (n: number) => (n < 0 ? `−${-n}` : String(n));
const tricks = (n: number) => `${n} trick${n === 1 ? '' : 's'}`;
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);

function Mark({ suit }: { suit: Suit }) {
  // U+FE0E keeps the symbol from turning into an emoji.
  return (
    <span className="e-mark" data-red={isRed(suit) || undefined} aria-hidden="true">
      {`${suitSymbol(suit)}︎`}
    </span>
  );
}

/** Keeps a finished trick on the table for a moment when the next lead comes quickly. */
function useHold(key: string | null, ms: number) {
  const [held, setHeld] = useState<string | null>(null);
  const before = useRef(key);
  useEffect(() => {
    if (key === before.current) return;
    before.current = key;
    if (!key) return;
    setHeld(key);
    const id = setTimeout(() => setHeld(null), ms);
    return () => clearTimeout(id);
  }, [key, ms]);
  return key !== null && held === key;
}

export default function View({ state, me, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const { phase, scores, bids, bid, bidder, trump, trick, lastTrick, last } = state;
  const active = myTurn && !result;
  const [error, setError] = useState('');
  const busy = useRef(false);

  const send = async (go: () => Promise<Outcome>) => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    const out = await go();
    busy.current = false;
    if (!out.ok) setError(out.reason);
  };

  const name = (i: number) => seats[i].name;

  const rules = trump ? t.RULES[trump] : {};
  const cards = sortHand(state.cards, {
    ...rules,
    suits: trump ? [trump, ...ORDER.filter((s) => s !== trump)] : ORDER,
  });
  const playable = active && phase === 'play' ? t.legal(cards, trick, trump!) : [];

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

  const done = lastTrick ? `${state.hand}:${state.history.length - trick.length}` : null;
  const hold = useHold(done, 1100);
  const showing = lastTrick && (!trick.length || (hold && !active)) ? lastTrick : null;

  const recap =
    last && (phase === 'bid' || phase === 'over') && result?.forfeit === undefined ? last : null;
  const made = recap ? recap.tricks[recap.bidder] >= recap.bid : false;

  let hint: string;
  if (error) hint = error;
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
    if (!trick.length)
      hint = lastTrick ? `${name(lastTrick.winner)} took it. Lead again.` : 'Your lead.';
    else {
      const led = t.RULES[trump!].suit(trick[0].card);
      hint =
        t.RULES[trump!].suit(playable[0]) === led
          ? `Follow ${suitName(led)}.`
          : `No ${suitName(led)}. Play any card.`;
    }
  } else if (showing) hint = `${name(showing.winner)} took the trick.`;
  else hint = `${name(state.turn)} is playing…`;

  const note = (i: number) => {
    if (phase === 'bid' || phase === 'trump')
      return bids[i] === null ? '–' : bids[i] ? `Bid ${bids[i]}` : 'Pass';
    return i === bidder ? `${state.tricks[i]} of ${bid}` : tricks(state.tricks[i]);
  };
  const lit = result ? result.winners : [state.turn];

  return (
    <Board className="euchre">
      <ol className="e-seats" aria-label="Scores, lowest is best">
        {seats.map(({ seat }) => (
          <li
            key={seat}
            aria-current={lit.includes(seat)}
            style={{ '--seat': seatColor(seat) } as CSSProperties}
          >
            <span className="e-name">{name(seat)}</span>
            <b>{plain(scores[seat])}</b>
            <small data-bidder={(phase !== 'bid' && seat === bidder) || undefined}>
              {note(seat)}
            </small>
          </li>
        ))}
      </ol>

      <div className="e-bar">
        <span>Hand {state.hand}</span>
        {trump ? (
          <span className="e-contract">
            <Mark suit={trump} /> {title(trump)}
            <span className="e-dot">·</span>
            {name(bidder!)} bid {bid}
            {state.swapped && <span className="e-extra">· took widow</span>}
          </span>
        ) : (
          <span className="e-contract">
            {bidder === null ? 'No bids yet' : `${name(bidder)} bid ${bid}`}
            {state.swapped && <span className="e-extra">· took widow</span>}
          </span>
        )}
      </div>

      <section className="e-table" aria-label="Table" data-over={phase === 'over' || undefined}>
        {recap && (
          <div className="e-recap">
            <p>
              {phase === 'over' ? '' : 'Last hand: '}
              <Mark suit={recap.trump} /> {name(recap.bidder)} bid {recap.bid} and{' '}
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
          <Trick
            plays={showing ? showing.plays : trick}
            winner={showing?.winner}
            empty={active ? 'Lead any card' : 'Waiting for the lead'}
          />
        )}

        {phase === 'bid' && !result && (
          <div className="e-panel">
            {!recap && (
              <div className="e-widow" aria-hidden="true">
                {WIDOW.map((i) => (
                  <Card key={i} card={null} small />
                ))}
              </div>
            )}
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
            <div className="e-widow" data-used={state.swapped || undefined} aria-hidden="true">
              {WIDOW.map((i) => (
                <Card key={i} card={null} small />
              ))}
            </div>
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
                        <Mark suit={s} />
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
      </section>

      <Status error={!!error}>{hint}</Status>

      {me !== null && phase !== 'over' && (
        <Hand
          className="e-hand"
          cards={cards}
          onPlay={active && phase === 'play' ? playCard : undefined}
          playable={active && phase === 'play' ? (c) => playable.includes(c) : undefined}
          empty="No cards left"
        />
      )}
    </Board>
  );
}
