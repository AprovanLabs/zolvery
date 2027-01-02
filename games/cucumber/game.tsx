import { useState } from 'react';
import {
  Board,
  Button,
  CardChip,
  CardTable,
  defineGame,
  Hand,
  Heading,
  judgeTrick,
  type PlayingCard,
  rankLabel,
  rankValue,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  Steady,
  TableBar,
  Trick,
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
  HAND,
  LENGTHS,
  legal,
  next,
  outcome,
  playCard,
  RULES,
  see,
  start,
  top,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Cucumber',
  description: 'Beat the highest card or give up your lowest, and stay out of the last trick.',
  seats: [2, 7],
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'three', label: '3 rounds' },
        { value: 'five', label: '5 rounds' },
        { value: 'eight', label: '8 rounds' },
      ],
      default: 'five',
    },
    bonus: {
      type: 'toggle',
      label: 'Matching bonus',
      description: 'Matching the losing card on the last trick takes its value off your score.',
      default: false,
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, LENGTHS[String(settings.length)] ?? 5, settings.bonus === true, random),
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

/** Seven steps toward the one trick that counts. */
function Track({ done, now }: { done: number; now: number }) {
  const at = Math.min(HAND, (now < 0 ? done : now) + 1);
  return (
    <ol className="cu-track" aria-label={`Trick ${at} of ${HAND}. Only the last one counts.`}>
      {Array.from({ length: HAND }, (_, i) => (
        <li
          key={i}
          aria-hidden="true"
          data-done={i < done || undefined}
          data-now={i === now || undefined}
          data-last={i === HAND - 1 || undefined}
        >
          {i === HAND - 1 ? 'Last trick' : i + 1}
        </li>
      ))}
    </ol>
  );
}

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { round, trick, done, over } = v;
  const last = done[done.length - 1];
  const shown = useTrick(trick, last, last ? `${round}:${done.length}` : null, {
    rules: RULES,
    hold: over ? 1600 : 900,
  });
  const [aim, setAim] = useState<PlayingCard | null>(null);
  const [refused, setRefused] = useDraft('');
  const busy = shown.busy;
  const active = table.active && !busy;
  const canPlay = active && !over;
  const options = canPlay ? legal(v.cards, trick) : [];
  useKeepFocus(active && `${round}.${done.length}.${over}`);

  const caught = over ? v.history[v.history.length - 1] : null;
  const landed = caught && (!busy || shown.taken) ? caught : null;
  const recap = busy ? null : caught;
  const scores = caught && !landed ? v.scores.map((n, i) => n - caught.change[i]) : v.scores;
  const penalty = caught
    ? `${table.say(caught.seat, 'take', 'takes')} ${pts(caught.change[caught.seat])}`
    : '';

  if (result && !busy) {
    const rows = v.history.map((h, i) => ({
      label: (
        <>
          <span className="cu-round">Round {i + 1}</span>
          <SeatTag seat={h.seat} />
          <CardChip card={h.card} />
        </>
      ),
      name: `Round ${i + 1}: ${table.name(h.seat)} took ${pts(h.change[h.seat])}`,
      value: `+${h.change[h.seat]}`,
      seat: h.seat,
    }));
    return (
      <Board accent="leaf" className="cucumber">
        <Seats compact scores={scores} />
        {rows.length > 0 && (
          <CardTable label="Rounds">
            <Heading kicker="Penalty points">Who got caught</Heading>
            <Scorecard className="cu-scores" rows={rows} />
          </CardTable>
        )}
        <Status done>
          {result.forfeit !== undefined ? 'The game ended early.' : 'Fewest penalty points wins.'}
        </Status>
      </Board>
    );
  }

  const count = shown.held ? done.length - 1 : done.length;
  const final = count === HAND - 1;
  const high = top(trick);
  const best = judgeTrick(trick, RULES);
  const aimed = aim && options.includes(aim) ? aim : null;
  const news = last ? `${table.name(last.winner)} took it.` : '';
  const spared = caught ? caught.change.findIndex((c) => c < 0) : -1;
  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (landed && me !== null && !table.shared) tone = landed.seat === me ? 'bad' : 'good';
  if (busy) {
    if (!shown.taken) hint = shown.waiting;
    else hint = caught ? `${penalty}.` : `${table.name(shown.taken.winner)} took the trick.`;
  } else if (refused) hint = refused;
  else if (recap) {
    tone = undefined;
    hint = !active
      ? 'Waiting for the others…'
      : spared >= 0
        ? `${table.say(spared, 'matched it and drop', 'matched it and drops')} ${pts(-recap.change[spared])}.`
        : `${table.say((round + 1) % v.scores.length, 'lead', 'leads')} next round.`;
  } else if (!canPlay) hint = table.waiting;
  else if (final) hint = 'Last trick. Turn your card over.';
  else if (aimed && !high)
    hint = `Others must play ${rankLabel(aimed)} or higher, or their lowest.`;
  else if (aimed)
    hint =
      rankValue(aimed) >= high
        ? trick.length === v.scores.length - 1
          ? 'This takes the trick.'
          : 'This takes the lead for now.'
        : 'You duck and give up your lowest card.';
  else if (!best)
    hint = done.length ? `${news} Your lead.` : 'Your lead. Save a low card for the end.';
  else if (options.every((c) => rankValue(c) < high))
    hint = `Nothing beats the ${rankLabel(best.card)}. Give up your lowest.`;
  else if (rankValue(v.cards[0]) >= high) hint = 'Play any card.';
  else hint = `Match or beat the ${rankLabel(best.card)}, or play your lowest.`;

  return (
    <Board accent="leaf" className="cucumber">
      <Seats compact scores={scores} turn={recap ? [recap.seat] : shown.lit} />
      <TableBar>
        <span>
          Round {round + 1} of {v.length}
        </span>
        <span>Fewest points wins</span>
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
              <Heading>{penalty}</Heading>
              {active && (
                <Button primary onClick={() => send(() => move('next'))}>
                  Deal round {round + 2}
                </Button>
              )}
            </>
          ) : (
            <Hand
              cards={v.cards}
              deal={round}
              holds={HAND}
              onAim={setAim}
              onRefuse={() =>
                best && setRefused(`Play ${rankLabel(best.card)} or higher, or your lowest card.`)
              }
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
