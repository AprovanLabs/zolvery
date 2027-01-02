import { useState } from 'react';
import {
  Board,
  Button,
  CardTable,
  Controls,
  defineGame,
  Hand,
  Heading,
  judgeTrick,
  type PlayingCard,
  rankLabel,
  Scorecard,
  Seats,
  SIDE_WINS,
  Status,
  Steady,
  seatColor,
  TEAM_NAMES,
  Trick,
  teamOf,
  useDraft,
  useKeepFocus,
  useSend,
  useSound,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  deciding,
  GOALS,
  HAND,
  legal,
  matches,
  next,
  outcome,
  playCard,
  pot,
  RULES,
  type Scored,
  see,
  start,
  stop,
  toPlay,
  worth,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Sedma',
  description:
    'Win tricks with a matching rank or a seven, and keep the fight going for aces and tens.',
  seats: [2, 4],
  teams: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'one', label: '1 hand' },
        { value: 'three', label: 'To 3 points' },
        { value: 'five', label: 'To 5 points' },
        { value: 'ten', label: 'To 10 points' },
      ],
      default: 'three',
    },
  },
  setup: ({ seats, settings, random }) => start(seats, GOALS[String(settings.goal)] ?? 3, random),
  turn: acting,
  moves: {
    play(s, card: PlayingCard, { seat }) {
      playCard(s, seat, card);
    },
    stop(s, _, { seat }) {
      stop(s, seat);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.over) return ['next'];
    const card = choose(v, seat, strength, random);
    return card ? ['play', card] : ['stop'];
  },
  boards: { wins: SIDE_WINS },
});

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const a = (card: PlayingCard) => {
  const r = rankLabel(card);
  return `${r === 'A' || r === '8' ? 'an' : 'a'} ${r}`;
};
const kind = (card: PlayingCard) => (card[0] === '7' ? 'wild' : worth(card) ? 'points' : 'plain');
const feat = (h: Scored) =>
  h.points === 3 ? 'Every trick' : h.points === 2 ? 'All 90 card points' : '';

