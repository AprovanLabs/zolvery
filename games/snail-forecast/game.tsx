import { type CSSProperties, useRef } from 'react';
import {
  Board,
  Button,
  countOf,
  defineGame,
  Figure,
  Row,
  type Seat,
  Seats,
  Status,
  Steady,
  Tile,
  Token,
  useBeat,
  useBoardMotion,
  useConfirm,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecap,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Emblem, Snail } from './art';
import { choose } from './bot';
import {
  advance,
  backers,
  copy,
  crawl,
  FINISH,
  type Finished,
  forecast,
  isOpen,
  leader,
  mustCall,
  NAMES,
  type News,
  order,
  outcome,
  over,
  placeOf,
  RACES,
  type Race,
  ROW,
  ridersOf,
  SNAILS,
  type State,
  type Step,
  scores,
  stackAt,
  start,
  TIERS,
  type Track,
  worthFor,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Snail Forecast',
  description: 'Forecast the winner of a snail race, then nudge the snails to make it come true.',
  seats: [2, 4],
  settings: {
    races: {
      type: 'choice',
      label: 'Races',
      options: [
        { value: '1', label: '1 race' },
        { value: '2', label: '2 races' },
        { value: '3', label: '3 races' },
      ],
      default: String(RACES),
    },
  },
  setup: ({ seats, random, settings }) => start(seats, random, Number(settings.races) || RACES),
  turn: (s) => (over(s) ? [] : s.turn),
  moves: {
    forecast(s, snail: number) {
      forecast(s, snail);
    },
    crawl(s, i: number, { random }) {
      return advance(s, i, random);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => choose(s, strength, random),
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

const ROWS = Math.ceil((FINISH + 1) / ROW);
const STEPS = Array.from({ length: FINISH + 1 }, (_, i) => i);
const ALL = NAMES.map((_, i) => i);
const PLACES = ['1st', '2nd', '3rd', '4th'];

// The track is drawn in a box this size, climbing from the bottom left.
const W = 120;
const H = 80;
const GUTTER = 13;
const CELL = (W - GUTTER - 4) / ROW;
const TALL = H / ROWS;
const SIZE = 19;
const HIGH = (SIZE * 46) / 60;

const rowOf = (step: number) => Math.floor(step / ROW);
const leftward = (step: number) => rowOf(step) % 2 === 1;
const colOf = (step: number) => (leftward(step) ? ROW - 1 - (step % ROW) : step % ROW);
const xOf = (col: number) => GUTTER + col * CELL + CELL / 2;
const groundOf = (row: number) => H - row * TALL - 3.5;

const pct = (x: number, y: number, w: number, h: number): CSSProperties => ({
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
});

function spot(step: number, level: number, height: number) {
  const rise = height > 3 ? 4.8 : height > 2 ? 6 : 7.5;
  const lean = (leftward(step) ? 1 : -1) * level * 0.8;
  return pct(
    xOf(colOf(step)) - SIZE / 2 + lean,
    groundOf(rowOf(step)) - HIGH - level * rise + 1.2,
    SIZE,
    HIGH,
  );
}
const place = (step: number, level: number) => step * SNAILS + level;

const PATH = (() => {
  const l = xOf(0);
  const r = xOf(ROW - 1);
  const bend = 11;
  let d = `M${l - 5} ${groundOf(0)}`;
  for (let row = 0; row < ROWS; row++) {
    const back = row % 2 === 1;
    const x = back ? l : r;
    const out = back ? x - bend : x + bend;
    d += `H${x}`;
    if (row < ROWS - 1)
      d += `C${out} ${groundOf(row)} ${out} ${groundOf(row + 1)} ${x} ${groundOf(row + 1)}`;
  }
  return d;
})();

const withRiders = (riders: number[]) =>
  riders.length === 0
    ? ''
    : riders.length === 1
      ? ` carrying ${NAMES[riders[0]]}`
      : ` carrying ${riders.length} snails`;

function tell(e: News) {
  if ('call' in e) return `Forecast: ${NAMES[e.call]} for ${e.worth}.`;
  return `${NAMES[e.snail]} moved ${e.to - e.from}${withRiders(e.riders)}.`;
}

function describe(t: Track, [snail, steps]: Step) {
  const after = copy(t);
  const to = crawl(after, snail, steps);
  const riders = ridersOf(t, snail);
  const top = riders.length ? riders[riders.length - 1] : snail;
  if (to === FINISH) return `${NAMES[top]} wins the race!`;
  const under = stackAt(t, to);
  const how = riders.length
    ? ` carries ${riders.length === 1 ? NAMES[riders[0]] : riders.length}`
    : under.length
      ? ` climbs on ${NAMES[under[under.length - 1]]}`
      : '';
  const rank = `${NAMES[top]} ${PLACES[placeOf(after, top)]}.`;
  return how ? `${NAMES[snail]}${how}. ${rank}` : rank;
}

function Course({
  race,
  last,
  aim,
  finished,
}: {
  race: Race;
  last: News | null;
  aim: Step | null;
  finished: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const moved = last && 'snail' in last ? last : null;
  const paths = moved
    ? [moved.snail, ...moved.riders].map((k, i) => {
        const from = stackAt(race, moved.from).length + i;
        const out: number[] = [];
        for (let s = moved.from; s < moved.to; s++) out.push(place(s, from));
        out.push(place(moved.to, race.up[k]));
        return out;
      })
    : undefined;
  useBoardMotion(ref, paths, { together: true });

  const heights = STEPS.map((s) => stackAt(race, s).length);
  const after = aim ? copy(race) : null;
  const to = aim && after ? crawl(after, aim[0], aim[1]) : -1;
  const going = aim ? [aim[0], ...ridersOf(race, aim[0])] : [];
  const lead = leader(race);
  const ranked = order(race);
  const piece = (k: number, step: number, real: boolean) => (
    <div
      className="sf-piece"
      data-piece={real ? `snail${k}` : undefined}
      data-left={leftward(step) || undefined}
      data-going={(real && going.includes(k)) || undefined}
    >
      <Snail snail={k} backers={backers(race, k)} />
    </div>
  );

  return (
    <div
      ref={ref}
      className="sf-track"
      role="img"
      aria-label={`Race order: ${ranked.map((k) => `${NAMES[k]} on step ${race.at[k]}`).join(', ')}. The finish is step ${FINISH}.`}
    >
      <svg className="sf-path" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <path d={PATH} className="sf-road" />
        <path d={PATH} className="sf-trail" />
        {aim && (
          <polyline
            className="sf-ahead"
            points={STEPS.slice(race.at[aim[0]], to + 1)
              .map((n) => `${xOf(colOf(n))},${groundOf(rowOf(n))}`)
              .join(' ')}
          />
        )}
        {STEPS.map((s) => (
          <circle
            key={s}
            cx={xOf(colOf(s))}
            cy={groundOf(rowOf(s))}
            r={s === to || (!aim && moved?.to === s) ? 2.3 : 1.5}
            data-aim={s === to || undefined}
            data-last={(!aim && moved?.to === s) || undefined}
          />
        ))}
        {TIERS.map((t, row) => (
          <g
            key={t.from}
            className="sf-tier"
            data-now={(!finished && rowOf(lead) === row) || undefined}
          >
            <circle cx="5" cy={groundOf(row) - 6} r="4.6" />
            <text x="5" y={groundOf(row) - 6} dy="0.36em">
              {t.worth}
            </text>
          </g>
        ))}
      </svg>
      {!heights[FINISH] && to !== FINISH && (
        <span
          className="sf-flag"
          style={pct(xOf(colOf(FINISH)) - 4, groundOf(rowOf(FINISH)) - 11.5, 9, 9)}
        >
          <Figure name="flag" color="var(--z-ink)" />
        </span>
      )}
      {STEPS.flatMap((s) =>
        ALL.map((level) => {
          const k = race.at.findIndex((a, i) => a === s && race.up[i] === level);
          return (
            <div
              key={place(s, level)}
              className="sf-spot"
              data-place={place(s, level)}
              data-won={(finished && k === ranked[0]) || undefined}
              style={{
                ...spot(s, level, heights[s]),
                zIndex: level + 1 + (ROWS - rowOf(s)) * 5 + (moved?.to === s ? 20 : 0),
              }}
            >
              {k >= 0 && piece(k, s, true)}
            </div>
          );
        }),
      )}
      {after &&
        going.map((k) => (
          <div
            key={k}
            className="sf-spot sf-ghost"
            style={{
              ...spot(to, after.up[k], stackAt(after, to).length),
              zIndex: 60 + after.up[k],
            }}
          >
            {piece(k, to, false)}
          </div>
        ))}
    </div>
  );
}

function Marks({ seats }: { seats: Seat[] }) {
  return seats.map((s) => <Token key={s} seat={s} marked size={15} />);
}

export default function View({ state: s, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const recap = useRecap(s.done.length);
  const ended = over(s);
  const held = ended ? s.done.length - 1 : result ? null : recap.at;
  const past: Finished | null = held === null ? null : s.done[held];
  const race: Race = past ?? s;
  const number = (held ?? s.done.length) + 1;

  const beat = useBeat<State>(s, (was, now) => {
    const e = now.last;
    if (!e || now.done.length > was.done.length) return null;
    if (e.by === me && !table.shared) return null;
    return 'call' in e ? { by: e.by, text: tell(e) } : { by: e.by, text: tell(e), hold: false };
  });

  const live = table.active && !past && !beat.busy;
  const [error, setError] = useDraft('');
  const [pick, setPick] = useDraft<number | null>(null);
  const [hover, setHover] = useDraft<number | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus((live || (!!past && !ended)) && `${seq}:${held}`);

  const forced = live && mustCall(s);
  const canCall = live && !s.calls[s.turn];
  const canMove = live && !forced;
  const go = useConfirm<number>((i) => send(() => move('crawl', i)));
  const call = (k: number) => {
    if (!canCall || !isOpen(s, k)) return;
    go.clear();
    if (pick === k) send(() => move('forecast', k));
    else setPick(k);
  };
  const aimed = canMove ? (go.held ?? hover) : null;
  const picking = live ? pick : null;

  useKeys((key, e) => {
    if (e.repeat) return;
    if (past && !ended && key === 'Enter') {
      recap.next();
      return true;
    }
    if (!live) return;
    const k = Number(key) - 1;
    if (key.length === 1 && k >= 0 && k < SNAILS) {
      const i = s.offer.findIndex((o) => o[0] === k);
      if (forced) call(k);
      else if (i >= 0) send(() => move('crawl', i));
      return true;
    }
    if ((key === 'f' || key === 'F') && canCall) {
      const open = ALL.filter((n) => isOpen(s, n));
      const n = open[(open.indexOf(pick ?? -1) + 1) % open.length];
      go.clear();
      setPick(n);
      // Enter then confirms the forecast just chosen.
      document.querySelectorAll<HTMLElement>('.sf-call')[n]?.focus();
      return true;
    }
    if (key === 'Enter' && pick !== null) {
      call(pick);
      return true;
    }
    if (key === 'Escape' && pick !== null) {
      setPick(null);
      return true;
    }
  });

  const totals = scores(held === null ? s : { ...s, done: s.done.slice(0, held + 1) });
  const notes = race.calls.map((c, i) =>
    c ? (
      <span className="sf-note">
        <Emblem snail={c.snail} />
        <span className="z-hidden">{NAMES[c.snail]} </span>
        {past ? `+${past.points[i]}` : c.worth}
      </span>
    ) : (
      'Undecided'
    ),
  );

  const fresh = s.last && (s.moves > 0 || s.calls.some(Boolean)) ? s.last : null;
  let hint: string;
  if (past) {
    const [a, b] = order(past);
    hint = `${NAMES[a]} wins, with ${NAMES[b]} second.`;
  } else if (result) hint = 'The match ended early.';
  else if (!live) hint = fresh ? tell(fresh) : table.waiting;
  else if (picking !== null)
    hint = `Again to forecast ${NAMES[picking]} for ${countOf(worthFor(s, picking))}.`;
  else if (aimed !== null)
    hint = `${describe(s, s.offer[aimed])}${go.held !== null ? ' Tap again.' : ''}`;
  else if (forced) hint = 'Last chance to forecast a winner.';
  else if (canCall) hint = 'Forecast a winner, or move a snail.';
  else hint = 'Choose a snail to move.';

  const last = past ? (held === s.done.length - 1 ? s.last : null) : s.moves ? s.last : null;

  return (
    <Board accent="stone" width={480} className="sf">
      <Seats
        scores={totals}
        notes={notes}
        beat={past ? undefined : beat}
        turn={past && !ended ? [] : undefined}
      />
      <div className="sf-course z-grow">
        <span className="sf-race">{s.races > 1 ? `Race ${number} of ${s.races}` : ''}</span>
        <Course
          key={number}
          race={race}
          last={last}
          aim={aimed === null ? null : s.offer[aimed]}
          finished={!!past}
        />
      </div>
      <Status
        error={!!error}
        tone={past ? 'good' : picking !== null || go.held !== null || forced ? 'hold' : undefined}
        turn={live ? s.turn : !past && fresh ? fresh.by : null}
        beat={past || picking !== null || aimed !== null ? undefined : beat}
        className="sf-status"
      >
        {error || hint}
      </Status>
      <div className="sf-desk">
        <Row columns={SNAILS}>
          {ALL.map((k) => {
            const on = backers(race, k);
            const can = canCall && isOpen(s, k);
            const who = on.map((i) => `${table.whose(i)} forecast for ${race.calls[i]!.worth}`);
            const said = [NAMES[k], PLACES[placeOf(race, k)], ...who].join(', ');
            return (
              <Tile
                key={k}
                className="sf-call"
                selected={can ? picking === k : undefined}
                onClick={can ? () => call(k) : undefined}
                label={can ? `Forecast ${said}. Worth ${countOf(worthFor(s, k))}` : said}
                caption={
                  <span className="sf-sub">
                    {past ? (
                      PLACES[placeOf(race, k)]
                    ) : picking === k ? (
                      `Lock ${worthFor(s, k)}`
                    ) : (
                      <>
                        <Marks seats={on} />
                        {can ? `${worthFor(s, k)}${on.length ? '' : ' pts'}` : !on.length && '–'}
                      </>
                    )}
                  </span>
                }
              >
                <span className="sf-name">
                  <Emblem snail={k} />
                  {NAMES[k]}
                </span>
              </Tile>
            );
          })}
        </Row>
        <Steady height={72} className="sf-lower">
          {past ? (
            !ended && (
              <Button primary onClick={recap.next}>
                Start race {number + 1}
              </Button>
            )
          ) : (
            <>
              <Row columns={SNAILS}>
                {ALL.map((k) => {
                  const i = s.offer.findIndex((o) => o[0] === k);
                  if (i < 0) return <span key={k} className="sf-move" data-none />;
                  const steps = s.offer[i][1];
                  return (
                    <button
                      key={k}
                      type="button"
                      className="sf-move"
                      disabled={!canMove}
                      data-held={go.held === i || undefined}
                      aria-label={`Move ${NAMES[k]} ${countOf(steps, 'step')}`}
                      onClick={() => {
                        setPick(null);
                        go.press(i);
                      }}
                      onPointerMove={(e) => e.pointerType === 'mouse' && hover !== i && setHover(i)}
                      onPointerLeave={() => setHover(null)}
                      onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHover(i)}
                      onBlur={() => setHover(null)}
                    >
                      <span key={s.moves} className="z-appear">
                        +{steps}
                      </span>
                    </button>
                  );
                })}
              </Row>
              <div
                className="sf-next"
                role="img"
                aria-label={`Moves next turn: ${s.next.map(([k, d]) => `${NAMES[k]} ${d}`).join(', ')}`}
              >
                <Row columns={SNAILS}>
                  {ALL.map((k) => {
                    const o = s.next.find(([n]) => n === k);
                    return (
                      <span key={k}>
                        {o ? (
                          <>
                            Next <b>+{o[1]}</b>
                          </>
                        ) : (
                          '–'
                        )}
                      </span>
                    );
                  })}
                </Row>
              </div>
            </>
          )}
        </Steady>
      </div>
    </Board>
  );
}
