import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Card,
  CardChip,
  CardTable,
  cardName,
  defineGame,
  type PlayingCard,
  rankLabel,
  rankValue,
  Seats,
  Status,
  SuitMark,
  seatColor,
  suitName,
  suitOf,
  suitSymbol,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  after,
  type Deal,
  LIMIT,
  left,
  ORDER,
  outcome,
  over,
  type Pick,
  points,
  ROUNDS,
  start,
  suitIndex,
  take,
  totals,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Sidegift',
  description: `Take a card and give away the next. Fill each suit up to ${LIMIT}, never over.`,
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    take(s, card: PlayingCard, { seat, random }) {
      take(s, seat, card, random);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => ['take', choose(s, seat, strength, random)],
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

interface Place {
  col: number;
  row: number;
  /** Which way the ring runs on: right, down, left, up. */
  dir: number;
}

/** Places around a frame, clockwise from the top left. */
function frame(wide: number, tall: number): Place[] {
  const out: Place[] = [];
  for (let c = 0; c < wide - 1; c++) out.push({ col: c, row: 0, dir: 0 });
  for (let r = 0; r < tall - 1; r++) out.push({ col: wide - 1, row: r, dir: 1 });
  for (let c = wide - 1; c > 0; c--) out.push({ col: c, row: tall - 1, dir: 2 });
  for (let r = tall - 1; r > 0; r--) out.push({ col: 0, row: r, dir: 3 });
  return out;
}
const WIDE = frame(6, 4);
const NARROW = frame(5, 5);
const spot = (at: number) => ({
  '--i': at,
  '--c': WIDE[at].col + 1,
  '--r': WIDE[at].row + 1,
  '--d': `${WIDE[at].dir * 90}deg`,
  '--nc': NARROW[at].col + 1,
  '--nr': NARROW[at].row + 1,
  '--nd': `${NARROW[at].dir * 90}deg`,
});

const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;
const short = (c: PlayingCard) => `${rankLabel(c)}${suitSymbol(suitOf(c))}`;

function Arrow() {
  return (
    <svg className="g-arrow" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/** Whether the latest press came from a finger, which can't hover to preview. */
function useTouch() {
  const touch = useRef(false);
  useEffect(() => {
    const on = new AbortController();
    const o = { signal: on.signal, capture: true };
    document.addEventListener('pointerdown', (e) => (touch.current = e.pointerType !== 'mouse'), o);
    document.addEventListener('keydown', () => (touch.current = false), o);
    return () => on.abort();
  }, []);
  return touch;
}

function Tally({
  seat,
  sums,
  next,
  got,
}: {
  seat: number;
  sums: number[];
  next: number[] | null;
  got: PlayingCard | null;
}) {
  const table = useTable();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      className="g-tally"
      role="group"
      aria-label={`${table.whose(seat)} suits`}
      style={tint(seat)}
    >
      <div className="g-who">
        <span className="g-name">{table.name(seat)}</span>
        {got && <CardChip key={got} card={got} />}
        <b>{points(sums)}</b>
      </div>
      {ORDER.map((suit, i) => {
        const now = sums[i];
        const then = next ? next[i] : now;
        const moved = then !== now;
        const bust = then > LIMIT;
        return (
          <div
            key={suit}
            className="g-suit"
            role="img"
            aria-label={`${suitName(suit)} ${now}${now > LIMIT ? ', bust' : ''}`}
            data-bust={bust || undefined}
            data-full={then === LIMIT || undefined}
            data-moved={moved || undefined}
            style={{ '--fill': Math.min(1, then / LIMIT) } as CSSProperties}
          >
            <SuitMark suit={suit} />
            <b key={now} className={now ? 'z-bump' : undefined}>
              {then}
            </b>
            <i />
          </div>
        );
      })}
    </div>
  );
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const touch = useTouch();
  const ringRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useDraft<number | null>(null);
  const [held, setHeld] = useDraft<number | null>(null);
  // A finished round stays on screen until this viewer moves on.
  const [seen, setSeen] = useState(state.round);
  const reviewing = seen < state.round && !!state.before && !result;
  const round = reviewing ? state.round - 1 : state.round;
  const deal: Deal = reviewing ? state.before! : state;
  const pace = usePace(deal.picks, round, 700);
  const shown: Deal = { ring: deal.ring, picks: deal.picks.slice(0, pace.shown) };
  const { ring, picks } = shown;
  const open = left(shown);
  const last: Pick | undefined = picks[picks.length - 1];
  const sums = totals(shown);
  const closed = over(shown);
  const can = table.active && !reviewing && !pace.busy && !closed;
  const turn = state.turn;
  const near = table.bottom;
  const far = 1 - near;
  useKeepFocus((can || reviewing) && `${round}.${picks.length}`);

  const aim = can ? (held ?? hover) : null;
  const pick: Pick | null =
    aim !== null && open.includes(aim) ? { seat: turn, at: aim, gift: after(open, aim) } : null;
  const next = pick ? totals({ ring, picks: [...picks, pick] }) : null;

  const play = (at: number) => {
    setHeld(null);
    setHover(null);
    send(() => move('take', ring[at]));
  };
  const press = (at: number) => {
    if (!can) return;
    if (held === at || !touch.current) play(at);
    else setHeld(at);
  };

  const focus = (at: number) => {
    ringRef.current?.querySelector<HTMLElement>(`[data-at="${at}"] button`)?.focus();
    setHover(at);
  };
  const step = (from: number, by: number) =>
    open[(open.indexOf(from) + by + open.length) % open.length];
  const way = (k: string) =>
    k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
  useKeys((k) => {
    if (k === 'Escape' && held !== null) {
      setHeld(null);
      return true;
    }
    if (can && way(k)) {
      focus((last && open.find((i) => i > last.gift)) ?? open[0]);
      return true;
    }
  });
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-at]');
    const by = way(e.key);
    if (!at || !by || !can) return;
    e.preventDefault();
    focus(step(Number(at.dataset.at), by));
  };
  const placeOf = (t: EventTarget) => {
    const at = (t as HTMLElement).closest?.<HTMLElement>('[data-at][data-open]');
    return at ? Number(at.dataset.at) : null;
  };

  const got = (p: Pick, seat: number) => ring[p.seat === seat ? p.at : p.gift];
  const owner = (p: Pick | null | undefined, at: number) =>
    !p ? null : p.at === at ? p.seat : p.gift === at ? 1 - p.seat : null;
  const low = (seat: number, text: string) =>
    table.name(seat) === 'You' ? text[0].toLowerCase() + text.slice(1) : text;
  const busts = (p: Pick, then: number[][], past: boolean) =>
    [p.seat, 1 - p.seat]
      .map((seat) => {
        const c = got(p, seat);
        const t = then[seat][suitIndex(c)];
        if (t <= LIMIT || t - rankValue(c) > LIMIT) return '';
        return ` ${table.whose(seat)} ${suitName(suitOf(c))} ${past ? 'busted' : 'bust'}.`;
      })
      .join('');
  const tell = (p: Pick, past: boolean) => {
    const other = 1 - p.seat;
    const a = table.say(p.seat, past ? 'took' : 'take', past ? 'took' : 'takes');
    const b = low(other, table.say(other, past ? 'got' : 'get', past ? 'got' : 'gets'));
    return `${a} ${short(ring[p.at])} and ${b} ${short(ring[p.gift])}.`;
  };
  const news = last ? tell(last, true) + busts(last, sums, true) : '';

  const earlier = state.banked.slice(0, round);
  const scores = [0, 1].map((s) => earlier.reduce((a, r) => a + r[s], 0) + points(sums[s]));
  const latest = pick ?? last;

  let hint: string;
  if (result && !closed) hint = 'The match ended early.';
  else if (result) hint = `${scores[near]} to ${scores[far]} after two rounds.`;
  else if (closed)
    hint = `${news} ${table.say((round + 1) % 2, 'start', 'starts')} the next round.`;
  else if (pace.busy) hint = news || `${table.name(pace.next ?? turn)} is playing…`;
  else if (!can) hint = news ? `${news} ${table.waiting}` : table.waiting;
  else if (pick && next)
    hint = tell(pick, false) + busts(pick, next, false) + (held !== null ? ' Tap again.' : '');
  else if (!last)
    hint = `${table.turnOf(turn)} Take any card. The next one clockwise goes to ${low(1 - turn, table.name(1 - turn))}.`;
  else hint = `${news} ${table.turnOf(turn)}`;

  // Empty places between the card taken and the card given.
  const between = (at: number) => {
    if (!pick) return false;
    const n = ring.length;
    return (at - pick.at + n) % n < (pick.gift - pick.at + n) % n;
  };

  return (
    <Board accent="lilac" width={580} className="sidegift">
      <Seats
        scores={scores}
        turn={reviewing || pace.busy ? (pace.next !== null ? [pace.next] : []) : undefined}
      />
      <CardTable label="Table" className="g-table">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div
          ref={ringRef}
          className="g-ring"
          role="group"
          aria-label="Ring of cards"
          data-live={can || undefined}
          data-closed={closed || undefined}
          onKeyDown={onKey}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse') return;
            const at = placeOf(e.target);
            if (at !== hover) setHover(at);
          }}
          onPointerLeave={() => setHover(null)}
          onFocus={(e) => {
            const at = placeOf(e.target);
            if (at !== null && (e.target as HTMLElement).matches(':focus-visible')) setHover(at);
          }}
          onBlur={() => setHover(null)}
        >
          {ring.map((card, at) => {
            const live = open.includes(at);
            const from = live ? pick : closed ? picks.find((p) => owner(p, at) !== null) : last;
            const seat = owner(from, at);
            const role = live && seat !== null ? (seat === turn ? 'take' : 'give') : undefined;
            const path = !live && between(at);
            return (
              <div
                key={`${round}.${at}`}
                className="g-place"
                data-at={at}
                data-open={live || undefined}
                data-role={role}
                data-was={(!live && seat !== null) || undefined}
                data-path={path || undefined}
                style={{ ...spot(at), ...(seat !== null && tint(seat)) } as CSSProperties}
              >
                {live ? (
                  <Card
                    card={card}
                    small
                    label={`${cardName(card)}. Gives away the ${cardName(ring[after(open, at)]).toLowerCase()}`}
                    onClick={() => press(at)}
                  />
                ) : seat !== null && !path ? (
                  <Card
                    card={card}
                    small
                    label={`${cardName(card)}, with ${low(seat, table.name(seat))}`}
                  />
                ) : (
                  <Card slot small>
                    <Arrow />
                  </Card>
                )}
                {role && (
                  <em className="g-role" aria-hidden="true">
                    {role === 'take' ? 'Take' : 'Give'}
                  </em>
                )}
              </div>
            );
          })}
          <div className="g-middle">
            <Tally
              seat={far}
              sums={sums[far]}
              next={next?.[far] ?? null}
              got={latest ? got(latest, far) : null}
            />
            <div className="g-hub">
              <span>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 12a8 8 0 1 1-2.6-5.9M18 2v4.5h-4.5" />
                </svg>
                Round {round + 1} of {ROUNDS}
              </span>
              {reviewing && closed ? (
                <Button primary onClick={() => setSeen(state.round)}>
                  Next round
                </Button>
              ) : (
                <small>A suit over {LIMIT} scores 0</small>
              )}
            </div>
            <Tally
              seat={near}
              sums={sums[near]}
              next={next?.[near] ?? null}
              got={latest ? got(latest, near) : null}
            />
          </div>
        </div>
      </CardTable>
      <Status className="g-hint" turn={can && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