/** The race for the 90 card points of a hand. */
function Race({
  taken,
  us,
  names,
  counts,
}: {
  taken: number[];
  us: number;
  names: string[];
  counts: boolean;
}) {
  const them = 1 - us;
  const side = (s: number) => ({
    style: { background: seatColor(s), width: `${(taken[s] / 90) * 100}%` },
  });
  return (
    <div
      className="sd-race"
      role="img"
      aria-label={`Card points: ${names[us]} ${taken[us]}, ${names[them]} ${taken[them]}. 50 wins the hand.`}
    >
      {counts && (
        <span className="sd-count">
          <i style={{ background: seatColor(us) }} />
          {names[us]} <b>{taken[us]}</b>
        </span>
      )}
      <span className="sd-bar">
        <i {...side(us)} />
        <i {...side(them)} />
      </span>
      {counts && (
        <span className="sd-count">
          <b>{taken[them]}</b> {names[them]}
          <i style={{ background: seatColor(them) }} />
        </span>
      )}
    </div>
  );
}

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { hand, trick, done, over, seats } = v;
  const last = done[done.length - 1];
  const shown = useTrick(trick, last, last ? `${hand}:${done.length}` : null, {
    rules: RULES,
    hold: over ? 1600 : 1000,
  });
  const [aim, setAim] = useState<PlayingCard | null>(null);
  const [refused, setRefused] = useDraft('');
  const busy = shown.busy;
  const active = table.active && !busy;
  const canPlay = active && !over;
  const options = canPlay ? legal(v.cards, v) : [];
  const choosing = canPlay && deciding(v);
  useKeepFocus(active && `${hand}.${done.length}.${trick.length}.${over}`);
  useSound(trick.length, (was, now) => now > seats && was <= seats && 'knock');

  const pairs = seats === 4;
  const us = teamOf(table.bottom);
  const alone = me !== null && !table.shared;
  const sides = pairs ? [0, 1, 0, 1] : undefined;
  const names = [0, 1].map((s) =>
    alone
      ? pairs
        ? s === us
          ? 'Us'
          : 'Them'
        : s === us
          ? 'You'
          : 'Them'
      : pairs
        ? TEAM_NAMES[s]
        : table.name(s),
  );
  const wins = (s: number, plain: string, third: string) =>
    !pairs
      ? table.say(s, plain, third)
      : alone
        ? `${s === us ? 'Your team' : 'The other team'} ${third}`
        : `${names[s]} ${third}`;

  const scored = over ? v.history[v.history.length - 1] : null;
  const landed = scored && (!busy || shown.taken) ? scored : null;
  const recap = busy ? null : scored;
  const scores = v.scores.map((n, i) =>
    scored && !landed && scored.side === i ? n - scored.points : n,
  );
  const taken = v.taken.slice();
  if (shown.held && !shown.taken) taken[teamOf(shown.held.winner)] -= shown.held.points;
  const headline = !scored
    ? ''
    : `${wins(scored.side, 'win', 'wins')} ${v.goal > 1 ? pts(scored.points) : 'the hand'}`;
  const board = (turn?: readonly number[]) => (
    <Seats
      compact
      sides={sides}
      scores={v.goal > 1 ? scores : taken}
      goal={v.goal > 1 ? v.goal : undefined}
      turn={turn}
      label={pairs ? 'Team scores' : undefined}
    />
  );

  if (result && !busy) {
    const order = [us, 1 - us];
    const rows = v.history.slice(-8).map((h, i) => {
      const n = v.history.length - Math.min(8, v.history.length) + i + 1;
      return {
        label: (
          <>
            <span className="sd-hand">Hand {n}</span>
            <span className="sd-note">{feat(h)}</span>
          </>
        ),
        name: `Hand ${n}: ${wins(h.side, 'won', 'won')} ${h.taken[h.side]} to ${h.taken[1 - h.side]}`,
        value: order.map((s) =>
          s === h.side && v.goal > 1 ? `${h.taken[s]} (+${h.points})` : h.taken[s],
        ),
        seat: h.side,
      };
    });
    return (
      <Board accent="sea" className="sedma">
        {board()}
        {rows.length > 0 && (
          <CardTable label="Hands">
            <Heading kicker="Card points each hand">How it went</Heading>
            <Scorecard className="sd-scores" columns={order.map((s) => names[s])} rows={rows} />
          </CardTable>
        )}
        <Status done>
          {result.forfeit !== undefined
            ? 'The game ended early.'
            : v.goal === 1
              ? 'Most card points wins.'
              : `First to ${v.goal} points wins.`}
        </Status>
      </Board>
    );
  }

  const onTable = shown.trick.plays;
  const led = onTable[0]?.card;
  const best = judgeTrick(trick, RULES);
  const ours = !!best && teamOf(best.seat) === us;
  const aimed = aim && options.includes(aim) ? aim : null;
  const final = !v.stock && (over ? !!shown.held : v.left[v.leader] === (trick.length ? 0 : 1));
  const told = (t: { winner: number; points: number }) =>
    `${table.name(t.winner)} took ${t.points ? `${t.points}` : 'it'}.`;
  const beaters = led ? (led[0] === '7' ? 'a 7' : `${a(led)} or a 7`) : '';

  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (busy) {
    if (!shown.taken) hint = shown.waiting;
    else if (scored) {
      hint = `${headline}.`;
      if (alone) tone = scored.side === us ? 'good' : 'bad';
    } else {
      const t = shown.taken;
      hint = t.points
        ? `${table.name(t.winner)} took ${t.points} points.`
        : `${table.name(t.winner)} took the trick.`;
      if (alone && t.points) tone = teamOf(t.winner) === us ? 'good' : 'bad';
    }
  } else if (refused) hint = refused;
  else if (recap)
    hint = active
      ? `${recap.taken[us]} to ${recap.taken[1 - us]} in card points.`
      : 'Waiting for the others…';
  else if (!canPlay) hint = deciding(v) ? `${table.name(toPlay(v))} is deciding…` : table.waiting;
  else if (!led || !best)
    hint = aimed
      ? aimed[0] === '7'
        ? 'Only another 7 can beat a 7.'
        : `Only ${a(aimed)} or a 7 can beat this.`
      : final
        ? 'Last trick. It pays 10 extra.'
        : last
          ? `${told(last)} Your lead.`
          : 'Your lead. Aces and tens are worth 10.';
  else if (choosing)
    hint = aimed
      ? 'Everyone plays another card.'
      : ours
        ? `Take it, or keep going with ${beaters}.`
        : `Fight back with ${beaters}, or let it go.`;
  else if (aimed) {
    if (matches(aimed, led))
      hint = ours ? 'Your partner already has it.' : 'This takes the trick for now.';
    else if (worth(aimed)) hint = ours ? '10 points for your team.' : 'This gives away 10 points.';
    else hint = 'This gives nothing away.';
  } else if (ours) hint = 'Your partner has it. Play any card.';
  else if (v.cards.some((c) => matches(c, led)))
    hint = `Beat it with ${beaters}, or play any card.`;
  else hint = 'Nothing here can win. Play any card.';

  const stake = pot(onTable) + (final && onTable.length ? 10 : 0);
  const round = Math.max(1, Math.ceil(onTable.length / seats));

  return (
    <Board accent="sea" className="sedma">
      {board(recap ? [recap.side] : pairs ? shown.lit?.map((s) => teamOf(s)) : shown.lit)}
      <Race taken={taken} us={us} names={names} counts={v.goal > 1} />
      <CardTable steady>
        <div className="sd-info">
          {led ? (
            <span>
              <i>{rankLabel(led)}</i>
              {led[0] !== '7' && <i>7</i>}
              {round > 1 ? <b>Round {round}</b> : <em>{led[0] === '7' ? 'wins' : 'win'}</em>}
            </span>
          ) : (
            <span>{v.goal === 1 ? '50 wins' : `Hand ${hand + 1}`}</span>
          )}
          <span>
            {v.stock
              ? `${v.stock} left in the deck`
              : final && !recap
                ? 'Last trick pays 10'
                : 'Deck empty'}
          </span>
          {led ? (
            <span className="sd-pot" data-on={stake > 0 || undefined}>
              {shown.taken ? `${shown.taken.points} won` : `${stake} at stake`}
            </span>
          ) : (
            <span>
              <i>A</i>
              <i>10</i>
              <em>10 each</em>
            </span>
          )}
        </div>
        <Trick
          {...shown.trick}
          deep={3}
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
              <Heading kicker={feat(recap) || undefined}>{headline}</Heading>
              {active && (
                <Button primary onClick={() => send(() => move('next'))}>
                  Deal hand {hand + 2}
                </Button>
              )}
            </>
          ) : (
            <>
              <Hand
                cards={v.cards}
                deal={hand}
                holds={HAND}
                group={kind}
                onAim={setAim}
                onRefuse={() => setRefused(`Keep going with ${beaters}, or end the trick.`)}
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
              <Controls height={48}>
                {choosing && (
                  <Button primary={ours} onClick={() => send(() => move('stop'))}>
                    {ours ? (pot(trick) ? `Take ${pot(trick)}` : 'Take the trick') : 'Let it go'}
                  </Button>
                )}
              </Controls>
            </>
          )}
        </Steady>
      )}
    </Board>
  );
}
