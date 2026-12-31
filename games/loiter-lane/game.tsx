import { useRef } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Seats,
  Status,
  seatColor,
  type Trail,
  useBoardMotion,
  useConfirm,
  useDraft,
  useKeepFocus,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { FINDS, Mark, Onward, tint, Walker } from './art';
import { choose } from './bot';
import {
  cellOf,
  choices,
  gain,
  lineup,
  outcome,
  SET,
  SIZES,
  scores,
  sets,
  start,
  walk,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Loiter Lane',
  description: 'Stroll down a winding lane for treats. Whoever is furthest back moves next.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => (s.mover < 0 ? [] : s.walkers[s.mover].seat),
  moves: {
    walk(s, to: number, { seat }) {
      walk(s, seat, to);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => ['walk', choose(s, seat, strength, random)],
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

const pts = (n: number) => (n === 1 ? '1 point' : `${n} points`);
const stops = (n: number) => (n === 1 ? '1 stop' : `${n} stops`);
const many = (kind: number, n: number) => `${n} ${n === 1 ? FINDS[kind].one : FINDS[kind].many}`;

/** Finds held toward the next set. */
function Finds({ held, add = -1 }: { held: number[]; add?: number }) {
  const done = sets(held);
  const next = held.map((n, k) => n + (k === add ? 1 : 0));
  const words = held.map((n, k) => many(k, n - done)).join(', ');
  return (
    <span
      className="ll-finds"
      role="img"
      aria-label={`${done === 1 ? '1 set' : `${done} sets`}. Toward the next: ${words}`}
    >
      {held.map((n, k) => {
        const loose = next[k] - done;
        return (
          <span
            key={`${k}:${n}`}
            className={n ? 'll-find z-bump' : 'll-find'}
            data-none={!loose || undefined}
            data-add={k === add || undefined}
          >
            <Mark kind={k} />
            <b>{loose}</b>
          </span>
        );
      })}
    </span>
  );
}

export default function View({ state: s, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const [hover, setHover] = useDraft<number | null>(null);
  const { held, press } = useConfirm<number>((to) => send(() => move('walk', to)));
  const root = useRef<HTMLElement>(null);

  const n = s.worth.length;
  const { cols, stops: most } = SIZES[s.points.length];
  const size = Math.floor(380 / (n / cols));
  const cell = (i: number) => cellOf(i, cols);
  const stopAt: number[] = [];
  for (let i = 0; i < n; i++) stopAt[cell(i)] = i;
  const along = (from: number, to: number) => {
    const out: number[] = [];
    for (let i = Math.max(0, from); i <= to; i++) out.push(cell(i));
    return out;
  };

  const { last, walkers } = s;
  const live = table.active && s.mover >= 0;
  const open = live ? choices(s) : [];
  const mover = s.mover >= 0 ? walkers[s.mover] : null;
  const aim = live ? (held ?? hover) : null;
  useKeepFocus(live && seq);

  // Walkers still waiting to set off stand in the line above the lane, so
  // motion spans the whole board.
  const gate = (w: number) => n + w;
  const place = (w: number, at: number) => (at < 0 ? gate(w) : cell(at));
  useBoardMotion(
    root,
    last ? [[place(last.walker, last.from), ...along(last.from + 1, last.to)]] : undefined,
  );

  const order = lineup(s);
  const then = aim === null ? order : lineup(s, aim);
  const standing = new Map<number, number>();
  walkers.forEach((w, i) => {
    if (w.at >= 0) standing.set(w.at, i);
  });

  const trail: Trail[] = [{ cells: along(0, n - 1), color: 'var(--z-used)', width: 0.3 }];
  if (aim !== null && mover)
    trail.push({ cells: along(mover.at, aim), color: seatColor(mover.seat), width: 0.3 });
  else if (last && !result)
    trail.push({
      cells: along(last.from, last.to),
      color: seatColor(walkers[last.walker].seat),
      width: 0.3,
    });

  const draw = (c: number): Cell => {
    const i = stopAt[c];
    const kind = s.kinds[i];
    const worth = s.worth[i];
    const by = s.taken[i];
    const w = standing.get(i);
    const can = open.includes(i);
    const behind = by < 0 && (!!result || (!!mover && i < mover.at));
    const step = i < n - 1 ? cell(i + 1) - c : 0;
    const bonus = can && mover ? gain(s, mover.seat, i) > worth : false;
    const where = `Stop ${i + 1}`;
    let label: string;
    if (w !== undefined) {
      const { seat, left } = walkers[w];
      label = `${where}, ${table.whose(seat)} walker, ${left ? `${stops(left)} left` : 'done'}`;
      if (w === s.mover && !result) label += ', moves now';
    } else if (by >= 0) label = `${where}, taken by ${table.name(by)}`;
    else label = `${where}, ${FINDS[kind].one}, ${pts(worth)}${bonus ? ', completes a set' : ''}`;
    if (held === i && can) label += ', tap again to go';
    const won =
      !!result && w !== undefined && result.forfeit === undefined && result.winners.includes(by);
    return {
      label,
      disabled: !can,
      className: 'll-cell',
      content: (
        <span
          className="ll-place"
          data-place={c}
          data-stop={i}
          data-won={won || undefined}
          data-open={can || undefined}
          data-aim={aim === i || undefined}
          data-now={(w !== undefined && w === s.mover && !result) || undefined}
          data-next={(aim !== null && w !== undefined && then[0] === w) || undefined}
          style={by >= 0 ? tint(by) : mover ? tint(mover.seat) : undefined}
        >
          {step !== 0 && <Onward way={step === 1 ? 'right' : step === -1 ? 'left' : 'down'} />}
          {w !== undefined ? (
            <Walker
              seat={by}
              id={w}
              left={walkers[w].left}
              most={walkers[w].left ? most : 0}
              piece={`w${w}`}
            />
          ) : by >= 0 ? (
            <span className="ll-taken">
              <Mark kind={kind} />
            </span>
          ) : (
            <span
              className="ll-stop"
              data-behind={behind || undefined}
              data-bonus={bonus || undefined}
            >
              <Mark kind={kind} />
              <b>{worth}</b>
            </span>
          )}
        </span>
      ),
    };
  };

  // Arrow keys step between free stops. Sideways they follow the lane.
  const steer = (key: string, c: number) => {
    if (!open.length || !key.startsWith('Arrow')) return;
    const i = stopAt[c];
    const row = Math.floor(i / cols);
    let to: number | undefined;
    if (!open.includes(i)) to = open[0];
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const by = (key === 'ArrowRight') === (row % 2 === 0) ? 1 : -1;
      to = open[open.indexOf(i) + by];
    } else {
      const by = key === 'ArrowDown' ? 1 : -1;
      const far = (j: number) =>
        Math.abs(Math.floor(j / cols) - row) * cols + Math.abs((cell(j) % cols) - (c % cols));
      for (const j of open)
        if ((Math.floor(j / cols) - row) * by > 0 && (to === undefined || far(j) < far(to))) to = j;
    }
    if (to !== undefined)
      root.current?.querySelector<HTMLElement>(`[data-cell="${cell(to)}"]`)?.focus();
    return true;
  };

  let news = '';
  if (last) {
    const by = walkers[last.walker].seat;
    const got = s.worth[last.to] + (last.set ? SET : 0);
    news = last.set
      ? `${table.name(by)} made a set for +${got}.`
      : `${table.name(by)} took ${FINDS[s.kinds[last.to]].one} for +${got}.`;
    if (last.stranded.length && s.mover >= 0) news += ' A walker ran out of lane.';
  }

  let hint: string;
  if (result)
    hint = result.forfeit !== undefined ? 'The match ended early.' : 'Everyone has gone home.';
  else if (!live || !mover) hint = news || table.waiting;
  else if (aim !== null) {
    const got = gain(s, mover.seat, aim);
    const what = `${table.shared ? `${table.name(mover.seat)}: ` : ''}+${got}${got > s.worth[aim] ? ' with a set' : ''}.`;
    const next = then[0];
    let after = 'That ends the stroll.';
    if (next === s.mover) after = 'This walker goes again.';
    else if (next !== undefined && walkers[next].seat === mover.seat)
      after = `${table.whose(mover.seat)} other walker goes next.`;
    else if (next !== undefined)
      after =
        mover.left === 1
          ? 'Last stop for this walker.'
          : `${table.say(walkers[next].seat, 'go', 'goes')} next.`;
    hint = `${what} ${after}${held !== null ? ' Tap again.' : ''}`;
  } else if (!last) hint = `${table.turnOf(mover.seat)} Pick any stop ahead.`;
  else {
    const ask = mover.left === 1 ? 'Last stop for this walker.' : 'Pick a stop ahead.';
    hint = table.shared ? `${table.turnOf(mover.seat)} ${ask}` : `${news} ${ask}`;
  }

  // A walker about to finish keeps its place in the line until it has moved.
  const shown = aim === null ? order : then.includes(s.mover) ? then : [...then, s.mover];

  return (
    <Board
      accent="stone"
      width={Math.max(500, size * cols + 30)}
      className={`loiter-lane ll-${s.points.length}`}
    >
      <Seats
        scores={scores(s)}
        notes={s.finds.map((f, seat) => (
          <Finds
            key={seat}
            held={f}
            add={aim !== null && mover?.seat === seat ? s.kinds[aim] : -1}
          />
        ))}
      />
      <div
        className="ll-bar"
        ref={(el) => {
          root.current = el?.parentElement ?? null;
        }}
      >
        <span className="ll-label" aria-hidden="true">
          {shown.length ? 'Up next' : 'All home'}
        </span>
        <ol className="ll-line" aria-label="Order of play">
          {shown.map((w, k) => {
            const { seat, at } = walkers[w];
            return (
              <li
                key={w}
                data-place={at < 0 ? gate(w) : undefined}
                data-first={(k === 0 && then[0] === w) || undefined}
                data-out={!then.includes(w) || undefined}
                data-moved={(aim !== null && w === s.mover) || undefined}
                aria-label={`${table.whose(seat)} walker`}
                style={tint(seat)}
              >
                <Walker seat={seat} id={w} piece={at < 0 ? `w${w}` : undefined} />
              </li>
            );
          })}
        </ol>
        <span className="ll-key" role="img" aria-label={`One of each is worth ${SET} more`}>
          <Mark kind={0} />
          <Mark kind={1} />
          <Mark kind={2} />
          <b>+{SET}</b>
        </span>
      </div>
      <Grid
        className="ll-lane"
        label="Lane"
        columns={cols}
        rows={n / cols}
        points={[]}
        maxCell={size}
        motion={false}
        trail={trail}
        cell={draw}
        onCell={(c) => press(stopAt[c])}
        onKey={steer}
        onAim={(c) => setHover(c === null ? null : stopAt[c])}
      />
      <Status
        className="ll-hint"
        error={!!error}
        turn={live && mover ? mover.seat : null}
        done={!!result}
      >
        {error || hint}
      </Status>
    </Board>
  );
}
