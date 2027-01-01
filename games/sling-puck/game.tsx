import { useMemo, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  type FieldView,
  type Glide,
  gapBetween,
  Meter,
  Playfield,
  type Point,
  type Seat,
  Seats,
  SideMark,
  type StepSounds,
  seatColor,
  TargetMark,
  useRealtime,
  type ViewProps,
} from 'zolvery';
import { choose, think } from './bot';
import { useSling } from './controls';
import { pullSize, type SlingInput } from './sling';
import {
  aimAt,
  anchorFor,
  BAND,
  CX,
  canTake,
  clock,
  crossing,
  drawn,
  end,
  field,
  GAPS,
  H,
  LEAST,
  launch,
  MID,
  R,
  RATE,
  ROUND,
  type State,
  sideOf,
  speedOf,
  start,
  step,
  tableFor,
  W,
  WALL,
} from './table';
import './style.css';

export const game = defineGame({
  name: 'Sling Puck',
  description: 'Pull back the band and sling every puck through the gap before your rival does.',
  seats: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: '2',
      options: [
        { value: '1', label: '1 round' },
        { value: '2', label: '2 rounds' },
        { value: '3', label: '3 rounds' },
      ],
    },
    gap: {
      type: 'choice',
      label: 'Gap',
      description: 'How wide the opening in the middle is.',
      default: 'classic',
      options: [
        { value: 'wide', label: 'Wide' },
        { value: 'classic', label: 'Classic' },
        { value: 'narrow', label: 'Narrow' },
      ],
    },
  },
  setup: ({ settings, random }) =>
    start(Number(settings.goal) || 2, GAPS[String(settings.gap)] ?? GAPS.classic, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: clock.maxSteps,
    tick: (s, inputs: (SlingInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => think(s, seat, strength),
  },
  end,
});

const GLIDE: Glide = {
  paths: ['p.*.x', 'p.*.y', 'hands.*.px', 'hands.*.py'],
  jump: 70,
};
const HINT = {
  touch: 'Press a puck, pull back, and let go.',
  keys: 'Drag a puck back and let go. Or hold Space, aim with the arrows, and release.',
};
const MARGIN = 22;
const FRAME = '#8a5a3c';
const WOOD = '#f6e0bd';
const GRAIN = '#b98550';
/** Steps a taken puck takes to reach the band. */
const FETCH = 7;

function soundsFor(me: Seat | null): StepSounds<State> {
  const shot = (a: State, b: State) => b.hands.findIndex((h, i) => h.n > a.hands[i].n);
  const won = (a: State, b: State) => b.scores.findIndex((n, i) => n > a.scores[i]);
  const mine = (side: number) => me === null || side === me;
  return {
    twang: (a, b) => {
      const i = shot(a, b);
      return i >= 0 && { force: (mine(i) ? 0.9 : 0.5) * (0.5 + b.hands[i].lp / 2) };
    },
    knockLight: (a, b) =>
      me !== null && a.hands[me].on < 0 && b.hands[me].on >= 0 && { force: 0.5 },
    clack: (_, b) => (b.hit ? 0.25 + (b.hit / 9) * 0.75 : 0),
    knock: (_, b) => (b.knock > 1 ? 0.2 + (b.knock / 9) * 0.7 : 0),
    note: (a, b) =>
      b.since === 0 &&
      a.since !== 0 &&
      b.phase === 'play' &&
      (mine(b.thru)
        ? { force: 0.6, pitch: (5 - Math.min(5, b.left[b.thru])) * 2 }
        : { force: 0.35, pitch: -7 }),
    score: (a, b) => won(a, b) >= 0 && mine(won(a, b)),
    bad: (a, b) => won(a, b) >= 0 && !mine(won(a, b)),
    oops: (a, b) => a.call !== 'tie' && b.call === 'tie',
    clatter: (a, b) => b.round > a.round && { force: 0.5 },
    drum: (a, b) => b.round > 1 && a.phase === 'ready' && b.phase === 'play' && { force: 0.6 },
    tick: (a, b) => b.clock < a.clock && b.clock > 0 && b.clock <= 5 * RATE && b.clock % RATE === 0,
  };
}

