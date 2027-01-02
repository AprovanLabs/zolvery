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
  TableBar,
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
import { Stone } from './art';
import { choose } from './bot';
import { type Box, groundOf, H, PAD, PATH, path, STEPS, spot, tagAt, W, xOf, yOf } from './layout';
import {
  above,
  advance,
  backers,
  call,
  copy,
  FINISH,
  type Finished,
  isOpen,
  leader,
  leftward,
  mustCall,
  NAMES,
  type News,
  order,
  outcome,
  over,
  placeOf,
  ROUNDS,
  type Round,
  rowOf,
  STONES,
  type State,
  type Step,
  scores,
  slide,
  stackAt,
  start,
  TIERS,
  type Track,
  worthFor,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Cairn Call',
  description:
    'Call which of four stacking stones will reach the flag first, then nudge them along to make it come true.',
  seats: [2, 4],
  settings: {
    rounds: {
      type: 'choice',
      label: 'Rounds',
      options: [
        { value: '1', label: '1 round' },
        { value: '2', label: '2 rounds' },
        { value: '3', label: '3 rounds' },
      ],
      default: String(ROUNDS),
    },
  },
  setup: ({ seats, random, settings }) => start(seats, random, Number(settings.rounds) || ROUNDS),
  turn: (s) => (over(s) ? [] : s.turn),
  moves: {
    call(s, stone: number) {
      call(s, stone);
    },
    slide(s, i: number, { random }) {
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

const ALL = NAMES.map((_, i) => i);
const PLACES = ['1st', '2nd', '3rd', '4th'];
const TRAIL = path();

const pct = ({ x, y, w, h }: Box): CSSProperties => ({
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
});
const place = (step: number, level: number) => step * STONES + level;
const carried = (load: number[]) => (load.length === 1 ? NAMES[load[0]] : `${load.length} stones`);

function tell(e: News) {
  if ('call' in e) return `Called ${NAMES[e.call]} for ${e.worth}.`;
  return `${NAMES[e.stone]} moved ${e.to - e.from}${e.load.length ? ` carrying ${carried(e.load)}` : ''}.`;
}

function describe(t: Track, [stone, steps]: Step) {
  const after = copy(t);
  const to = slide(after, stone, steps);
  const load = above(t, stone);
  const top = load.length ? load[load.length - 1] : stone;
  if (to === FINISH) return `${NAMES[top]} wins the round!`;
  const under = stackAt(t, to);
  const how = load.length
    ? ` carries ${carried(load)}`
    : under.length
      ? ` lands on ${NAMES[under[under.length - 1]]}`
      : '';
  const rank = `${NAMES[top]} ${PLACES[placeOf(after, top)]}.`;
  return how ? `${NAMES[stone]}${how}. ${rank}` : rank;
}

function Tag({ x, y, w, h }: Box) {
  return (
    <g className="z-appear">
      <rect x={x} y={y} width={w} height={h} rx={h / 2} />
      <text x={x + w / 2} y={y + h / 2} dy="0.36em">
        {PLACES[0]}
      </text>
    </g>
  );
}

function Course({
  round,
  last,
  aim,
  finished,
}: {
  round: Round;
  last: News | null;
  aim: Step | null;
  finished: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const moved = last && 'stone' in last ? last : null;
  const paths = moved
    ? [moved.stone, ...moved.load].map((k, i) => {
        const from = stackAt(round, moved.from).length + i;
        const out: number[] = [];
        for (let s = moved.from; s < moved.to; s++) out.push(place(s, from));
        out.push(place(moved.to, round.up[k]));
        return out;
      })
    : undefined;
  useBoardMotion(ref, paths, { together: true });

  const after = aim ? copy(round) : null;
  const to = aim && after ? slide(after, aim[0], aim[1]) : -1;
  const going = aim ? [aim[0], ...above(round, aim[0])] : [];
  const lead = leader(round);
  const ranked = order(round);
  const shown = after ?? round;
  const first = order(shown)[0];
  const tag = shown.up[first] > 0 ? tagAt(shown.at[first], shown.up[first], !!after) : null;
  const piece = (k: number, real: boolean) => (
    <div
      className="cc-piece"
      data-piece={real ? `stone${k}` : undefined}
      data-going={(real && going.includes(k)) || undefined}
    >
      <Stone stone={k} backers={backers(round, k)} />
    </div>
  );

  return (
    <div
      ref={ref}
      className="cc-track"
      role="img"
      aria-label={`Standings: ${ranked.map((k) => `${NAMES[k]} on step ${round.at[k]}`).join(', ')}. The finish is step ${FINISH}.`}
    >
      <svg className="cc-path" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <path d={TRAIL} className="cc-trail" strokeWidth={PATH * 2 + 2} />
        {aim && (
          <path d={path(round.at[aim[0]], to)} className="cc-ahead" strokeWidth={PATH * 2 + 2} />
        )}
        {STEPS.map((s) => {
          const held = round.at.includes(s);
          const dir = leftward(s) ? -1 : 1;
          return (
            <g key={s}>
              <rect
                className="cc-pad"
                x={xOf(s) - PAD / 2}
                y={yOf(s) - PATH + 0.5}
                width={PAD}
                height={PATH * 2 - 1}
                rx={PATH}
                data-aim={s === to || undefined}
                data-held={held || undefined}
                data-last={(!aim && moved?.to === s) || undefined}
              />
              {!held && s !== FINISH && s !== to && (
                <path
                  className="cc-way"
                  d={`M${xOf(s) - dir * 3} ${yOf(s) - 24}l${dir * 6} 5.5 ${-dir * 6} 5.5`}
                />
              )}
            </g>
          );
        })}
        {TIERS.map((t, row) => (
          <g
            key={t.from}
            className="cc-tier"
            data-now={(!finished && rowOf(lead) === row) || undefined}
          >
            <circle cx="14" cy={groundOf(row) - 20} r="12.5" />
            <text x="14" y={groundOf(row) - 20} dy="0.36em">
              {t.worth}
            </text>
          </g>
        ))}
      </svg>
      {!round.at.includes(FINISH) && to !== FINISH && (
        <span
          className="cc-flag"
          style={pct({ x: xOf(FINISH) - 13, y: yOf(FINISH) - 38, w: 28, h: 28 })}
        >
          <Figure name="flag" color="var(--z-ink)" />
        </span>
      )}
      {STEPS.flatMap((s) =>
        ALL.map((level) => {
          const k = round.at.findIndex((a, i) => a === s && round.up[i] === level);
          return (
            <div
              key={place(s, level)}
              className="cc-spot"
              data-place={place(s, level)}
              data-won={(finished && k === ranked[0]) || undefined}
              style={{ ...pct(spot(s, level)), zIndex: moved?.to === s ? 2 : 1 }}
            >
              {k >= 0 && piece(k, true)}
            </div>
          );
        }),
      )}
      {after &&
        going.map((k) => (
          <div
            key={k}
            className="cc-spot cc-ghost"
            style={{ ...pct(spot(to, after.up[k])), zIndex: 3 }}
          >
            {piece(k, false)}
          </div>
        ))}
      {tag && (
        <svg
          key={`${shown.at[first]}:${shown.up[first]}`}
          className="cc-path cc-first"
          data-late={(!after && !!moved) || undefined}
          viewBox={`0 0 ${W} ${H}`}
          aria-hidden="true"
        >
          <Tag {...tag} />
        </svg>
      )}
    </div>
  );
}

function Marks({ seats }: { seats: Seat[] }) {
  return seats.map((s) => <Token key={s} seat={s} marked size={15} />);
}

export default function View({ state: s, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const recap = useRecap(s.done.length, { label: (at) => `Start round ${at + 2}` });
  const ended = over(s);
  const held = ended ? s.done.length - 1 : result ? null : recap.at;
  const past: Finished | null = held === null ? null : s.done[held];
  const round: Round = past ?? s;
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
  const go = useConfirm<number>((i) => send(() => move('slide', i)));
  const back = (k: number) => {
    if (!canCall || !isOpen(s, k)) return;
    go.clear();
    if (pick === k) send(() => move('call', k));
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
    if (key.length === 1 && k >= 0 && k < STONES) {
      const i = s.offer.findIndex((o) => o[0] === k);
      if (forced) back(k);
      else if (i >= 0) send(() => move('slide', i));
      return true;
    }
    if ((key === 'c' || key === 'C') && canCall) {
      const open = ALL.filter((n) => isOpen(s, n));
      const n = open[(open.indexOf(pick ?? -1) + 1) % open.length];
      go.clear();
      setPick(n);
      // Enter then confirms the call just chosen.
      document.querySelectorAll<HTMLElement>('.cc-call')[n]?.focus();
      return true;
    }
    if (key === 'Enter' && pick !== null) {
      back(pick);
      return true;
    }
    if (key === 'Escape' && pick !== null) {
      setPick(null);
      return true;
    }
  });

  const totals = scores(held === null ? s : { ...s, done: s.done.slice(0, held + 1) });
  const notes = round.calls.map((c, i) =>
    c ? (
      <span className="cc-note">
        <Stone stone={c.stone} backers={[i]} />
        <span className="z-hidden">{NAMES[c.stone]} </span>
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
    hint = `Again to call ${NAMES[picking]} for ${countOf(worthFor(s, picking))}.`;
  else if (aimed !== null)
    hint = `${describe(s, s.offer[aimed])}${go.held !== null ? ' Tap again.' : ''}`;
  else if (forced) hint = 'Last chance to call a winner.';
  else if (canCall) hint = 'Call a winner, or move a stone.';
  else hint = 'Choose a stone to move.';

  // Bots may already be playing the next round while this one is shown.
  const justWon = ended || (held === s.done.length - 1 && !s.moves);
  const last = past ? (justWon ? s.last : null) : s.moves ? s.last : null;

  return (
    <Board accent="stone" width={480} className="cc">
      <Seats
        scores={totals}
        notes={notes}
        beat={past ? undefined : beat}
        turn={past && !ended ? [] : undefined}
      />
      <TableBar>
        <span>{s.rounds > 1 ? `Round ${number} of ${s.rounds}` : 'One round'}</span>
        <span>Top stone is ahead</span>
      </TableBar>
      <div className="cc-course z-grow" style={{ aspectRatio: `${W} / ${H}` }}>
        <Course
          key={number}
          round={round}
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
        className="cc-status"
      >
        {error || hint}
      </Status>
      <div className="cc-desk">
        <Row columns={STONES}>
          {ALL.map((k) => {
            const on = backers(round, k);
            const can = canCall && isOpen(s, k);
            const who = on.map((i) => `${table.whose(i)} call for ${round.calls[i]!.worth}`);
            const said = [NAMES[k], PLACES[placeOf(round, k)], ...who].join(', ');
            return (
              <Tile
                key={k}
                className="cc-call"
                selected={can ? picking === k : undefined}
                onClick={can ? () => back(k) : undefined}
                label={can ? `Call ${said}. Worth ${countOf(worthFor(s, k))}` : said}
                caption={
                  <span className="cc-sub">
                    {past ? (
                      PLACES[placeOf(round, k)]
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
                <span className="cc-name">
                  <Stone stone={k} backers={on} />
                  {NAMES[k]}
                </span>
              </Tile>
            );
          })}
        </Row>
        <Steady height={72} className="cc-lower">
          {past ? (
            !ended && (
              <Button primary onClick={recap.next}>
                Start round {number + 1}
              </Button>
            )
          ) : (
            <>
              <Row columns={STONES}>
                {ALL.map((k) => {
                  const i = s.offer.findIndex((o) => o[0] === k);
                  if (i < 0) return <span key={k} className="cc-move" data-none />;
                  const steps = s.offer[i][1];
                  return (
                    <button
                      key={k}
                      type="button"
                      className="cc-move"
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
                className="cc-next"
                role="img"
                aria-label={`Moves next turn: ${s.next.map(([k, d]) => `${NAMES[k]} ${d}`).join(', ')}`}
              >
                <Row columns={STONES}>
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
