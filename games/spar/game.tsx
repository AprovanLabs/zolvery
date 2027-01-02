import { useState } from 'react';
import {
  Board,
  Button,
  beats,
  CardChip,
  CardTable,
  defineGame,
  Hand,
  Heading,
  type PlayingCard,
  rankLabel,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  Steady,
  suitName,
  suitOf,
  TableBar,
  Trick,
  trickWinner,
  useDraft,
  useKeepFocus,
  useSend,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  firstLead,
  GOALS,
  HAND,
  legal,
  next,
  outcome,
  playCard,
  see,
  start,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Spar',
  description: 'Only the fifth trick counts, and winning it with a six pays triple.',
  seats: [2, 7],
  settings: {
    goal: {
      type: 'choice',
      label: 'Play to',
      options: [
        { value: 'three', label: '3 points' },
        { value: 'five', label: '5 points' },
        { value: 'ten', label: '10 points' },
      ],
      default: 'five',
    },
  },
  setup: ({ seats, settings, random }) => start(seats, GOALS[String(settings.goal)] ?? 5, random),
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

/** Five steps toward the one trick that counts, and what that trick pays. */
function Track({ done, now }: { done: number; now: number }) {
  const at = Math.min(HAND, (now < 0 ? done : now) + 1);
  return (
    <div className="sp-track">
      <ol aria-label={`Trick ${at} of ${HAND}`}>
        {Array.from({ length: HAND }, (_, i) => (
          <li
            key={i}
            aria-hidden="true"
            data-done={i < done || undefined}
            data-now={i === now || undefined}
            data-last={i === HAND - 1 || undefined}
          >
            {i + 1}
          </li>
        ))}
      </ol>
      <p
        role="img"
        aria-label="Winning the last trick pays 3 with a six, 2 with a seven, otherwise 1"
      >
        <span>
          <i>6</i>+3
        </span>
        <span>
          <i>7</i>+2
        </span>
        <span>
          <i>8–A</i>+1
        </span>
      </p>
    </div>
  );
}

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { hand, trick, done, over } = v;
  const last = done[done.length - 1];
  const shown = useTrick(trick, last, last ? `${hand}:${done.length}` : null, {
    rules: {},
    hold: over ? 1600 : 900,
  });
  const [aim, setAim] = useState<PlayingCard | null>(null);
  const [refused, setRefused] = useDraft('');
  const busy = shown.busy;
  const active = table.active && !busy;
  const canPlay = active && !over;
  const options = canPlay ? legal(v.cards, trick) : [];
  useKeepFocus(active && `${hand}.${done.length}.${over}`);

  const won = over ? v.history[v.history.length - 1] : null;
  const landed = won && (!busy || shown.taken) ? won : null;
  const recap = busy ? null : won;
  const scores = v.scores.map((n, i) => (won && !landed && won.seat === i ? n - won.points : n));
  const headline = won
    ? `${table.say(won.seat, 'win', 'wins')} ${pts(won.points)}${won.points > 1 ? ` with a ${rankLabel(won.card)}!` : ''}`
    : '';

  if (result && !busy) {
    const rows = v.history.slice(-10).map((h) => ({
      label: (
        <>
          <SeatTag seat={h.seat} />
          <CardChip card={h.card} />
        </>
      ),
      name: `${table.name(h.seat)} won ${pts(h.points)}`,
      value: `+${h.points}`,
      seat: h.seat,
    }));
    return (
      <Board accent="sand" className="spar">
        <Seats compact scores={scores} goal={v.goal} />
        {rows.length > 0 && (
          <CardTable label="Hands">
            <Heading kicker={v.history.length > 10 ? 'The last ten hands' : 'Winning cards'}>
              Who took each hand
            </Heading>
            <Scorecard className="sp-scores" rows={rows} />
          </CardTable>
        )}
        <Status done>
          {result.forfeit !== undefined
            ? 'The game ended early.'
            : `First to ${v.goal} points wins.`}
        </Status>
      </Board>
    );
  }

  const count = shown.held ? done.length - 1 : done.length;
  const final = count === HAND - 1;
  const best = trickWinner(trick);
  const led = trick.length ? suitOf(trick[0].card) : null;
  const aimed = aim && options.includes(aim) ? aim : null;
  const news = last ? `${table.name(last.winner)} took it.` : '';
  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (busy) {
    if (!shown.taken) hint = shown.waiting;
    else if (won) {
      hint = won.points > 1 ? headline : `${headline}.`;
      if (me !== null && !table.shared) tone = won.seat === me ? 'good' : 'bad';
    } else hint = `${table.name(shown.taken.winner)} took the trick.`;
  } else if (refused) hint = refused;
  else if (recap)
    hint = active
      ? `${table.say(firstLead(v), 'lead', 'leads')} next hand.`
      : 'Waiting for the others…';
  else if (!canPlay) hint = table.waiting;
  else if (final) hint = 'Last trick. Turn your card over.';
  else if (aimed && count === HAND - 2) {
    const kept = v.cards.find((c) => c !== aimed)!;
    const takes = best && led && trick.length === v.scores.length - 1;
    const keep = `keep the ${rankLabel(kept)} for the last trick`;
    if (takes)
      hint = `${beats(aimed, best.card, led) ? 'Win the lead' : 'Give up the lead'} and ${keep}.`;
    else hint = `You ${keep}.`;
  } else if (!led)
    hint = done.length ? `${news} Your lead.` : 'Your lead. Only the fifth trick counts.';
  else
    hint =
      suitOf(options[0]) === led
        ? `Follow ${suitName(led)}.`
        : `No ${suitName(led)}. Play any card.`;

  return (
    <Board accent="sand" className="spar">
      <Seats compact scores={scores} goal={v.goal} turn={recap ? [recap.seat] : shown.lit} />
      <TableBar>
        <span>Hand {hand + 1}</span>
        <span>{final && !recap ? 'This trick counts!' : 'Only trick 5 counts'}</span>
      </TableBar>
      <Track done={shown.taken && busy ? count + 1 : count} now={busy || over ? -1 : count} />
      <CardTable steady>
        <Trick
          {...shown.trick}
          past={!recap && shown.trick.past}
          sweep={!over && shown.trick.sweep}
        />
      </CardTable>
      <Status error={!!refused && !busy} tone={tone} turn={!tone && canPlay && me}>
        {hint}
      </Status>
      {(me !== null || recap) && (
        <Steady>
          {recap ? (
            <>
              <Heading>{headline}</Heading>
              {active && (
                <Button primary onClick={() => send(() => move('next'))}>
                  Deal hand {hand + 2}
                </Button>
              )}
            </>
          ) : (
            <Hand
              cards={v.cards}
              deal={hand}
              holds={HAND}
              group={suitOf}
              onAim={setAim}
              onRefuse={() => led && setRefused(`Follow suit with ${suitName(led)}.`)}
              onPlay={
                canPlay
                  ? (c) => {
                      setAim(null);
                      send(() => move('play', c));
                    }
                  : undefined
              }
              playable={canPlay ? (c) => options.includes(c) : undefined}
            />
          )}
        </Steady>
      )}
    </Board>
  );
}
