import type { ReactNode } from 'react';
import {
  Badge,
  Board,
  Button,
  CardChip,
  CardTable,
  countOf,
  type DrawFrom,
  type DrawPlay,
  defineGame,
  Hand,
  Heading,
  Pile,
  Piles,
  type PlayingCard,
  Reference,
  Row,
  Scorecard,
  Seats,
  SeatTag,
  Spread,
  Status,
  seatOrder,
  TableBar,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  usePick,
  useRecap,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { decide } from './bot';
import {
  choose,
  HAND,
  LIMITS,
  outcome,
  PENALTY,
  play,
  ROUNDS,
  type Round,
  see,
  show,
  sorted,
  start,
  type Throw,
  throwable,
  total,
  turns,
  worth,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Dhumbal',
  description: 'Throw away sets and runs, then show your hand before anyone gets lower.',
  seats: [2, 5],
  settings: {
    rounds: {
      type: 'choice',
      label: 'Rounds',
      options: ROUNDS.map((n) => ({ value: String(n), label: `${n} rounds` })),
      default: '5',
    },
    limit: {
      type: 'choice',
      label: 'Show at',
      description: 'The most points you may hold when you show. Higher limits play faster.',
      options: LIMITS.map((n) => ({ value: String(n), label: `${n} or fewer` })),
      default: '7',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, Number(settings.rounds) || 5, Number(settings.limit) || 7, random),
  turn: (s) => s.turn,
  moves: {
    play(s, args: Throw, { random }) {
      play(s, args, random);
    },
    show(s, _, { random }) {
      show(s, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    const m = decide(v, seat, strength, random);
    return m === 'show' ? ['show'] : ['play', m];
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

const caught = (r: Round) => r.caller !== null && !r.winners.includes(r.caller);
const cardsText = (n: number) => countOf(n, 'card');

function Recap({ round }: { round: Round }) {
  const table = useTable();
  const { caller, winners, hands, points } = round;
  const held = hands.map(total);
  let kicker: string;
  let title: string;
  if (caller === null) {
    kicker = 'Nobody showed in time';
    title =
      winners.length > 1
        ? 'Tied for lowest'
        : `${table.say(winners[0], 'have', 'has')} the lowest hand`;
  } else if (caught(round)) {
    kicker = `${table.name(caller)} showed with ${held[caller]}`;
    title =
      winners.length > 1
        ? 'Caught!'
        : `${table.say(winners[0], 'undercut', 'undercuts')} with ${held[winners[0]]}`;
  } else {
    kicker = `Showed with ${held[caller]}`;
    title = `${table.say(caller, 'win', 'wins')} the round`;
  }
  return (
    <div className="dh-recap">
      <Heading kicker={kicker}>{title}</Heading>
      <ul aria-label="Hands shown">
        {seatOrder(hands.length, table.bottom).map((i) => (
          <li key={i} data-won={winners.includes(i) || undefined}>
            <SeatTag seat={i} />
            <Spread cards={sorted(hands[i])} label={`${table.whose(i)} cards`} />
            <span className="dh-got">
              <b>{points[i] ? `+${points[i]}` : '0'}</b>
              <small>
                {i === caller ? (caught(round) ? 'penalty' : 'showed') : `held ${held[i]}`}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const chips = (cards: readonly PlayingCard[]) =>
  cards.map((c, i) => (
    <span key={c}>
      {i > 0 && ' '}
      <CardChip card={c} />
    </span>
  ));

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const done = v.rounds.length;
  const recap = useRecap(done, {
    label: (at) => (at + 1 < done ? 'Next round' : `Start round ${done + 1}`),
  });
  const finished = done >= v.length;
  const at = finished ? done - 1 : recap.at;
  const past = at === null ? null : v.rounds[at];
  useSound(done, (was, now) => {
    if (now <= was || now >= v.length) return null;
    const r = v.rounds[now - 1];
    return me !== null && r.winners.includes(me) ? 'good' : 'bad';
  });

  const pace = usePace(v.plays, done, 600);
  const busy = pace.busy && !past;
  const seen = v.plays.slice(0, pace.shown);
  const last: DrawPlay | undefined = seen[seen.length - 1];
  const behind = v.plays.slice(pace.shown);
  const counts = v.counts.slice();
  let stock = v.stock;
  for (const p of behind) {
    counts[p.seat] += p.discarded.length - p.drew - (p.took ? 1 : 0);
    stock += p.drew;
  }
  const offers = behind.length
    ? last
      ? last.discarded
      : behind[0].took
        ? [behind[0].took]
        : []
    : turns.offers(v);

  const active = table.active && !busy && !past;
  const cards = sorted(v.cards);
  const held = total(cards);
  const pick = usePick(cards, HAND, done);
  const picked = pick.picked;
  const ready = active && throwable(picked);
  const canShow = active && held <= v.limit;
  useKeepFocus(past ? `recap${at}` : active && `${done}.${v.plays.length}`);

  const press = (c: PlayingCard) => {
    setError('');
    pick.set(choose(cards, picked, c));
  };
  const take = (from: DrawFrom, thrown = picked) => {
    if (!active) return;
    if (!thrown.length) return setError('Choose cards to throw first.');
    if (!throwable(thrown)) return setError('A run needs three cards in a row.');
    send(() => move('play', { cards: thrown, from }));
  };
  const call = () => {
    if (canShow) send(() => move('show'));
  };
  useKeys((k, e) => {
    if (e.repeat) return;
    const key = k.toLowerCase();
    if (past && !finished && key === 'n') recap.next();
    else if (key === 'd' && ready) take('stock');
    else if (key === 's' && canShow) call();
    else if (key === 'escape' && picked.length) pick.clear();
    else return;
    return true;
  });

  const told = (p: DrawPlay): ReactNode => (
    <>
      {table.name(p.seat)} threw {chips(p.discarded)}
      {p.took ? (
        <>
          {' '}
          and took <CardChip card={p.took} />.
        </>
      ) : (
        '.'
      )}
    </>
  );

  let hint: ReactNode;
  if (error) hint = error;
  else if (busy)
    hint =
      last && last.seat !== me
        ? told(last)
        : `${table.name(pace.next ?? last?.seat ?? 0)} is playing…`;
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (past)
    hint = finished
      ? `Lowest score after ${v.length} rounds wins.`
      : caught(past)
        ? `A tie or a lower hand costs the caller ${PENALTY}.`
        : `${table.say((at! + 1) % v.scores.length, 'go', 'goes')} first next round.`;
  else if (!active) hint = last && last.seat !== me ? told(last) : table.waiting;
  else if (picked.length && !ready) hint = 'Add a third card to finish the run.';
  else if (ready)
    hint = `Throwing ${countOf(total(picked))}. Draw from the deck${offers.length ? ' or take a discard' : ''}.`;
  else if (canShow) hint = `You hold ${countOf(held)}. Show now or keep playing.`;
  else if (last && last.seat !== me) hint = told(last);
  else hint = `${table.turnOf(me!)} Choose cards to throw.`;

  const scores = past
    ? v.scores.map((_, i) => v.rounds.slice(0, at! + 1).reduce((n, r) => n + r.points[i], 0))
    : v.scores;
  const after = held - total(picked);

  return (
    <Board accent="clay" width={560} className="dhumbal">
      <Seats
        compact
        scores={scores}
        notes={(past ? past.hands.map((h) => h.length) : counts).map(cardsText)}
        turn={past ? past.winners : busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label="Scores"
      />
      <TableBar>
        <span>
          Round {(at ?? done) + 1} of {v.length}
        </span>
        <span>Show at {v.limit} or fewer</span>
      </TableBar>

      <CardTable className="dh-table">
        {past ? (
          <Recap round={past} />
        ) : (
          <div className="dh-felt" data-n={offers.length}>
            <div className="dh-side" data-drop="stock">
              <span className="dh-who">Deck</span>
              <Pile
                count={stock}
                label="Deck"
                note={
                  ready ? <Badge tone="accent">Draw</Badge> : stock ? `${stock} left` : 'Reshuffle'
                }
                onPick={() => take('stock')}
                disabled={!active}
                movable={false}
              />
            </div>
            <div className="dh-side dh-thrown">
              <span className="dh-who">
                {last ? <SeatTag seat={last.seat}>threw</SeatTag> : 'Discard'}
              </span>
              <Piles label="Discards" className="dh-offers">
                {offers.map((c) => (
                  <div key={c} data-drop={c}>
                    <Pile
                      cards={[c]}
                      label="Take"
                      note={ready ? <Badge tone="accent">Take</Badge> : countOf(worth(c), 'pt')}
                      onPick={() => take(c)}
                      disabled={!active}
                      movable={false}
                    />
                  </div>
                ))}
              </Piles>
            </div>
          </div>
        )}
      </CardTable>

      <Status error={!!error} turn={active && me} done={!!result && !busy}>
        {hint}
      </Status>

      {past && !finished && (
        <Button primary onClick={recap.next}>
          {at! + 1 < done ? 'Next round' : `Start round ${done + 1}`}
        </Button>
      )}
      {past && finished && (
        <Scorecard
          className="dh-sheet"
          columns={v.scores.map((_, i) => table.name(i))}
          rows={[
            ...v.rounds.map((r, k) => ({ label: `Round ${k + 1}`, value: r.points })),
            { label: 'Total', value: v.scores, total: true },
          ]}
        />
      )}

      {me !== null && !past && (
        <>
          <div className="dh-held">
            <span>In hand</span>
            <b data-low={held <= v.limit || undefined}>{held}</b>
            <small>
              {ready
                ? `→ ${after} + 1 card`
                : held <= v.limit
                  ? 'Low enough to show'
                  : `${held - v.limit} over`}
            </small>
          </div>
          <Hand
            cards={cards}
            deal={done}
            holds={HAND}
            {...pick.hand}
            onPlay={result ? undefined : press}
            mark={(c) => (v.drawn.includes(c) ? 'just drawn' : undefined)}
            drop={
              active
                ? {
                    onDrop: (c, to) => take(to as DrawFrom, pick.has(c) ? picked : [c]),
                    accepts: (c) => !pick.has(c) || ready,
                  }
                : undefined
            }
          />
          {!result && (
            <Row className="dh-acts" columns={2}>
              <Button primary={canShow && !ready} disabled={!canShow} onClick={call}>
                Show
              </Button>
              <Button primary={ready || !canShow} disabled={!ready} onClick={() => take('stock')}>
                Throw and draw
              </Button>
            </Row>
          )}
        </>
      )}

      {!finished && !past && (
        <Reference title="Card values">
          <Scorecard
            rows={[
              { label: 'Jacks', value: 0 },
              { label: 'Aces', value: 1 },
              { label: '2 to 10', value: 'Face value' },
              { label: 'Queens and kings', value: 10 },
              { label: 'Throw together', value: 'Pairs, sets, runs' },
              { label: 'Runs', value: '3+ in one suit, ace low' },
              { label: 'Showing too soon', value: `+${PENALTY}` },
            ]}
          />
        </Reference>
      )}
    </Board>
  );
}