function Table({ gap }: { gap: number }) {
  const tip = gap / 2 + WALL;
  const wall = `M${CX - WALL} 0V${MID - tip}a${WALL} ${WALL} 0 0 0 ${WALL * 2} 0V0Z`;
  return (
    <g>
      <rect width={W} height={H} rx={6} fill={WOOD} />
      {[1, 2, 3, 4, 5].map((i) => (
        <line
          key={i}
          x1={0}
          y1={(H / 6) * i}
          x2={W}
          y2={(H / 6) * i}
          stroke={GRAIN}
          strokeOpacity={0.28}
          strokeWidth={2.5}
        />
      ))}
      <circle
        cx={CX}
        cy={MID}
        r={gap / 2 + 40}
        fill="none"
        stroke={GRAIN}
        strokeOpacity={0.5}
        strokeWidth={5}
      />
      {[0, 1].map((side) => (
        <g key={side} transform={side ? `rotate(180 ${CX} ${MID})` : undefined}>
          <path
            d={wall}
            fill={FRAME}
            stroke="var(--z-ink)"
            strokeWidth={5}
            strokeLinejoin="round"
          />
        </g>
      ))}
      <rect width={W} height={H} rx={6} fill="none" stroke="var(--z-ink)" strokeWidth={5} />
    </g>
  );
}

/** The band of one side, bent around a held puck or shivering after a shot. */
function Band({ side, at, shiver }: { side: number; at: Point | null; shiver: Point | null }) {
  const x = field.at(side, BAND);
  const way = field.way(side);
  let d = `M${x} 0L${x} ${H}`;
  let thin = 1;
  if (at) {
    const back = (x - at[0]) * way + R;
    if (back > 0) {
      const bx = at[0] - way * (R + 2);
      d = `M${x} 0L${bx + way * 10} ${at[1] - R * 0.8}Q${bx - way * 8} ${at[1]} ${bx + way * 10} ${at[1] + R * 0.8}L${x} ${H}`;
      thin = 1 - Math.min(0.4, back / 300);
    }
  } else if (shiver) d = `M${x} 0Q${x + shiver[0] * 2} ${shiver[1]} ${x} ${H}`;
  return (
    <g data-band={side} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke="var(--z-ink)" strokeWidth={13 * thin + 2} />
      <path d={d} stroke={seatColor(side)} strokeWidth={8 * thin} />
      <circle cx={x} cy={-10} r={8} fill="var(--z-ink)" />
      <circle cx={x} cy={H + 10} r={8} fill="var(--z-ink)" />
    </g>
  );
}

function Puck({
  v,
  at,
  side,
  i,
  held,
  b,
}: {
  v: FieldView;
  at: Point;
  side: number;
  i: number;
  held: boolean;
  b: Point;
}) {
  const [x, y] = v.at(at[0], at[1]);
  return (
    <g
      data-puck={i}
      data-side={side}
      data-held={held || undefined}
      data-x={b[0].toFixed(0)}
      data-y={b[1].toFixed(0)}
    >
      <circle cx={x} cy={y + 5} r={R} fill="var(--z-ink)" opacity={held ? 0.25 : 1} />
      <circle
        cx={x}
        cy={y - (held ? 3 : 0)}
        r={R}
        fill={seatColor(side)}
        stroke="var(--z-ink)"
        strokeWidth={5}
      />
      <circle
        cx={x}
        cy={y - (held ? 3 : 0)}
        r={R - 10}
        fill="none"
        stroke="var(--z-ink)"
        strokeOpacity={0.3}
        strokeWidth={3}
      />
      <SideMark side={side} x={x} y={y - (held ? 3 : 0)} r={6.5} />
    </g>
  );
}

/** Shows where a shot sets off. The rest of the way is left to the eye. */
function Guide({
  s,
  side,
  y,
  pull,
  puck,
  far,
}: {
  s: State;
  side: number;
  y: number;
  pull: Point;
  puck: number;
  far: boolean;
}) {
  const power = pullSize(pull);
  if (power < LEAST) return null;
  const from = launch(side, y, pull);
  const dx = -pull[0] / power;
  const dy = -pull[1] / power;
  const spots = s.p.map((b, i) =>
    i === puck || s.hands[1 - side].on === i || sideOf(s, i) !== side
      ? null
      : ([b.x, b.y] as Point),
  );
  const hit = tableFor(s.gap).cast(spots, puck, dx, dy, from);
  const len = Math.min(hit.distance, far ? 260 : 150 + power * 60);
  const [sx, sy] = drawn(side, y, pull);
  const solid = Math.min(len, 30 + power * 80);
  const line = (d: number) => ({ x1: sx, y1: sy, x2: from[0] + dx * d, y2: from[1] + dy * d });
  return (
    <g data-aim={Math.round(power * 100)} strokeLinecap="round" fill="none">
      <line
        {...line(len)}
        stroke="var(--z-ink)"
        strokeOpacity={0.45}
        strokeWidth={6}
        strokeDasharray="2 16"
      />
      <line {...line(solid)} stroke="var(--z-ink)" strokeWidth={13} />
      <line {...line(solid)} stroke="var(--z-hold)" strokeWidth={7} />
    </g>
  );
}

