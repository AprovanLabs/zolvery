import { type CSSProperties, useMemo, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  Heading,
  MAHJONG,
  MAHJONG_FACES,
  MahjongFace,
  mahjongName,
  mahjongRank,
  Row,
  Scorecard,
  type Seat,
  Seats,
  SeatTag,
  Spread,
  Status,
  seatColor,
  type MahjongTile as T,
  TableBar,
  useDraft,
  useKeepFocus,
  usePace,
  useSend,
  useTable,
  type ViewProps,
  without,
} from 'zolvery';
import { decide } from './bot';
import {
  acting,
  after,
  type Claim,
  canWin,
  claim,
  claimed,
  held as count,
  type Discard,
  discard,
  isRun,
  kong,
  kongsFor,
  LENGTHS,
  type Meld,
  need,
  next,
  outcome,
  SEATS,
  type View as Seen,
  see,
  seenBy,
  start,
  type Take,
  WINDS,
  type Won,
  win,
  windOf,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Mahjong',
  description: 'Draw, discard, and claim tiles to build four sets and a pair.',
  seats: 4,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'one', label: 'One hand' },
        { value: 'four', label: 'Four hands' },
      ],
      default: 'one',
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 1, random),
  turn: acting,
  moves: {
    discard(s, tile: T, { seat }) {
      discard(s, seat, tile);
    },
    win(s, _, { seat }) {
      win(s, seat);
    },
    kong(s, tile: T, { seat }) {
      kong(s, seat, tile);
    },
    claim(s, args: Claim, { seat }) {
      claim(s, seat, args);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => decide(v, seat, strength, random),
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const lower = (t: T) => (t[1] === 'w' ? mahjongName(t) : mahjongName(t).toLowerCase());
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const order = (t: T) => MAHJONG.kinds.indexOf(t);

function takeName(take: Take) {
  if (take === 'win') return 'Mahjong!';
  if (take === 'three') return 'Three alike';
  if (take === 'four') return 'Four alike';
  const r = mahjongRank(take);
  return `Run ${r}-${r + 1}-${r + 2}`;
}

function setName(tiles: readonly T[]) {
  if (isRun(tiles))
    return `a run ${tiles.map(mahjongRank).join('-')} of ${mahjongName(tiles[0]).split(' of ')[1]}`;
  return `${tiles.length === 4 ? 'four' : 'three'} alike of ${lower(tiles[0])}`;
}

/** The hand in groups: finished sets first, then the rest in suit order, loose tiles last. */
function arrange(tiles: readonly T[], n: number) {
  const a = MAHJONG.arrange(tiles, n);
  const by = (x: T[], y: T[]) => order(x[0]) - order(y[0]);
  const partials = a.pair ? [...a.partials, [a.pair, a.pair]] : a.partials.slice();
  const groups = [...a.sets.slice().sort(by), ...partials.sort(by)];
  if (a.loose.length) groups.push(a.loose);
  const out: T[] = [];
  const of: number[] = [];
  groups.forEach((g, i) => {
    for (const t of g) {
      out.push(t);
      of.push(i);
    }
  });
  return { tiles: out, of, sets: a.sets.length };
}

/** Melds laid down by the time `shown` discards have landed. */
function meldsBy(melds: Meld[][], discards: Discard[], shown: number) {
  if (shown >= discards.length) return melds;
  const later = SEATS.map(() => 0);
  for (let i = shown; i < discards.length; i++) {
    const by = discards[i].by;
    if (by !== undefined) later[by]++;
  }
  return melds.map((m, s) => {
    let drop = later[s];
    const kept = m.slice().reverse();
    return kept
      .filter((x) => {
        if (drop > 0 && x.from !== null) {
          drop--;
          return false;
        }
        return true;
      })
      .reverse();
  });
}

function Spot({
  seat,
  state,
  melds,
  discards,
  latest,
  lit,
}: {
  seat: Seat;
  state: Seen;
  melds: Meld[];
  discards: Discard[];
  latest: Discard | undefined;
  lit: boolean;
}) {
  const table = useTable();
  const mine = discards.filter((d) => d.seat === seat && d.by === undefined);
  const at = latest ? mine.indexOf(latest) : -1;
  const whose = table.whose(seat);
  return (
    <section
      className="mj-spot"
      aria-label={`${whose} side`}
      data-lit={lit || undefined}
      style={{ '--mj-seat': seatColor(seat) } as CSSProperties}
    >
      <header>
        <SeatTag seat={seat}>{table.name(seat)}</SeatTag>
        <span className="mj-wind">{WINDS[windOf(seat, state.hand)]}</span>
        {state.length > 1 && <b className="mj-score">{state.scores[seat]}</b>}
      </header>
      <Spread
        className="mj-melds"
        cards={melds.map((m) => m.tiles)}
        faces={MAHJONG_FACES}
        deal={state.hand}
        label={`${whose} sets`}
      />
      <Spread
        className="mj-discards"
        cards={mine.map((d) => d.tile)}
        faces={MAHJONG_FACES}
        deal={state.hand}
        label={`${whose} discards`}
        mark={(_, i) => i === at && 'latest'}
      />
    </section>
  );
}

const PRIMER: { tiles: T[]; name: string; note: string }[] = [
  { tiles: ['3b', '4b', '5b'], name: 'A run', note: 'in one suit' },
  { tiles: ['1r', '1r', '1r'], name: 'Three alike', note: 'of any tile' },
  { tiles: ['7d', '7d'], name: 'The pair', note: 'two alike' },
];

/** What a winning hand is made of, shown until the first discard of a match. */
function Primer() {
  return (
    <div className="mj-primer">
      <Heading>Collect four sets and a pair</Heading>
      <p className="z-muted">Each set is a run or three alike.</p>
      <div className="mj-examples">
        {PRIMER.map((e) => (
          <figure key={e.name}>
            <Spread cards={e.tiles} faces={MAHJONG_FACES} label={e.name} />
            <figcaption>
              <b>{e.name}</b>
              <span>{e.note}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

function Waits({ waits, seen, lead }: { waits: T[]; seen: Map<T, number>; lead: string }) {
  return (
    <div className="mj-waits">
      <span>{lead}</span>
      {waits.slice(0, 5).map((t) => {
        const left = Math.max(0, 4 - (seen.get(t) ?? 0));
        return (
          <span key={t} className="mj-wait" data-out={!left || undefined}>
            <MahjongFace tile={t} small label={`${mahjongName(t)}, ${left} unseen`} />
            <small aria-hidden="true">×{left}</small>
          </span>
        );
      })}
      {waits.length > 5 && <small>+{waits.length - 5}</small>}
    </div>
  );
}

function Summary({ won, state }: { won: Won | null; state: Seen }) {
  const table = useTable();
  if (!won)
    return (
      <div className="mj-summary z-rise">
        <Heading
          kicker={state.length > 1 ? `Hand ${state.hand + 1} of ${state.length}` : undefined}
        >
          Nobody won this hand
        </Heading>
        <p className="z-muted">The wall ran out of tiles.</p>
      </div>
    );
  const flat = won.groups.flat();
  const from = won.groups.slice(0, state.melds[won.seat].length).flat().length;
  const at = flat.indexOf(won.tile, from);
  const how =
    won.from === null
      ? `Drew the ${lower(won.tile)}`
      : `Took the ${lower(won.tile)} from ${table.name(won.from) === 'You' ? 'you' : table.name(won.from)}`;
  return (
    <div className="mj-summary z-rise">
      <Heading kicker={how}>
        {table.name(won.seat) === 'You'
          ? state.length > 1
            ? 'You win the hand'
            : 'Mahjong! You win'
          : `${table.name(won.seat)} wins${state.length > 1 ? ' the hand' : ''}`}
      </Heading>
      <Spread
        className="mj-won"
        cards={won.groups}
        faces={MAHJONG_FACES}
        label="Winning hand"
        mark={(_, i) => i === at && 'winning tile'}
      />
      <Scorecard
        className="mj-lines"
        rows={[
          ...won.lines.map((l) => ({ label: l.label, value: l.points })),
          { label: 'Total', value: won.points, total: true, tone: 'good' as const },
        ]}
      />
    </div>
  );
}

export default function View({ state, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const { phase, hand, tiles, drawn } = state;
  const [error, setError] = useDraft('', `${hand}:${state.discards.length}`);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pace = usePace(state.discards, hand);
  const [lifted, setLifted] = useState<T | null>(null);

  const busy = pace.busy;
  const active = myTurn && !result && !busy;
  const over = (phase === 'over' || !!result) && !busy;
  const myMelds = me === null ? [] : state.melds[me];
  const n = need(myMelds);
  const playing = active && phase === 'play';
  const offering = active && phase === 'claim' && state.offers.length > 0;
  const winning = playing && !!drawn && canWin(tiles, myMelds);
  const kongs = playing ? kongsFor(tiles, myMelds, state.left) : [];

  useKeepFocus(active && `${hand}:${phase}:${state.discards.length}:${tiles.length}`);

  // The tile just drawn waits until the others' discards have landed.
  const held = busy && drawn ? without(tiles, drawn) : tiles;
  const rack = useMemo(() => arrange(held, n), [held.join(), n]);
  const seen = useMemo(() => seenBy(state), [state]);
  const drawnAt = !busy && drawn ? rack.tiles.lastIndexOf(drawn) : -1;

  const discards = state.discards.slice(0, pace.shown);
  const latest = discards[discards.length - 1];
  const melds = meldsBy(state.melds, state.discards, pace.shown);
  const offer = state.discards[state.discards.length - 1];

  const lift = playing ? lifted : null;
  const rest = lift ? without(tiles, lift) : held;
  const waiting = rest.length === n * 3 + 1;
  const waits = useMemo(() => (waiting ? MAHJONG.waits(rest, n) : []), [rest.join(), n]);
  const away = useMemo(
    () => (me === null || waits.length ? 0 : MAHJONG.away(rest, n)),
    [rest.join(), n],
  );

  const bottom = table.bottom;
  const lit = busy ? (pace.next ?? latest?.seat) : phase === 'over' ? null : state.turn;

  if (over) {
    const waitingFor = SEATS.filter((s) => !state.ready[s]).map(table.name);
    const many = state.length > 1;
    return (
      <Board className="mahjong" width={720} accent="sea">
        {many && <Seats scores={state.scores} compact />}
        {result?.forfeit !== undefined ? (
          <Status done>The match ended early.</Status>
        ) : (
          <CardTable className="mj-end" label="Result of the hand">
            <Summary won={state.won} state={state} />
          </CardTable>
        )}
        {many && result && state.history.length > 0 && (
          <Scorecard
            className="mj-history"
            columns={SEATS.map((s) => table.name(s))}
            rows={[
              ...state.history.map((h, i) => ({ label: `Hand ${i + 1}`, value: h })),
              { label: 'Total', value: state.scores, total: true },
            ]}
          />
        )}
        {!result && (
          <>
            <Status>
              {active
                ? `Most points after ${state.length} hands wins.`
                : `Waiting for ${list(waitingFor)}…`}
            </Status>
            {active && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {hand + 2}
              </Button>
            )}
          </>
        )}
      </Board>
    );
  }

  const news = !latest
    ? ''
    : latest.by !== undefined
      ? `${table.name(latest.by)} took the ${lower(latest.tile)}.`
      : `${table.name(latest.seat)} discarded the ${lower(latest.tile)}.`;

  let hint: string;
  if (error) hint = error;
  else if (busy) hint = news || table.waiting;
  else if (winning) hint = 'Four sets and a pair!';
  else if (playing)
    hint = lift
      ? `Tap again to discard the ${lower(lift)}.`
      : `${drawn ? table.turnOf(me!) : 'Set taken.'} Choose a tile to discard.`;
  else if (offering)
    hint = state.offers.includes('win')
      ? `The ${lower(offer.tile)} completes your hand!`
      : `Take ${table.whose(offer.seat)} ${lower(offer.tile)}?`;
  else if (phase === 'claim')
    hint = state.answer && state.answer !== 'pass' ? 'Waiting for the others…' : news || 'Waiting…';
  else hint = `${news} ${table.waiting}`.trim();

  const answer = (take: Take | 'pass') =>
    send(() => move('claim', { at: state.discards.length, take }));
  const throwAway = (t: T) => send(() => move('discard', t));

  // Tiles in hand that a claim would use, taking the loosest copies first.
  const used = new Set<number>();
  if (offering && !state.offers.includes('win')) {
    const most = new Map<T, number>();
    for (const o of state.offers) {
      const from = without(claimed(offer.tile, o), offer.tile);
      for (const t of from) most.set(t, Math.max(most.get(t) ?? 0, count(from, t)));
    }
    for (let i = rack.tiles.length - 1; i >= 0; i--) {
      const k = most.get(rack.tiles[i]) ?? 0;
      if (!k) continue;
      used.add(i);
      most.set(rack.tiles[i], k - 1);
    }
  }

  const progress =
    me === null ? null : waits.length ? (
      <Waits waits={waits} seen={seen} lead={lift ? 'Then win on' : 'Win on'} />
    ) : (
      <p className="mj-progress">
        {!lift && <Badge tone="accent">{`${myMelds.length + rack.sets} of 4 sets`}</Badge>}
        <span>
          {lift ? 'Leaves you ' : ''}
          {Math.max(2, away + 1)} tiles from winning
        </span>
      </p>
    );

  // Seats run counterclockwise: the next player sits on the right.
  const spots = [3, 2, 0, 1].map((k) => after(bottom, k));

  return (
    <Board className="mahjong" width={900} accent="sea">
      <TableBar>
        <span>
          {state.length > 1
            ? `Hand ${hand + 1} of ${state.length}`
            : me === null
              ? 'One hand'
              : `Your wind: ${WINDS[windOf(me, hand)]}`}
        </span>
        <span>
          {state.left} {state.left === 1 ? 'tile' : 'tiles'} left
        </span>
      </TableBar>

      <CardTable className="mj-table">
        {hand === 0 && discards.length === 0 && state.melds.every((m) => !m.length) ? (
          <Primer />
        ) : (
          <div className="mj-spots">
            {spots.map((s) => (
              <Spot
                key={s}
                seat={s}
                state={state}
                melds={melds[s]}
                discards={discards}
                latest={latest}
                lit={lit === s}
              />
            ))}
          </div>
        )}
      </CardTable>

      <Status className="mj-hint" turn={active && me} error={!!error}>
        {hint}
      </Status>

      {me !== null && (
        <>
          <div className="mj-act">
            {offering ? (
              <Row className="mj-offers">
                {state.offers.map((o) => (
                  <Button
                    key={o}
                    primary={o === 'win'}
                    className="mj-offer"
                    aria-label={
                      o === 'win' ? 'Mahjong!' : `Take for ${setName(claimed(offer.tile, o))}`
                    }
                    onClick={() => answer(o)}
                  >
                    <span className="mj-mini" aria-hidden="true">
                      {claimed(offer.tile, o).map((t, i) => (
                        <MahjongFace key={i} tile={t} small />
                      ))}
                    </span>
                    {takeName(o)}
                  </Button>
                ))}
                <Button className="mj-offer" onClick={() => answer('pass')}>
                  Pass
                </Button>
              </Row>
            ) : winning ? (
              <Button primary onClick={() => send(() => move('win'))}>
                Mahjong!
              </Button>
            ) : (
              <>
                {progress}
                {(lift || kongs.length > 0) && (
                  <Row>
                    {!lift &&
                      kongs.map((k) => (
                        <Button
                          key={k}
                          aria-label={`Make four of ${lower(k)}`}
                          onClick={() => send(() => move('kong', k))}
                        >
                          <span className="mj-mini" aria-hidden="true">
                            <MahjongFace tile={k} small />
                          </span>
                          Make four
                        </Button>
                      ))}
                    {lift && (
                      <Button primary onClick={() => throwAway(lift)}>
                        Discard
                      </Button>
                    )}
                  </Row>
                )}
              </>
            )}
          </div>
          <Hand
            cards={rack.tiles}
            faces={MAHJONG_FACES}
            layout="rack"
            confirm
            deal={hand}
            label="Your tiles"
            group={(_, i) => rack.of[i]}
            mark={(_, i) => (i === drawnAt ? 'just drawn' : used.has(i) && 'fits the discard')}
            onLift={setLifted}
            onPlay={playing ? throwAway : undefined}
          />
        </>
      )}
    </Board>
  );
}
