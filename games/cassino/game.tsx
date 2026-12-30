import { useMemo, useState } from 'react';
import {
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
  type PlayingCard,
  Row,
  rankLabel,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  SuitMark,
  splitSums,
  TableBar,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  useReveal,
  useSend,
  useTable,
  type ViewProps,
  without,
} from 'zolvery';
import { choose, worthOf } from './bot';
import {
  type Act,
  acting,
  actsFor,
  apply,
  idOf,
  LENGTHS,
  next,
  outcome,
  type Played,
  play,
  problem,
  type Spot,
  see,
  start,
  type Tally,
  tally,
  value,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Cassino',
  description: 'Capture cards from the table by matching or adding them up.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'one', label: 'One deal' },
        { value: 'eleven', label: 'To 11 points' },
        { value: 'twenty-one', label: 'To 21 points' },
      ],
      default: 'one',
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 0, random),
  turn: acting,
  moves: {
    play(s, act: Act, { seat }) {
      play(s, seat, act);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) =>
    v.tally ? ['next'] : ['play', choose(v, seat, strength, random)],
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

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const face = (v: number) =>
  v === 1 ? 'A' : v === 11 ? 'J' : v === 12 ? 'Q' : v === 13 ? 'K' : `${v}`;
const spotsOf = (table: readonly Spot[], on: readonly PlayingCard[]) =>
  table.filter((s) => on.includes(idOf(s)));
const cardsIn = (spots: readonly Spot[]) => spots.flatMap((s) => s.cards);
const kindOf = (a: Act) => (a.build !== undefined ? `b${a.build}` : a.on.length ? 't' : 'l');

/** Every legal play of `card` on exactly these spots. */
function playsOn(
  hand: PlayingCard[],
  table: Spot[],
  seat: number,
  card: PlayingCard,
  on: PlayingCard[],
) {
  if (!on.length) return [];
  const out: Act[] = [{ card, on }];
  const totals = [...new Set(without(hand, card).map(value))].filter((t) => t <= 10);
  for (const t of totals) out.push({ card, on, build: t });
  return out.filter((a) => !problem(hand, table, seat, a));
}

/** The arithmetic of a play, such as `5 + 3` or `3 + 5 = 8`. */
function sumOf(table: Spot[], a: Act) {
  const spots = spotsOf(table, a.on);
  const v = value(a.card);
  const text = (vals: number[]) => vals.map(face).join(' + ');
  if (a.build !== undefined) {
    const old = spots.find((s) => s.owner !== null);
    if (old && old.value !== a.build) return text([old.value, v]);
    const vals = [v, ...spots.filter((s) => s !== old).map((s) => s.value)];
    const groups = splitSums(vals, a.build, (x) => x) ?? [vals];
    const parts = groups.map(text);
    if (old) parts.unshift(`${a.build}`);
    return parts.join(', ');
  }
  const same = spots.filter((s) => s.value === v).map((s) => face(s.value));
  const rest = spots.filter((s) => s.value !== v).map((s) => s.value);
  const groups = rest.length ? (splitSums(rest, v, (x) => x) ?? [rest]) : [];
  return [...same, ...groups.map(text)].join(', ');
}

function Scores({ tally, scores, long }: { tally: Tally[]; scores: number[]; long: boolean }) {
  const table = useTable();
  const both = (f: (t: Tally, o: Tally) => string | number) =>
    tally.map((t, i) => f(t, tally[1 - i]));
  const most = (a: number, b: number, p: number) => `${a}${a > b ? ` (+${p})` : ''}`;
  const rows = [
    { label: 'Most cards', value: both((t, o) => most(t.cards, o.cards, 3)) },
    { label: 'Most spades', value: both((t, o) => most(t.spades, o.spades, 1)) },
    { label: 'Aces', value: both((t) => t.aces) },
    {
      label: (
        <>
          <CardChip card="TD" /> Big Cassino
        </>
      ),
      name: 'Big Cassino',
      value: both((t) => (t.big ? 2 : 0)),
    },
    {
      label: (
        <>
          <CardChip card="2S" /> Little Cassino
        </>
      ),
      name: 'Little Cassino',
      value: both((t) => (t.little ? 1 : 0)),
    },
    { label: 'Sweeps', value: both((t) => t.sweeps) },
  ];
  return (
    <Scorecard
      className="cs-scores"
      columns={[0, 1].map((s) => (
        <SeatTag key={s} seat={s}>
          {table.name(s)}
        </SeatTag>
      ))}
      rows={[
        ...rows,
        { label: long ? 'This deal' : 'Total', value: both((t) => t.points), total: !long },
        ...(long ? [{ label: 'Total', value: scores, total: true }] : []),
      ]}
    />
  );
}

interface Draft {
  card: PlayingCard;
  on: PlayingCard[];
  kind: string;
  auto: boolean;
}

/** The plays worth offering for a card, best first. */
function offer(hand: PlayingCard[], table: Spot[], seat: number, card: PlayingCard) {
  const gain = (a: Act) => {
    const r = apply(table, seat, a);
    return a.build === undefined ? 100 + worthOf(r.took) : worthOf(r.used);
  };
  return actsFor(hand, table, seat, card)
    .filter((a) => a.on.length)
    .map((a) => ({ a, g: gain(a) }))
    .sort((x, y) => y.g - x.g)
    .map((x) => x.a);
}

function news(p: Played, table: ReturnType<typeof useTable>) {
  const c = rankLabel(p.card);
  if (p.kind === 'lay') return `${table.say(p.seat, 'laid', 'laid')} down ${article(c)}.`;
  if (p.kind === 'build') return `${table.say(p.seat, 'built', 'built')} ${p.total}.`;
  if (p.sweep) return `${table.say(p.seat, 'swept', 'swept')} the table for a point!`;
  return `${table.say(p.seat, 'took', 'took')} ${plural(p.cards.length + 1, 'card')} with ${article(c)}.`;
}
const article = (c: string) => `${c === 'A' || c === '8' ? 'an' : 'a'} ${c}`;

export default function View({ state, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [draft, setDraft] = useDraft<Draft | null>(null);
  const [error, setError] = useDraft('');

  // A capture stays on the table for a moment.
  const last: Played | undefined = state.plays[state.plays.length - 1];
  const key = `${state.deal}.${state.count}`;
  const [opened] = useState(key);
  const shown = useReveal(1, key, 1300, 0);
  const held =
    last?.kind === 'take' && !shown && key !== opened && (last.seat !== me || state.tally)
      ? last
      : null;
  const live = table.active && !state.tally && !held;
  const seat = me ?? 0;
  const { cards, spots } = state;
  useKeepFocus(live && seq);

  const offers = useMemo(
    () => new Map(live ? cards.map((c) => [c, offer(cards, spots, seat, c)] as const) : []),
    [live, cards, spots, seat],
  );
  const layable = (c: PlayingCard) => !problem(cards, spots, seat, { card: c, on: [] });
  const usable = (c: PlayingCard) => !!offers.get(c)?.length || layable(c);

  const pick = (a: Act, auto = true) => {
    setError('');
    setDraft({ card: a.card, on: a.on, kind: kindOf(a), auto });
  };
  const lift = (c: PlayingCard) => {
    setError('');
    if (draft?.card === c) return setDraft(null);
    const first = offers.get(c)?.[0];
    if (first) pick(first);
    else setDraft({ card: c, on: [], kind: 'l', auto: true });
  };
  const go = (a: Act) => send(() => move('play', a));

  const options = draft ? (offers.get(draft.card) ?? []) : [];
  const here = draft ? playsOn(cards, spots, seat, draft.card, draft.on) : [];
  const chosen = here.find((a) => kindOf(a) === draft?.kind) ?? here[0];
  // One chip for each kind of play this card allows.
  const kinds: Act[] = [...here];
  for (const a of options) if (!kinds.some((k) => kindOf(k) === kindOf(a))) kinds.push(a);
  kinds.sort((x, y) => (x.build ?? 0) - (y.build ?? 0));

  const touch = (i: number) => {
    const id = idOf(spots[i]);
    setError('');
    if (!draft) {
      // Start from the table: find a card in hand that can use this one.
      const c = cards.find((x) => offers.get(x)?.some((a) => a.on.includes(id)));
      if (!c) return setError('None of your cards can use that one.');
      return pick(offers.get(c)!.find((a) => a.on.includes(id))!);
    }
    if (draft.on.includes(id))
      return setDraft({ ...draft, on: without(draft.on, id), auto: false });
    const wider = [...draft.on, id];
    const fits = playsOn(cards, spots, seat, draft.card, wider);
    if (draft.auto) {
      const other =
        options.find((a) => a.on.includes(id) && kindOf(a) === draft.kind) ??
        options.find((a) => a.on.includes(id));
      if (fits.length && !other) return setDraft({ ...draft, on: wider, auto: false });
      if (other) return pick(other);
      return setDraft({ ...draft, on: [id], auto: false });
    }
    setDraft({ ...draft, on: wider, auto: false });
  };

  useKeys((k) => {
    if (k === 'Escape' && draft) {
      setDraft(null);
      return true;
    }
  });

  const board = held ? held.before : spots;
  const groups: CardGroup[] = board.map((s) => {
    const id = idOf(s);
    const on = held ? held.cards.includes(id) : !!draft?.on.includes(id);
    const fresh = !held && !draft && !!last && last.kind !== 'take' && s.cards.includes(last.card);
    const g: CardGroup = {
      cards: s.cards,
      selected: on,
      mark: fresh,
      dim: held ? !on : !!draft && !on && draft.auto && !options.some((a) => a.on.includes(id)),
    };
    if (s.owner !== null) {
      g.tag = s.value;
      g.seat = s.owner;
      g.label = `${table.whose(s.owner)} build of ${s.value}${s.fixed ? ', doubled' : ''}: ${s.cards.map(cardName).join(', ')}`;
    }
    return g;
  });
  if (held) groups.push({ cards: [held.card], selected: true });

  const pile = (s: number) =>
    held && held.seat === s ? state.taken[s].slice(0, -(held.cards.length + 1)) : state.taken[s];
  const sweeps = [0, 1].map((s) => state.sweeps[s] - (held?.sweep && held.seat === s ? 1 : 0));
  const now = tally([pile(0), pile(1)], sweeps);
  // Points already secured, leaving out the majorities.
  const sure = (s: number) =>
    now[s].aces + (now[s].big ? 2 : 0) + (now[s].little ? 1 : 0) + sweeps[s];
  const notes = [0, 1].map((s) =>
    state.target ? (
      plural(now[s].cards, 'card')
    ) : (
      <>
        {plural(now[s].cards, 'card')}, {now[s].spades} <SuitMark suit="S" />
      </>
    ),
  );
  const scores = [0, 1].map((s) =>
    state.target ? state.scores[s] - (state.tally?.[s].points ?? 0) : sure(s),
  );

  if (state.tally && !held) {
    const [x, y] = state.tally.map((t) => t.points);
    const lead = x === y ? null : x > y ? 0 : 1;
    return (
      <Board accent="leaf" width={480} className="cassino">
        <Seats scores={state.scores} />
        {!!state.target && (
          <Heading kicker={`Deal ${state.deal + 1}`}>
            {lead === null ? 'Even deal' : `${table.say(lead, 'win', 'wins')} the deal`}
          </Heading>
        )}
        <Scores tally={state.tally} scores={state.scores} long={!!state.target} />
        <Status>
          {state.rest && state.last !== null
            ? `${table.say(state.last, 'got', 'got')} the last ${plural(state.rest, 'card')} on the table.`
            : ''}
          {!result && !table.active && me !== null ? ` Waiting for ${table.name(1 - me)}…` : ''}
        </Status>
        {!result && table.active && (
          <Button primary onClick={() => send(() => move('next'))}>
            Deal again
          </Button>
        )}
      </Board>
    );
  }

  let status: string;
  if (held) status = news(held, table);
  else if (result) status = 'The match ended early.';
  else if (!live)
    status = `${last && last.seat === me ? `${news(last, table)} ` : ''}${table.waiting}`;
  else if (error) status = error;
  else if (draft) {
    if (chosen)
      status =
        chosen.build === undefined
          ? `Take the highlighted ${chosen.on.length > 1 ? 'cards' : 'card'}?`
          : `Build ${chosen.build} now to take on a later turn?`;
    else if (draft.on.length) {
      const why = problem(cards, spots, seat, { card: draft.card, on: draft.on });
      status = `${why}.`;
    } else if (options.length) status = 'Pick cards on the table, or lay this one down.';
    else status = `Nothing to take with ${article(rankLabel(draft.card))}.`;
  } else if (last && last.seat !== me) status = `${news(last, table)} Your turn.`;
  else
    status = spots.length
      ? 'Your turn. Pick a card to play.'
      : 'The table is empty. Lay a card down.';

  const label = (a: Act) =>
    a.build === undefined ? `Take ${cardsIn(spotsOf(spots, a.on)).length + 1}` : `Build ${a.build}`;
  const final = !state.stock && state.left[0] + state.left[1] === 1;
  const mine = spots.find((s) => s.owner === me);

  return (
    <Board accent="leaf" width={520} className="cassino">
      <Seats scores={scores} notes={notes} turn={held ? [held.seat] : undefined} />
      <TableBar>
        <span>{state.stock ? `Hand ${6 - state.stock / 8} of 6` : 'Last hand'}</span>
        <span>{state.target ? `First to ${state.target}` : `${state.stock} left in the deck`}</span>
      </TableBar>
      <CardTable className="cs-table">
        <CardField
          groups={groups}
          deal={state.deal}
          onPick={live ? touch : undefined}
          empty="The table is clear"
        />
      </CardTable>
      <Status className="cs-status" error={!!error && live} turn={live && me}>
        {status}
      </Status>
      {me !== null && (
        <Hand
          cards={cards}
          deal={`${state.deal}.${state.stock}`}
          onPlay={live ? lift : undefined}
          selected={(c) => draft?.card === c}
          playable={live ? usable : undefined}
          onRefuse={(c) => setError(`${problem(cards, spots, seat, { card: c, on: [] })}.`)}
        />
      )}
      <div className="cs-acts">
        {live && draft && (
          <Row className="cs-row">
            {kinds.map((a) => {
              const on = !!chosen && kindOf(a) === kindOf(chosen);
              const clears = a.build === undefined && a.on.length === spots.length && !final;
              return (
                <Tile
                  key={kindOf(a)}
                  className={on ? 'cs-go' : 'cs-alt'}
                  tone={on ? 'accent' : undefined}
                  caption={sumOf(spots, a)}
                  label={`${label(a)}: ${sumOf(spots, a)}${on ? '' : ', show'}`}
                  onClick={() => (on ? go(a) : pick(a, !here.includes(a) || draft.auto))}
                >
                  {clears ? 'Sweep' : label(a)}
                </Tile>
              );
            })}
            {layable(draft.card) && (
              <Tile
                className="cs-go"
                tone={chosen ? undefined : 'accent'}
                caption="on the table"
                label="Lay down"
                onClick={() => go({ card: draft.card, on: [] })}
              >
                Lay down
              </Tile>
            )}
          </Row>
        )}
        {live && !draft && mine && (
          <span className="z-muted">You have a build of {mine.value} waiting.</span>
        )}
      </div>
    </Board>
  );
}