const ease = (u: number) => 1 - (1 - u) * (1 - u);
const mix = (a: Point, b: Point, u: number): Point =>
  u >= 1 ? b : [a[0] + (b[0] - a[0]) * ease(u), a[1] + (b[1] - a[1]) * ease(u)];

export default function View({ me, result }: ViewProps<typeof game>) {
  const sounds = useMemo(() => soundsFor(me), [me]);
  const [calm] = useState(
    () =>
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const ticker = useRef<(st: State) => void>(() => {});
  const run = useRealtime<typeof game>({
    glide: GLIDE,
    holdMs: 1200,
    sounds,
    loops: {
      sliding: (st) => {
        let most = 0;
        for (const b of st.p) most = Math.max(most, speedOf(b));
        return most > 150 ? Math.min(0.45, most / 3000) : 0;
      },
    },
    onStep: (st) => ticker.current(st),
  });
  const s = run.state;
  const side = me ?? 0;
  const live = me !== null && !result && !s.over && !run.hold && !run.over && s.phase === 'play';
  const hand = s.hands[side];

  const hands = useSling({
    heard: s.heard,
    seat: me,
    send: run.input,
    live,
    soon: me !== null && !result && !run.hold && !run.over && s.phase === 'ready',
    way: field.way(side),
    margin: MARGIN,
    least: LEAST,
    on: hand.on,
    pick([x, y]) {
      // A press anywhere takes the nearest puck, favoring slow ones.
      let best = -1;
      let low = Infinity;
      s.p.forEach((b, i) => {
        if (!canTake(s, side, i)) return;
        const cost = gapBetween(b, { x, y }) + speedOf(b) * 0.15;
        if (cost < low) {
          low = cost;
          best = i;
        }
      });
      return best;
    },
    next(now, by) {
      if (!by || now < 0) {
        const i = choose(s, side);
        return i >= 0 ? i : s.p.findIndex((_, j) => canTake(s, side, j));
      }
      const list = s.p
        .map((_, i) => i)
        .filter((i) => canTake(s, side, i))
        .sort((a, b) => s.p[a].y - s.p[b].y);
      if (!list.length) return -1;
      const k = list.indexOf(now);
      return list[(k + by + list.length) % list.length];
    },
    canTake: (i) => canTake(s, side, i),
    spot: (i) => [s.p[i].x, s.p[i].y],
    anchor: (i) => anchorFor(s.p[i].y),
    steady(y, pull, touch) {
      const power = pullSize(pull);
      if (power < LEAST) return pull;
      // Short pulls are coarse, so a near miss leans toward the gap.
      const off = crossing(side, y, pull) - MID;
      const reach = (s.gap / 2) * (touch ? 1.1 : 0.7);
      if (Math.abs(off) >= reach) return pull;
      const keep = 0.6 + 0.4 * (off / reach) ** 2;
      return aimAt(side, y, MID + off * keep, power);
    },
    aimFrom: (y) => MID + (y < MID ? -1 : 1) * (hand.n % 2 ? -1 : 1) * (s.gap / 2 + 6),
    aimAt: (y, aim, power) => aimAt(side, y, aim, power),
    mid: MID,
    span: 200,
  });
  ticker.current = (st) => hands.tick(st.heard, st.hands[side].on, st.phase === 'play' && !st.over);
  const grip = hands.grip;

  // What each hand shows: this player's own at once, the other's from the table.
  const shown = [0, 1].map((i) => {
    const h = s.hands[i];
    if (i === me && grip) {
      const to = drawn(i, grip.y, grip.pull);
      const u = calm ? 1 : (performance.now() - grip.at) / ((FETCH / RATE) * 1000);
      return { puck: grip.puck, at: mix(grip.from, to, u) };
    }
    if (h.on < 0) return null;
    if (i === me && live) return null;
    const to = drawn(i, h.y, [h.px, h.py]);
    return { puck: h.on, at: mix([h.fx, h.fy], to, calm ? 1 : h.age / FETCH) };
  });

  const placeOf = (i: number): Point => {
    for (const g of shown) if (g?.puck === i) return g.at;
    const b = s.p[i];
    // Just let go here, and still held on the table for a moment.
    if (me !== null && live && hand.on === i) {
      const f = hands.fired;
      return f ? launch(me, f.y, f.pull) : [hand.fx, hand.fy];
    }
    return [b.x, b.y];
  };

  const band = (i: number) => {
    const h = s.hands[i];
    const g = shown[i];
    let shiver: Point | null = null;
    if (!g && h.lp > 0 && h.age < 30 && !calm)
      shiver = [field.way(i) * h.lp * 26 * Math.cos(h.age * 0.9) * (1 - h.age / 30) ** 2, h.ly];
    return <Band key={i} side={i} at={g?.at ?? null} shiver={shiver} />;
  };

  const done = !!result || s.over;
  const won = s.last === me;
  const call = result
    ? null
    : s.call === 'clear'
      ? me === null
        ? 'Cleared!'
        : won
          ? 'Cleared!'
          : 'They cleared'
      : s.call === 'time'
        ? me === null
          ? "Time's up"
          : won
            ? "Time's up. You win"
            : "Time's up. They win"
        : s.call === 'tie'
          ? 'Tied. Go again'
          : s.call === 'round'
            ? `Round ${s.round}`
            : null;

  const secs = Math.ceil(s.clock / RATE);
  const pucks = (n: number) => `${n} ${n === 1 ? 'puck' : 'pucks'} left`;
  const order = s.p.map((_, i) => i);
  if (grip) order.push(...order.splice(order.indexOf(grip.puck), 1));

  return (
    <Board accent="stone" width={960} className="sling">
      <div className="sling-top">
        <Seats
          label={s.goal === 1 ? 'One round' : `First to ${s.goal} rounds`}
          scores={s.scores}
          goal={s.goal > 1 ? s.goal : undefined}
          notes={s.left.map(pucks)}
          turn={result ? undefined : s.phase === 'pause' && s.last >= 0 ? [s.last] : []}
        />
        <div className="sling-clock" data-low={(secs <= 10 && !done) || undefined}>
          <Meter
            label="Seconds left"
            value={Math.ceil((s.clock / RATE) * 4) / 4}
            max={ROUND}
            bar
            hideLabel
            tone={secs <= 10 && !done ? 'bad' : undefined}
          />
          <b role="timer" aria-label={`${secs} seconds left`}>
            {secs}s
          </b>
        </div>
      </div>
      <Playfield
        width={W}
        height={H}
        margin={MARGIN}
        background={FRAME}
        label={`Sling puck table. ${[0, 1]
          .map(
            (i) =>
              `${i === me ? 'You' : me === null ? `Side ${i + 1}` : 'Opponent'}: ${s.scores[i]} won, ${pucks(s.left[i])}`,
          )
          .join('. ')}`}
        flip={me === 1}
        onInput={hands.onPad}
        hint={HINT}
        call={call}
        callSeat={s.last >= 0 ? s.last : null}
        overlay={(v) => {
          hands.see(v);
          return (
            <g data-phase={s.phase} data-shots={hand.n} data-round={s.round}>
              {order.map((i) => (
                <Puck
                  key={i}
                  v={v}
                  i={i}
                  at={placeOf(i)}
                  b={[s.p[i].x, s.p[i].y]}
                  side={grip?.puck === i ? side : sideOf(s, i)}
                  held={shown.some((g) => g?.puck === i)}
                />
              ))}
            </g>
          );
        }}
        hud={(v) => {
          hands.see(v);
          return me !== null && !done ? (
            <div
              className="sling-grab"
              data-grabbing={grip ? true : undefined}
              role="application"
              aria-label="Pull back a puck and let go"
              onContextMenu={(e) => e.preventDefault()}
              {...hands.handlers}
            />
          ) : null;
        }}
      >
        <Table gap={s.gap} />
        {s.since < 24 && s.thru >= 0 && !calm && !done && (
          <circle
            cx={CX}
            cy={MID}
            r={s.gap / 2 + s.since * 2.5}
            fill="none"
            stroke={seatColor(s.thru)}
            strokeWidth={8}
            opacity={1 - s.since / 24}
          />
        )}
        {!calm &&
          s.p.map(
            (b, i) =>
              speedOf(b) > 500 && (
                <line
                  key={i}
                  x1={b.x - b.vx * 0.06}
                  y1={b.y - b.vy * 0.06}
                  x2={b.x}
                  y2={b.y}
                  stroke={seatColor(sideOf(s, i))}
                  strokeOpacity={0.45}
                  strokeWidth={R * 1.5}
                  strokeLinecap="round"
                />
              ),
          )}
        {hands.pick >= 0 && <TargetMark data-pick={hands.pick} at={s.p[hands.pick]} r={R + 11} />}
        {band(0)}
        {band(1)}
        {grip && (
          <Guide s={s} side={side} y={grip.y} pull={grip.pull} puck={grip.puck} far={hands.keyed} />
        )}
      </Playfield>
    </Board>
  );
}
