import { type ReactNode, useMemo } from 'react';
import {
  aceLow,
  Badge,
  Board,
  Button,
  CardChip,
  CardField,
  type CardGroup,
  CardTable,
  cardName,
  defineGame,
  Hand,
  Heading,
  Pile,
  Piles,
  type PlayingCard,
  Row,
  type Seat,
  Seats,
  SeatTag,
  Status,
  sortHand,
  TableBar,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useSend,
  useTable,
  type ViewProps,
  without,
} from 'zolvery';
import { choose } from './bot';
import { deadwood, idOf } from './melds';
import {
  acting,
  BONUS,
  discard,
  KNOCK,
  kept,
  knock,
  LENGTHS,
  layout,
  next,
  outcome,
  pass,
  type Scored,
  see,
  start,
  type Turn,
  take,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Gin Rummy',
  description: 'Build sets and runs, then knock before your opponent does.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'one', label: 'One hand' },
        { value: 'fifty', label: 'To 50 points' },
        { value: 'hundred', label: 'To 100 points' },
      ],
      default: 'one',
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 0, random),
  turn: acting,
  moves: {
    pass(s, _, { seat }) {
      pass(s, seat);
    },
    draw(s, from: 'stock' | 'pile', { seat }) {
      take(s, seat, from);
    },
    discard(s, card: PlayingCard, { seat }) {
      discard(s, seat, card);
    },
    knock(s, card: PlayingCard, { seat }) {
      knock(s, seat, card);
    },
    next: (s, _, { seat, random }) => next(s, seat, random),
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => (v.scored ? ['next'] : choose(v, seat, strength, random)),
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

const names = (cards: PlayingCard[]) => cards.map(cardName).join(', ');

function Recap({ scored, me }: { scored: Scored; me: Seat }) {
  const table = useTable();
  const { kind, knocker, winner, points, hands, laid } = scored;
  let title = 'The stock ran out';
  let why = 'Nobody knocked, so nobody scores';
  if (knocker !== null && winner !== null) {
    const diff = Math.abs(hands[0].points - hands[1].points);
    const scores = `${table.say(winner, 'score', 'scores')} ${points}`;
    if (kind === 'gin') {
      title = `Gin! ${scores}`;
      why = `${diff} deadwood plus a ${BONUS} point bonus`;
    } else if (kind === 'undercut') {
      title = `Undercut! ${scores}`;
      why = `${table.say(knocker, 'knocked', 'knocked')} with ${hands[knocker].points}. ${diff} plus a ${BONUS} point bonus`;
    } else {
      title = scores;
      why = `${table.say(knocker, 'knocked', 'knocked')} with ${hands[knocker].points} against ${hands[1 - knocker].points}`;
    }
  }
  return (
    <div className="gr-recap">
      <Heading kicker={why}>{title}</Heading>
      {[1 - me, me].map((s) => {
        const h = hands[s];
        const groups: CardGroup[] = h.melds.map((m) => {
          const added = m.filter((c) => laid.includes(c));
          return added.length
            ? {
                cards: m,
                tag: `+${added.length}`,
                seat: 1 - s,
                label: `${names(m)}, with ${names(added)} laid off`,
              }
            : { cards: m };
        });
        if (h.dead.length)
          groups.push({
            cards: h.dead,
            tag: h.points,
            label: `Deadwood worth ${h.points}: ${names(h.dead)}`,
          });
        return (
          <section key={s} className="gr-shown">
            <div className="gr-who">
              <SeatTag seat={s}>{table.name(s)}</SeatTag>
              {s === knocker && <Badge>{kind === 'gin' ? 'Gin' : 'Knocked'}</Badge>}
              <span className="gr-dead">
                <b>{h.points}</b> deadwood
              </span>
            </div>
            <CardField groups={groups} size={44} label={`${table.whose(s)} cards`} />
            {s !== knocker && laid.length > 0 && (
              <p className="gr-laid">
                Laid off{' '}
                {laid.map((c) => (
                  <CardChip key={c} card={c} />
                ))}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

interface Beat {
  seat: Seat;
  turn: Turn;
  /** True for the discard that ends the turn. */
  done: boolean;
}

export default function View({ state, me, result, move, seq }: ViewProps<typeof game>) {
  const { hand, target, scores, phase, forced, turns, cards, drew } = state;
  const table = useTable();
  const [error, setError] = useDraft('');
  const [lifted, setLifted] = useDraft<PlayingCard | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));

  const beats = turns.flatMap((turn): Beat[] => {
    const first = { seat: turn.seat, turn, done: false };
    return turn.card ? [first, { seat: turn.seat, turn, done: true }] : [first];
  });
  const pace = usePace(beats, hand, 450);
  const busy = pace.busy;
  const pile = state.pile.slice();
  let stock = state.stock;
  for (let i = beats.length - 1; i >= pace.shown; i--) {
    const { turn, done } = beats[i];
    if (done) pile.pop();
    else if (turn.took) pile.push(turn.took);
    else if (!turn.passed) stock++;
  }
  const last: Beat | undefined = beats[pace.shown - 1];
  const scored = busy ? null : state.scored;

  const active = table.active && !busy;
  const drawing = active && !scored && phase !== 'discard';
  const throwing = active && !scored && phase === 'discard';
  const barred = kept(state);
  useKeepFocus(active && `${seq}`);

  const mine = useMemo(() => layout(cards), [cards]);
  // The deadwood each discard would leave.
  const after = useMemo(() => {
    const out = new Map<PlayingCard, number>();
    if (throwing)
      for (const c of cards) if (c !== barred) out.set(c, deadwood(without(cards, c).map(idOf)));
    return out;
  }, [cards, throwing, barred]);
  let best: PlayingCard | null = null;
  for (const [c, n] of after) if (best === null || n < after.get(best)!) best = c;
  const pick = lifted ?? best;
  const left = pick ? (after.get(pick) ?? mine.points) : mine.points;
  const canKnock = throwing && left <= KNOCK;

  const group = new Map<PlayingCard, number>();
  mine.melds.forEach((m, i) => {
    for (const c of m) group.set(c, i);
  });
  const order = [...mine.melds.flat(), ...sortHand(mine.dead, { low: true, power: aceLow })];

  const draw = (from: 'stock' | 'pile') => send(() => move('draw', from));
  const toss = (c: PlayingCard) => send(() => move('discard', c));
  const end = () => {
    if (pick) send(() => move('knock', pick));
  };
  const skip = () => send(() => move('pass'));
  const canDraw = drawing && phase === 'draw';
  const canTake = drawing && !forced;
  useKeys((k, e) => {
    if (e.repeat) return;
    const key = k.toLowerCase();
    if (canDraw && key === 'd') draw('stock');
    else if (canTake && key === 't') draw('pile');
    else if (drawing && phase === 'offer' && key === 'p') skip();
    else if (canKnock && key === 'k') end();
    else return;
    return true;
  });

  const top = pile[pile.length - 1];
  const told = ({ turn: t, done }: Beat): ReactNode => {
    const who = table.name(t.seat);
    if (t.passed) return `${who} passed.`;
    if (!done || !t.card)
      return t.took ? (
        <>
          {who} took <CardChip card={t.took} />.
        </>
      ) : (
        `${who} drew a card.`
      );
    return t.took ? (
      <>
        {who} took <CardChip card={t.took} /> and discarded <CardChip card={t.card} />.
      </>
    ) : (
      <>
        {who} discarded <CardChip card={t.card} />.
      </>
    );
  };
  const news = last && last.seat !== me ? told(last) : null;

  let hint: ReactNode;
  if (error) hint = error;
  else if (busy) hint = news ?? `${table.name(pace.next ?? last?.seat ?? 0)} is playing…`;
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (scored) {
    if (result)
      hint = target
        ? `Final scores after ${hand + 1} hand${hand ? 's' : ''}.`
        : 'The hand is over.';
    else if (active) hint = `${table.say(state.dealer, 'go', 'goes')} first next hand.`;
    else hint = `Waiting for ${table.name(1 - (me ?? 0))}…`;
  } else if (!active) hint = news && !last.done ? news : table.waiting;
  else if (phase === 'offer')
    hint = (
      <>
        {news ?? 'Your turn.'} Take <CardChip card={top} /> or pass?
      </>
    );
  else if (drawing)
    hint = forced ? (
      'Both passed. Draw from the stock.'
    ) : news ? (
      <>{news} Draw a card.</>
    ) : (
      'Your turn. Draw a card.'
    );
  else if (lifted)
    hint = (
      <>
        Discarding <CardChip card={lifted} /> leaves {left} deadwood.
      </>
    );
  else if (canKnock) hint = left === 0 ? 'Every card is in a meld. Go gin!' : 'You can knock now.';
  else if (stock <= 2) hint = 'Last turn of the hand. Discard a card.';
  else hint = 'Choose a card to discard.';

  const shownScores = scores.map((p, i) =>
    busy && state.scored?.winner === i ? p - state.scored.points : p,
  );
  const draws = stock - 2;

  return (
    <Board accent="stone" className="gin">
      <Seats
        scores={target ? shownScores : undefined}
        turn={busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label={target ? 'Scores' : 'Players'}
      />
      {target > 0 && (
        <TableBar>
          <span>Hand {hand + 1}</span>
          <span>First to {target}</span>
        </TableBar>
      )}

      <CardTable className="gr-table">
        {scored ? (
          <Recap scored={scored} me={me ?? 0} />
        ) : (
          <Piles label="Piles">
            <Pile
              count={stock}
              label="Stock"
              note={canDraw ? <span className="gr-go">Draw</span> : `${stock} left`}
              onPick={() => draw('stock')}
              disabled={!canDraw}
              movable={false}
            />
            <Pile
              cards={pile}
              label="Discard pile"
              note={
                canTake ? (
                  <span className="gr-go">Take</span>
                ) : throwing && lifted ? (
                  <span className="gr-go">Discard</span>
                ) : (
                  'Discards'
                )
              }
              onPick={() => (throwing && lifted ? toss(lifted) : draw('pile'))}
              disabled={!(canTake || (throwing && lifted))}
              target={throwing && !!lifted}
              movable={false}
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

      {me !== null && !scored && (
        <>
          <div className="gr-bar">
            <span className="gr-count" data-ready={left <= KNOCK || undefined}>
              <b>{left}</b> deadwood
            </span>
            <span className="z-muted">
              {draws <= 6
                ? draws <= 0
                  ? 'Last turn'
                  : `${draws} draw${draws === 1 ? '' : 's'} left`
                : `Knock at ${KNOCK} or less`}
            </span>
          </div>
          <Hand
            cards={order}
            deal={hand}
            group={(c) => group.get(c) ?? 'dead'}
            confirm
            onPlay={throwing ? toss : undefined}
            onLift={(c) => {
              if (c) setError('');
              setLifted(c);
            }}
            playable={throwing ? (c) => c !== barred : undefined}
            mark={(c) => (throwing && c === drew ? 'just drawn' : undefined)}
            onRefuse={() => setError("You can't discard the card you just took.")}
          />
          {!result && (
            <Row className="gr-acts">
              {drawing && phase === 'offer' && (
                <>
                  <Button primary onClick={() => draw('pile')}>
                    Take card
                  </Button>
                  <Button onClick={skip}>Pass</Button>
                </>
              )}
              {canKnock && (
                <Button primary onClick={end}>
                  {left === 0 ? 'Gin!' : `Knock with ${left}`}
                </Button>
              )}
              {throwing && (
                <Button
                  primary={!canKnock}
                  disabled={!lifted}
                  onClick={() => lifted && toss(lifted)}
                >
                  Discard
                </Button>
              )}
            </Row>
          )}
        </>
      )}
    </Board>
  );
}
