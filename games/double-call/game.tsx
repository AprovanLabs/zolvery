import type { CSSProperties, ReactNode } from 'react';
import {
  Board,
  Card,
  type CardFaces,
  CardTable,
  defineGame,
  GameRecord,
  Hand,
  Meter,
  Row,
  Scorecard,
  type Seat,
  Seats,
  SeatTag,
  Spread,
  Status,
  seatColor,
  TableBar,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  useReveal,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  BOUNTY,
  CALLS,
  CARDS,
  type Call,
  left,
  outcome,
  type Pick,
  pick,
  ROUNDS,
  type Round,
  scores,
  see,
  settle,
  sideOf,
  start,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Double Call',
  description: 'Hide a card and call whether your rival hid high or low.',
  seats: 2,
  setup: start,
  turn: acting,
  moves: {
    pick(s, choice: Pick, { seat }) {
      pick(s, seat, choice);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => ['pick', choose(v, seat, strength, random)],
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

const NAME: Record<Call, string> = { low: 'Low', high: 'High' };
const tint = (seat: Seat) => ({ '--seat': seatColor(seat) }) as CSSProperties;
const arrow = (c: Call, x: number, y: number, r: number) => {
  const d = c === 'high' ? r / 2 : -r / 2;
  return `M${x - r} ${y + d}L${x} ${y - d}L${x + r} ${y + d}`;
};

function Arrow({ call }: { call: Call }) {
  return (
    <svg className="d-arrow" viewBox="0 0 20 20" aria-hidden="true">
      <path d={arrow(call, 10, 10, 6)} />
    </svg>
  );
}

const nameOf = (id: string) => `${id}, ${sideOf(Number(id))}`;
const face = (id: string, spent = false) => {
  const side = sideOf(Number(id));
  const high = side === 'high';
  return (
    <svg
      viewBox="0 0 60 84"
      className="d-face"
      data-side={side}
      data-spent={spent || undefined}
      aria-hidden="true"
    >
      <text x="30" y={high ? 64 : 42} textAnchor="middle">
        {id}
      </text>
      <path d={arrow(side, 30, high ? 19 : 64, 11)} />
    </svg>
  );
};

const FACES: CardFaces<string> = {
  draw: (id) => face(id),
  name: nameOf,
  back: 'Hidden card',
  className: 'd-card',
};

const cardsOn = (side: Call) => CARDS.filter((c) => sideOf(c) === side);

/** Faces for a hand that keeps its spent cards in place. */
const handFaces = (hand: number[]): CardFaces<string> => ({
  ...FACES,
  draw: (id) => face(id, !hand.includes(Number(id))),
  name: (id) => `${nameOf(id)}${hand.includes(Number(id)) ? '' : ', played'}`,
});

/** One seat's place on the table: its card, and under it what rides on that card. */
function Place({
  seat,
  card,
  children,
}: {
  seat: Seat;
  /** A number, `null` face down, or `undefined` for an empty place. */
  card: number | null | undefined;
  children?: ReactNode;
}) {
  const table = useTable();
  return (
    <div className="d-place" style={tint(seat)}>
      <span className="d-who">{table.name(seat)}</span>
      <div className="d-spot">
        {card === undefined && <Card slot small className="d-card" />}
        <Spread
          cards={card === undefined ? [] : [card === null ? null : String(card)]}
          faces={FACES}
          label={`${table.whose(seat)} card`}
        />
      </div>
      <div className="d-about">{children}</div>
    </div>
  );
}

function Called({ call, children }: { call: Call; children?: ReactNode }) {
  return (
    <span className="d-called">
      <Arrow call={call} />
      {children ?? NAME[call]}
    </span>
  );
}

function Gain({ to, points }: { to: Seat; points: number }) {
  const table = useTable();
  return (
    <span className="d-gain z-appear" style={tint(to)}>
      <b>+{points}</b>
      <span>{table.name(to)}</span>
    </span>
  );
}

/** What the viewer can win from a card still hidden. */
function Stake({ points, children }: { points: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="d-guess">{children}</span>
      <span className="d-gain" data-open>
        {typeof points === 'number' ? (
          <>
            <b>+{points}</b>
            <span>You</span>
          </>
        ) : (
          <span>{points}</span>
        )}
      </span>
    </>
  );
}

function Record({ rounds }: { rounds: Round[] }) {
  const table = useTable();
  const cell = (r: Round, s: Seat) => {
    const got = scores([r])[s];
    return (
      <span className="d-cell">
        <b className="d-mini" data-side={sideOf(r[s].card)}>
          {r[s].card}
        </b>
        <Called call={r[s].call}>{r[s].call}</Called>
        <em data-none={!got || undefined}>{got ? `+${got}` : '0'}</em>
      </span>
    );
  };
  const said = (r: Round, s: Seat) =>
    `${table.name(s)} hid ${r[s].card}, called ${r[s].call}, scored ${scores([r])[s]}`;
  return (
    <GameRecord>
      <Scorecard
        className="d-record"
        columns={[0, 1].map((s) => (
          <SeatTag key={s} seat={s}>
            {table.name(s)}
          </SeatTag>
        ))}
        rows={[
          ...rounds.map((r, i) => ({
            label: i + 1,
            value: [cell(r, 0), cell(r, 1)],
            name: `Round ${i + 1}: ${said(r, 0)}. ${said(r, 1)}.`,
          })),
          { label: 'Total', value: scores(rounds), total: true },
        ]}
      />
    </GameRecord>
  );
}

function news(got: number, gave: number, rival: string) {
  if (!gave) return `You took all ${got}.`;
  if (!got) return `${rival} took all ${gave}.`;
  return `You took ${got}, ${rival} took ${gave}.`;
}

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const { rounds, mine, ready } = state;
  const table = useTable();
  const send = useSend();
  const n = rounds.length;
  const [card, setCard] = useDraft<number | null>(null, n);
  const [nudge, setNudge] = useDraft('', n);

  // A round that just ended lands face down, then turns over.
  const turned = useReveal(n ? 1 : 0, n, 450, 0) === 1;
  const last: Round | undefined = rounds[n - 1];
  const rival = 1 - table.bottom;
  const hand = me === null ? [] : left(rounds, me);
  const mineFaces = handFaces(hand);
  const theirs = left(rounds, rival);
  const choosing = table.active && me !== null;
  const showing = !!last && card === null && !mine;
  const total = scores(turned || !last ? rounds : rounds.slice(0, -1));
  useKeepFocus(choosing && n);

  const hold = (c: number) => {
    setNudge('');
    setCard(c === card ? null : c);
  };
  const call = (c: Call) => {
    if (!choosing) return;
    if (card === null) setNudge('First pick a card to hide.');
    else send(() => move('pick', { card, call: c }));
  };
  useKeys(
    choosing
      ? (k, e) => {
          if (e.repeat) return;
          const key = k.toLowerCase();
          if (/^[1-8]$/.test(key) && hand.includes(Number(key))) hold(Number(key));
          else if (key === 'l') call('low');
          else if (key === 'h') call('high');
          else if (key === 'escape' && card !== null) hold(card);
          else return;
          return true;
        }
      : undefined,
  );

  const place = (s: Seat) => {
    if (showing) {
      if (!turned) return <Place key={s} seat={s} card={null} />;
      const caller = 1 - s;
      return (
        <Place key={s} seat={s} card={last[s].card}>
          <span className="d-guess">
            <span>{table.name(caller)}</span>called
            <Called call={last[caller].call}>{last[caller].call}</Called>
          </span>
          <Gain {...settle(last, s)} />
        </Place>
      );
    }
    if (me === null)
      return (
        <Place key={s} seat={s} card={ready[s] ? null : undefined}>
          <span className="d-guess">{ready[s] ? 'Ready' : 'Choosing…'}</span>
        </Place>
      );
    if (s === me) {
      const c = mine?.card ?? card;
      return (
        <Place key={s} seat={s} card={c ?? undefined}>
          <Stake points={c ?? 'You get its value'}>
            If <span>{table.name(rival)}</span> misses
          </Stake>
        </Place>
      );
    }
    return (
      <Place key={s} seat={s} card={ready[s] ? null : undefined}>
        <Stake points={BOUNTY}>If you call it right</Stake>
      </Place>
    );
  };

  const board = (
    <CardTable className="d-table" label={showing ? `Round ${n} revealed` : `Round ${n + 1}`}>
      <TableBar>
        <span>
          {showing && !result ? `Round ${n} result` : `Round ${n + (showing ? 0 : 1)} of ${ROUNDS}`}
        </span>
        <Meter label="Rounds played" hideLabel value={n} max={ROUNDS} />
      </TableBar>
      <div className="d-places">
        {place(0)}
        {place(1)}
      </div>
    </CardTable>
  );

  if (result) {
    return (
      <Board accent="stone" width={560} fill={false} className="double-call d-over">
        <Seats scores={total} />
        {last && board}
        {result.forfeit !== undefined && <Status done>The match ended early.</Status>}
        {n > 0 && turned && <Record rounds={rounds} />}
      </Board>
    );
  }

  const next = n === ROUNDS - 1 ? 'the last round' : `round ${n + 1}`;
  let hint: string;
  if (me === null) {
    const waiting = ready.indexOf(false);
    hint = ready.includes(true)
      ? `Waiting for ${table.name(waiting)}…`
      : 'Both players are choosing…';
  } else if (!choosing) hint = `You called ${mine?.call}. Waiting for ${table.name(rival)}…`;
  else if (nudge) hint = nudge;
  else if (card !== null) hint = `Now call ${table.whose(rival)} card.`;
  else if (showing) {
    const got = scores([last]);
    hint = turned
      ? `${news(got[me], got[rival], table.name(rival))} Pick a card for ${next}.`
      : 'Turning the cards over…';
  } else hint = 'Pick a card to hide, then call theirs.';

  return (
    <Board accent="stone" width={560} className="double-call">
      <Seats scores={total} />
      {board}
      {me !== null && (
        <>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
          <div className="d-hand" role="group" aria-label="Your hand">
            {CALLS.map((side) => (
              <div key={side} className="d-half">
                <span className="d-label">{NAME[side]}</span>
                <Hand
                  cards={cardsOn(side).map(String)}
                  faces={mineFaces}
                  layout="rack"
                  size={68}
                  label={`${NAME[side]} cards`}
                  onPlay={(c) => choosing && hold(Number(c))}
                  playable={(c) => choosing && hand.includes(Number(c))}
                  selected={(c) => (mine?.card ?? card) === Number(c)}
                  onRefuse={(c) => {
                    if (choosing) setNudge(`You already played the ${c}.`);
                  }}
                />
              </div>
            ))}
          </div>
          <div className="d-calls">
            <span className="d-label">Cards {table.name(rival)} has left</span>
            <Row columns={2}>
              {CALLS.map((side) => {
                const open = cardsOn(side).filter((c) => theirs.includes(c));
                return (
                  <Tile
                    key={side}
                    className="d-call"
                    selected={mine ? mine.call === side : undefined}
                    disabled={!choosing}
                    onClick={() => call(side)}
                    label={`Call ${side}. ${table.say(rival, 'have', 'has')} ${open.length ? open.join(', ') : 'none'} left.`}
                    caption={
                      <span className="d-left">
                        {cardsOn(side).map((c) => (
                          <i key={c} data-gone={!open.includes(c) || undefined}>
                            {c}
                          </i>
                        ))}
                      </span>
                    }
                  >
                    <Called call={side}>Call {side}</Called>
                  </Tile>
                );
              })}
            </Row>
          </div>
        </>
      )}
      <Status className="d-hint">{hint}</Status>
    </Board>
  );
}
