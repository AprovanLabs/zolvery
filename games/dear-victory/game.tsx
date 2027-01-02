import { type CSSProperties, useState } from 'react';
import {
  Board,
  Button,
  Card,
  type CardFaces,
  CardTable,
  defineGame,
  Hand,
  type Play,
  type PlayingCard,
  Scorecard,
  type Seat,
  Seats,
  SeatTag,
  Spread,
  Status,
  seatColor,
  TableBar,
  useKeepFocus,
  useRecap,
  useReveal,
  useSend,
  useSound,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  cardOf,
  LENGTHS,
  opener,
  outcome,
  playCard,
  points,
  type Round,
  type State,
  start,
  type Taken,
  TOTAL,
  TRICKS,
  toPlay,
  totals,
  winning,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Dear Victory',
  description: 'Win a trick to take its prize, but your winning card goes to your rival.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      description: 'In two rounds, each player leads first once.',
      options: [
        { value: 'one', label: 'One round' },
        { value: 'two', label: 'Two rounds' },
      ],
      default: 'one',
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 1, random),
  turn: toPlay,
  moves: {
    play(s, card: number, { seat, random }) {
      playCard(s, seat, card, random);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => ['play', choose(s, seat, strength, random)],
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

/** How long a finished trick stays, and how soon its winning card changes hands. */
const HOLD = 1400;
const GIVE = 800;

const tint = (seat: Seat) => ({ '--seat': seatColor(seat) }) as CSSProperties;

/** A number over one to four bars, so strength shows at a glance. */
function face(id: string) {
  const n = Number(id);
  const rank = Math.ceil(n / 5);
  return (
    <svg viewBox="0 0 60 75" className="v-face" aria-hidden="true">
      <text x="30" y="38" textAnchor="middle" data-wide={n > 9 || undefined}>
        {id}
      </text>
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={10 + i * 10.5}
          y={58 - i * 3}
          width="8.5"
          height={6 + i * 3}
          rx="2"
          data-on={i < rank || undefined}
        />
      ))}
    </svg>
  );
}

const FACES: CardFaces<string> = {
  draw: face,
  name: (id) => id,
  className: 'v-card',
  ratio: 1.25,
};

const SMALL: CardFaces<string> = {
  draw: (id) => (
    <svg viewBox="0 0 40 48" className="v-face" aria-hidden="true">
      <text x="20" y="32" textAnchor="middle" data-wide={id.length > 1 || undefined}>
        {id}
      </text>
    </svg>
  ),
  name: (id) => id,
  className: 'v-card v-small',
  ratio: 1.2,
};

/** Shorter tiles for a screen that shows both hands in full. */
const FLAT: CardFaces<string> = {
  draw: (id) => (
    <svg viewBox="0 0 60 57" className="v-face" aria-hidden="true">
      <rect className="v-band" width="60" height="11" />
      <text x="30" y="44" textAnchor="middle" data-wide={id.length > 1 || undefined}>
        {id}
      </text>
    </svg>
  ),
  name: (id) => id,
  className: 'v-card v-flat',
  ratio: 0.95,
};

/** Every prize of the round in order. Taken ones move toward their winner. */
function Track({ round, count, now }: { round: Round; count: number; now: number }) {
  const table = useTable();
  return (
    <ol className="v-track" aria-label="Prizes">
      {round.prizes.map((p, i) => {
        const t = i < count ? round.done[i] : undefined;
        return (
          <li
            key={i}
            data-now={i === now || undefined}
            data-side={t ? (t.winner === table.bottom ? 'low' : 'high') : undefined}
            style={t ? tint(t.winner) : undefined}
            aria-label={`Trick ${i + 1}: ${
              t ? `${table.name(t.winner)} took ${points(p)}` : points(p)
            }`}
            aria-current={i === now ? 'step' : undefined}
          >
            <b key={t ? 'taken' : 'open'} className={t ? 'z-bump' : undefined}>
              {p}
            </b>
          </li>
        );
      })}
    </ol>
  );
}

