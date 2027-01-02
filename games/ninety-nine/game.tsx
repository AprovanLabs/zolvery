import type { ReactNode } from 'react';
import {
  Badge,
  Board,
  Button,
  CardChip,
  CardTable,
  Choice,
  type DrawPlay,
  defineGame,
  Hand,
  Meter,
  Pile,
  type PlayingCard,
  Reference,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  TableBar,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useRecap,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { decide } from './bot';
import {
  effect,
  escapes,
  HAND,
  type Note,
  outcome,
  type Play,
  play,
  ROUNDS,
  see,
  sorted,
  start,
  TOP,
  totals,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Ninety-Nine',
  description: 'Add cards to a shared total and save an escape so someone else goes over 99.',
  seats: [2, 6],
  settings: {
    rounds: {
      type: 'choice',
      label: 'Rounds',
      options: ROUNDS.map((n) => ({ value: String(n), label: `${n} rounds` })),
      default: '5',
    },
  },
  setup: ({ seats, settings, random }) => start(seats, Number(settings.rounds) || 5, random),
  turn: (s) => s.turn,
  moves: {
    play(s, args: Play, { random }) {
      play(s, args, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => ['play', decide(v, seat, strength, random)],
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

const GUIDE = [
  { label: 'Ace', value: '+1 or +11' },
  { label: 'Four', value: 'Reverse, adds 0' },
  { label: 'Nine', value: 'Pass, adds 0' },
  { label: 'Ten', value: '+10 or −10' },
  { label: 'Jack, queen', value: '+10' },
  { label: 'King', value: 'Jumps to 99' },
  { label: 'Other cards', value: 'Add their number' },
];

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const [error, setError] = useDraft('');
  const [held, setHeld] = useDraft<PlayingCard | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const seats = v.scores.length;
  const done = v.rounds.length;
  const recap = useRecap(done, {
    label: (at) => (at + 1 < done ? 'Next round' : `Start round ${done + 1}`),
  });
  const finished = done >= v.length;
  const at = finished ? done - 1 : recap.at;
  const past = at === null ? null : v.rounds[at];
  useSound(done, (was, now) =>
    now <= was || now >= v.length ? null : v.rounds[now - 1].loser === me ? 'bad' : 'good',
  );

  const pace = usePace(v.plays, done, 650);
  const busy = pace.busy && !past;
  const seen = v.plays.slice(0, pace.shown);
  const last: DrawPlay<PlayingCard, Note> | undefined = seen[seen.length - 1];
  const before = seen[seen.length - 2]?.note?.total ?? 0;
  const total = past ? past.total : (last?.note?.total ?? 0);
  const dir = last?.note?.dir ?? 1;
  const pile = past ? past.pile : seen.slice(-3).map((p) => p.discarded[0]);
  const by = past ? past.by : last?.seat;
  const stock = Math.min(52, v.stock + v.plays.slice(pace.shown).reduce((n, p) => n + p.drew, 0));

  const active = table.active && !busy && !past;
  useKeepFocus(past ? `recap${at}` : active && `${done}.${v.plays.length}`);
  const cards = sorted(past ? past.hands[past.loser] : v.cards);

  const go = (card: PlayingCard, to: number) => send(() => move('play', { card, to }));
  const press = (card: PlayingCard) => {
    setError('');
    const open = totals(card, v.total);
    if (open.length === 1) go(card, open[0]);
    else setHeld(held === card ? null : card);
  };
  const choices = active && held ? totals(held, v.total) : [];
  useKeys((k, e) => {
    if (e.repeat) return;
    const key = k.toLowerCase();
    if (past && !finished && key === 'n') recap.next();
    else if (held && key === 'escape') setHeld(null);
    else if (held && (key === '1' || key === '2') && choices.length)
      go(held, choices[Number(key) - 1]);
    else return;
    return true;
  });

  const told = (p: DrawPlay<PlayingCard, Note>): ReactNode => {
    const c = p.discarded[0];
    const who = table.name(p.seat);
    const what =
      c[0] === '4' && seats > 2
        ? 'and reversed play.'
        : c[0] === '4' || c[0] === '9'
          ? `and passed at ${total}.`
          : c[0] === 'K' && before < TOP
            ? 'and jumped to 99.'
            : `for ${total}.`;
    return (
      <>
        {who} played <CardChip card={c} /> {what}
      </>
    );
  };

  let hint: ReactNode;
  if (error) hint = error;
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (past)
    hint = past.hands[past.loser].length
      ? `${table.say(past.loser, 'have', 'has')} nothing to play at ${past.total}.`
      : `${table.say(past.loser, 'are', 'is')} out of cards.`;
  else if (busy) hint = last ? told(last) : `${table.name(pace.next ?? 0)} is playing…`;
  else if (!active) hint = last ? told(last) : table.waiting;
  else if (held) hint = 'Choose how much to count. Tap the card again to keep it.';
  else if (last && last.seat !== me) hint = told(last);
  else hint = `${table.turnOf(me!)} Play a card.`;

  const scores = past
    ? v.scores.map((_, i) => v.rounds.slice(0, at! + 1).filter((r) => r.loser !== i).length)
    : v.scores;
  const upTo = (at ?? done) + 1;
  const hot = total >= 90;

  return (
    <Board accent="sea" width={540} className="nn">
      <Seats
        compact
        scores={scores}
        notes={
          past
            ? scores.map((_, i) => (i === past.loser ? 'Out' : '+1'))
            : seats > 2
              ? scores.map((_, i) => (i === (v.turn + dir + seats) % seats ? 'Next' : '\u00a0'))
              : undefined
        }
        turn={past ? [past.loser] : busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label="Scores"
      />
      <TableBar>
        <span>
          Round {upTo} of {v.length}
        </span>
        <span>
          {seats > 2 && !past ? (dir === 1 ? 'Direction →' : 'Direction ←') : 'Stay at 99 or under'}
        </span>
      </TableBar>

      <CardTable className="nn-table">
        <div className="nn-felt">
          {!past && <Pile count={stock} label="Deck" note={`${stock} left`} />}
          <div
            role="img"
            className="nn-total"
            aria-label={`Running total ${total}`}
            data-hot={hot || undefined}
          >
            <small>Total</small>
            <b key={`${upTo}.${total}`}>{total}</b>
            <span>{total === TOP ? 'At the limit' : `${TOP - total} to go`}</span>
          </div>
          <Pile
            cards={pile}
            label="Played cards"
            note={by === undefined ? 'Empty' : <SeatTag seat={by} />}
          />
        </div>
        <Meter label="Total" value={total} max={TOP} bar hideLabel tone={hot ? 'bad' : 'accent'} />
      </CardTable>

      <Status error={!!error} turn={active && me} done={!!result && !busy}>
        {hint}
      </Status>

      {(me !== null || past) && (
        <div className="nn-hand">
          <Hand
            cards={cards}
            deal={past ? `r${at}` : done}
            holds={HAND}
            layout="row"
            className="nn-cards"
            label={past ? `${table.whose(past.loser)} cards` : 'Your hand'}
            onPlay={active ? press : undefined}
            playable={active ? (c) => totals(c, v.total).length > 0 : undefined}
            selected={held ? (c) => c === held : undefined}
            onRefuse={() => setError(`That card would take the total over ${TOP}.`)}
            empty="No cards left"
          />
          <div className="nn-effects" aria-hidden="true">
            {cards.map((c) => (
              <span key={c}>
                <Badge tone={totals(c, total).length ? (escapes(c) ? 'accent' : undefined) : 'bad'}>
                  {effect(c, total, seats)}
                </Badge>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="nn-acts">
        {past && !finished && (
          <Button primary onClick={recap.next}>
            {at! + 1 < done ? 'Next round' : `Start round ${done + 1}`}
          </Button>
        )}
        {held && choices.length > 1 && (
          <Choice
            label="Count it as"
            value={null}
            options={choices.map((to) => ({
              value: to,
              label: `${to < total ? '−' : '+'}${Math.abs(to - total)} → ${to}`,
            }))}
            onChange={(to) => go(held, to)}
          />
        )}
        {finished && <span className="nn-final">Final scores after {v.length} rounds.</span>}
        {!past && !held && me !== null && (
          <span className="nn-final">
            {active ? 'Tap a card to play it.' : 'Each round you survive is worth 1 point.'}
          </span>
        )}
      </div>

      {!finished && (
        <Reference title="Special cards">
          <Scorecard rows={GUIDE} />
        </Reference>
      )}
    </Board>
  );
}