function Place({
  seat,
  card,
  state,
  gift,
}: {
  seat: Seat;
  card: number;
  state?: 'wait' | 'won' | 'lost';
  gift?: boolean;
}) {
  const table = useTable();
  return (
    <div className="v-place" data-state={state} style={tint(seat)}>
      <div className="v-spot">
        {!card && <Card slot small className="v-card" />}
        <Spread
          cards={card ? [String(card)] : []}
          faces={FACES}
          label={`${table.whose(seat)} card${state === 'won' ? ', wins' : ''}`}
        />
      </div>
      <div className="v-under">
        <SeatTag seat={seat}>{gift ? 'Gets it' : state === 'won' ? 'Wins' : undefined}</SeatTag>
      </div>
    </div>
  );
}

function Rounds({ state }: { state: State }) {
  return (
    <Scorecard
      className="v-rounds"
      columns={[0, 1].map((s) => <SeatTag key={s} seat={s} />)}
      rows={[
        ...state.history.map((h, i) => ({ label: `Round ${i + 1}`, value: h })),
        ...(state.history.length > 1 ? [{ label: 'Total', value: state.scores, total: true }] : []),
      ]}
    />
  );
}

type Shown = Taken & { plays: Play[]; at: number; round: number };
const play = (seat: Seat, card: number): Play => ({ seat, card: String(card) as PlayingCard });
const shownOf = (t: Taken, at: number, round: number): Shown => ({
  ...t,
  plays: [play(t.leader, t.cards[0]), play(1 - t.leader, t.cards[1])],
  at,
  round,
});

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useState<string | null>(null);
  // A finished round stays on screen until this viewer moves on.
  const recap = useRecap(state.round, { latest: true, label: `Start round ${state.round + 1}` });
  const reviewing = recap.at !== null && !!state.before && !result;
  const round = reviewing ? state.round - 1 : state.round;
  const here: Round = reviewing ? state.before! : state;
  const { done, prizes } = here;
  const closed = done.length === TRICKS;

  const last: Shown | null = done.length
    ? shownOf(done[done.length - 1], done.length - 1, round)
    : state.before
      ? shownOf(state.before.done[TRICKS - 1], TRICKS - 1, round - 1)
      : null;
  const id = last ? `${last.round}:${last.at}` : null;
  const led = reviewing ? 0 : state.led;
  const shown = useTrick(led ? [play(state.leader, led)] : [], last, id, { hold: HOLD });
  const held = shown.held && shown.held.round === round ? shown.held : null;
  const busy = shown.busy && (!shown.held || !!held);
  const won = held && shown.taken ? held : null;
  const gives = !!won && won.at < TRICKS - 1;
  const given = useReveal(gives ? 1 : 0, gives ? id! : '', GIVE, 0) === 1;
  useSound(won ? id : null, (_, now) => (now && won ? (won.prize >= 6 ? 'coins' : 'coin') : null));

  const near = table.bottom;
  const far = 1 - near;
  const actor = toPlay(state);
  const can = table.active && !busy && !reviewing && !closed;
  useKeepFocus((can || (reviewing && !busy)) && `${round}.${done.length}`);

  // Cards on the table now.
  const onTable = [0, 0];
  const keep = closed && !busy && !reviewing ? done[TRICKS - 1] : null;
  if (keep) for (const s of [0, 1]) onTable[s] = cardOf(keep, s);
  else if (!shown.past && !(shown.held && !held))
    for (const p of shown.trick.plays) onTable[p.seat] = Number(p.card);
  if (won && given) onTable[won.winner] = 0;

  // Hands as they stand at the moment shown.
  const hands = [0, 1].map((s) => {
    if (!held) {
      const late = busy && led && state.leader === s && !onTable[s];
      return late ? [...here.hands[s], led].sort((a, b) => a - b) : here.hands[s];
    }
    let h = here.hands[s];
    if (led && state.leader === s) h = [...h, led];
    if (held.at < TRICKS - 1 && s !== held.winner && !given)
      h = h.filter((c) => c !== winning(held));
    if (!onTable[s] && !(given && s === held.winner)) h = [...h, cardOf(held, s)];
    return h.slice().sort((a, b) => a - b);
  });

  const count = held && !won ? held.at : done.length;
  const now = closed || held ? -1 : done.length;
  const stake = held ? held.prize : keep ? keep.prize : (prizes[done.length] ?? 0);
  const scores = [0, 1].map(
    (s) =>
      state.history.slice(0, round).reduce((a, r) => a + r[s], 0) +
      done.slice(0, count).reduce((a, t) => a + (t.winner === s ? t.prize : 0), 0),
  );

  const throwCard = (c: string) => {
    setAim(null);
    send(() => move('play', Number(c)));
  };

  const alone = me !== null && !table.shared;
  const says = (s: Seat, plain: string, third: string) =>
    alone && s !== me ? `They ${plain}` : table.say(s, plain, third);
  const mid = (s: Seat, plain: string, third: string) =>
    alone ? `${s === me ? 'you' : 'they'} ${plain}` : table.say(s, plain, third);
  const news = (t: Taken, at: number) =>
    `${says(t.winner, 'took', 'took')} ${points(t.prize)}${
      at < TRICKS - 1 ? `, ${mid(1 - t.winner, 'got', 'got')} the ${winning(t)}` : ''
    }.`;

  if (result && !busy) {
    const [a, b] = totals(state);
    return (
      <Board accent="stone" width={600} fill={false} className="dear-victory">
        <Seats scores={[a, b]} />
        <CardTable className="v-table" label="Result">
          {state.length > 1 && (
            <TableBar>
              <span>Round {state.round + 1}</span>
            </TableBar>
          )}
          <Track round={state} count={state.done.length} now={-1} />
          {keep && state.length === 1 && (
            <div className="v-trick">
              <Place
                seat={near}
                card={onTable[near]}
                state={keep.winner === near ? 'won' : 'lost'}
              />
              <Prize value={keep.prize} winner={keep.winner} />
              <Place seat={far} card={onTable[far]} state={keep.winner === far ? 'won' : 'lost'} />
            </div>
          )}
          {state.length > 1 && state.history.length > 0 && <Rounds state={state} />}
        </CardTable>
        <Status done>
          {result.forfeit !== undefined
            ? 'The match ended early.'
            : `All ${TOTAL * state.length} points are taken.`}
        </Status>
      </Board>
    );
  }

  const final = done.length === TRICKS - 1;
  const before: Taken | undefined = done[done.length - 1];
  const aimed = can && aim && hands[actor].includes(Number(aim)) ? Number(aim) : 0;
  const lead = alone ? 'Your lead.' : `${table.name(actor)} leads.`;
  const answer = alone ? 'Your turn.' : `${table.name(actor)} answers.`;
  let hint: string;
  if (busy) hint = won ? news(won, won.at) : shown.waiting;
  else if (reviewing) hint = `${says(opener(state.round), 'lead', 'leads')} first next round.`;
  else if (!can) {
    const wait = table.waiting;
    hint = before && !led ? `${news(before, done.length - 1)} ${wait}` : wait;
  } else if (aimed && led) {
    const other = 1 - actor;
    if (aimed > led)
      hint = final
        ? `Wins ${points(stake)}.`
        : `Wins ${points(stake)} and gives ${table.them(other)} the ${aimed}.`;
    else
      hint = final
        ? `Gives up ${points(stake)}.`
        : `Gives up ${points(stake)} and gets the ${led}.`;
  } else if (aimed) {
    const other = 1 - actor;
    const beat = hands[other].filter((c) => c > aimed).length;
    hint = beat
      ? `${says(other, 'have', 'has')} ${beat} card${beat === 1 ? '' : 's'} higher than ${aimed}.`
      : final
        ? `Nothing beats the ${aimed}.`
        : `Nothing beats the ${aimed}. ${says(other, 'get', 'gets')} it.`;
  } else if (led) {
    const h = hands[actor];
    hint =
      h[h.length - 1] < led
        ? `${answer} Nothing beats the ${led}.`
        : h[0] > led
          ? `${answer} Any card beats the ${led}.`
          : `${answer} Beat the ${led} or let it go.`;
  } else if (before) hint = `${news(before, done.length - 1)} ${lead}`;
  else hint = `${lead} Pick a card.`;

  const fresh = before && !closed && !(held && !given) ? before : null;
  const hand = (s: Seat) => {
    const mine = table.shared || s === me;
    const live = can && s === actor;
    const small = !mine && alone;
    return (
      <div className="v-side" style={tint(s)}>
        <Hand
          cards={hands[s].map(String)}
          faces={small ? SMALL : alone ? FACES : FLAT}
          layout="rack"
          small={small}
          size={small ? 28 : alone ? 58 : 50}
          holds={TRICKS}
          deal={round}
          label={mine && !table.shared ? 'Your hand' : `${table.whose(s)} hand`}
          mark={(c) =>
            fresh && s !== fresh.winner && Number(c) === winning(fresh) ? 'just received' : false
          }
          onAim={live ? setAim : undefined}
          onPlay={live ? throwCard : undefined}
        />
      </div>
    );
  };

  const decided = won ?? keep;
  const place = (s: Seat) => (
    <Place
      seat={s}
      card={onTable[s]}
      state={
        decided
          ? decided.winner === s
            ? 'won'
            : 'lost'
          : shown.turn === s && !busy
            ? 'wait'
            : undefined
      }
      gift={gives && decided!.winner !== s}
    />
  );
  const left = prizes.slice(count).reduce((a, b) => a + b, 0);

  return (
    <Board accent="stone" width={600} className={alone ? 'dear-victory' : 'dear-victory v-both'}>
      <Seats
        scores={scores}
        goal={state.length === 1 ? (TOTAL + 1) / 2 : undefined}
        turn={busy ? shown.lit : reviewing ? [] : undefined}
      />
      {hand(far)}
      <CardTable className="v-table">
        <TableBar>
          <span>
            {state.length > 1
              ? `Round ${round + 1} of ${state.length}`
              : `Trick ${Math.min(TRICKS, (held ? held.at : done.length) + 1)} of ${TRICKS}`}
          </span>
          <span>{points(left)} left</span>
        </TableBar>
        <Track round={here} count={count} now={now} />
        {reviewing && !busy ? (
          <div className="v-between">
            <Rounds state={state} />
            <Button primary onClick={recap.next}>
              Start round {state.round + 1}
            </Button>
          </div>
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
          // biome-ignore lint/a11y/useKeyWithClickEvents: skipping is optional and the wait is short
          <div
            className="v-trick"
            role="group"
            aria-label={decided ? 'Last trick' : 'Trick'}
            onClick={busy ? shown.skip : undefined}
          >
            {place(near)}
            <Prize
              key={`${round}.${held ? held.at : done.length}`}
              value={stake}
              winner={decided?.winner}
            />
            {place(far)}
          </div>
        )}
      </CardTable>
      <Status className="v-hint" turn={can && actor}>
        {hint}
      </Status>
      {hand(near)}
    </Board>
  );
}

function Prize({ value, winner }: { value: number; winner?: Seat }) {
  const table = useTable();
  const taken = winner !== undefined;
  return (
    <div className="v-stake">
      <div
        className="v-prize z-appear"
        role="img"
        aria-label={
          taken ? `${table.name(winner)} took ${points(value)}` : `Prize ${points(value)}`
        }
        data-won={taken || undefined}
        style={taken ? tint(winner) : undefined}
      >
        <b key={taken ? 'won' : 'open'} className={taken ? 'z-bump' : undefined}>
          {taken ? `+${value}` : value}
        </b>
      </div>
      <span className="v-under" aria-hidden="true">
        {taken ? 'Taken' : 'Prize'}
      </span>
    </div>
  );
}
