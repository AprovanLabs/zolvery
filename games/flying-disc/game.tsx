import {
  Board,
  CountdownRing,
  defineGame,
  type FieldView,
  fieldAngle,
  gapBetween as gap,
  LandingMark,
  lookAtSport,
  type PadInput,
  Playfield,
  type Runner,
  RunnerFigure,
  RunnerLayer,
  Seats,
  SportBallMark,
  SportCountdown,
  type SportLook,
  SportNote,
  SportTimer,
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { along, bowFor, covered, discAt, type Flight } from './flight';
import {
  action,
  aimOf,
  CX,
  DIVE,
  flying,
  focus,
  GOAL,
  H,
  heightOf,
  inZone,
  MID,
  R,
  RANGE,
  RATE,
  receiverNow,
  SIZE,
  STALL,
  type State,
  safety,
  second,
  secondsFor,
  sport,
  start,
  step,
  target,
  throwFor,
  W,
  ZONE,
} from './play';
import { fieldSounds } from './sounds';

export const game = defineGame({
  name: 'Flying Disc',
  description: 'Throw into space, bend it around defenders, and catch in the end zone.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [3, 5, 7].map((n) => ({ value: String(n), label: `${n} points` })),
    },
  },
  setup: ({ settings, random, seats, squad }) =>
    start(Number(settings.goal) || GOAL, random, seats, squad),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: sport.maxSteps,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: sport.end,
});

const GLIDE = sport.glide(['mark.x', 'mark.y']);
/** How far the disc is drawn above its shadow. */
const LIFT = 0.22;
const lift = (z: number) => z * 1.3;
const HINT = {
  touch:
    'Drag to aim, then Throw or Curve. A teammate runs to the mark. On defense, Dive to knock the disc down.',
  keys: 'Aim with the mouse or arrow keys. Click or Space throws. Right-click or E curves. On defense, Space dives and Q switches.',
};
const CROWDED = {
  touch: 'Drag to aim, then Throw or Curve. Call asks a teammate for the disc. Dive on defense.',
  keys: 'Aim with the mouse or arrow keys. Click or Space throws. Right-click or E curves or calls for the disc.',
};
const CALLS: Record<string, string> = {
  block: 'Knocked down!',
  pick: 'Picked off!',
  drop: 'Turnover',
  stall: 'Too slow',
  extra: 'Overtime. Next point wins',
};
const SCORES: Record<string, string> = {
  goal: '',
  layout: ' with a diving catch',
  huck: ' on a long throw',
};

function pathOf(f: Flight, from = 0, to = 1) {
  let d = '';
  const n = f[4] ? 14 : 1;
  for (let k = 0; k <= n; k++) {
    const p = along(f, from + ((to - from) * k) / n);
    d += `${k ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }
  return d;
}

function Field({ hot }: { hot: number }) {
  const end = (side: number) => (
    <g key={side} transform={side ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
      <rect width={ZONE} height={H} fill="var(--z-soft)" />
      <rect
        data-zone={side}
        width={ZONE}
        height={H}
        fill={seatColor(side)}
        opacity={hot === side ? 0.4 : 0.16}
      />
      <line x1={ZONE} y1={0} x2={ZONE} y2={H} stroke="var(--z-ink)" strokeWidth={5} />
    </g>
  );
  return (
    <g>
      <defs>
        <clipPath id="disc-field">
          <rect width={W} height={H} rx={14} />
        </clipPath>
      </defs>
      <g clipPath="url(#disc-field)">
        <rect width={W} height={H} fill="var(--z-paper)" />
        {[1, 2, 4, 5].map((k) => (
          <line
            key={k}
            x1={ZONE + ((W - 2 * ZONE) * k) / 6}
            y1={0}
            x2={ZONE + ((W - 2 * ZONE) * k) / 6}
            y2={H}
            stroke="var(--z-rule)"
            strokeWidth={3}
          />
        ))}
        <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-used)" strokeWidth={5} />
        <circle
          cx={CX}
          cy={MID}
          r={92}
          fill="var(--z-paper)"
          stroke="var(--z-used)"
          strokeWidth={5}
        />
        {end(0)}
        {end(1)}
      </g>
      <rect width={W} height={H} rx={14} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
    </g>
  );
}

function Player({
  s,
  p,
  i,
  v,
  ring,
  tag,
}: {
  s: State;
  p: Runner;
  i: number;
  v: FieldView;
  ring: ReturnType<SportLook['ring']>;
  tag?: string;
}) {
  const b = s.ball;
  const diving = s.dive[i] > 0;
  const holding = b.has === i;
  const reach = p.hit < 14 ? 12 * Math.sin((p.hit / 14) * Math.PI) : 0;
  const pop = holding && s.got < 12 ? Math.sin((s.got / 12) * Math.PI) * 0.12 : 0;
  const hand = diving ? 30 : holding ? 20 : 14 + reach;
  const wide = diving ? 11 : holding ? 15 : 18;
  const [x, y] = v.at(p.x, p.y);
  const stretch = diving ? 18 + 16 * Math.sin((s.dive[i] / DIVE) * Math.PI) : 0;
  return (
    <g
      data-player={i}
      data-on={ring === 'mine' ? sport.sideOf(i) : undefined}
      data-dive={diving || undefined}
    >
      {diving && (
        <g transform={`translate(${x} ${y}) rotate(${fieldAngle(v, p.x, p.y, p.fx, p.fy)})`}>
          <rect
            x={-SIZE - stretch}
            y={-SIZE + 3}
            width={SIZE * 2 + stretch}
            height={SIZE * 2 - 6}
            rx={SIZE - 3}
            fill={seatColor(sport.sideOf(i))}
            stroke="var(--z-ink)"
            strokeWidth={4.5}
          />
        </g>
      )}
      <RunnerFigure
        view={v}
        at={p}
        side={sport.sideOf(i)}
        r={SIZE * (1 + pop)}
        ring={ring}
        tag={tag}
        dim={!!p.stun}
        held={
          <g fill="var(--z-ink)">
            <circle cx={hand} cy={wide} r={7} />
            <circle cx={holding ? 10 : hand} cy={-wide} r={7} />
          </g>
        }
      />
    </g>
  );
}

function Disc({ s, v }: { s: State; v: FieldView }) {
  const b = s.ball;
  const up = flying(s);
  const spin = up ? (s.t * (s.air[4] < 0 ? -14 : 14)) % 360 : 0;
  const z = up ? lift(heightOf(s)) : 0;
  let trail = '';
  if (up) {
    for (let k = 0; k <= 6; k++) {
      const d = discAt(s.air, Math.max(0, b.age - k * 2));
      const [x, y] = v.at(d.x, d.y);
      trail += `${k ? 'L' : 'M'}${x.toFixed(1)} ${(y - lift(d.z) * LIFT).toFixed(1)}`;
    }
  }
  return (
    <g>
      {up && (
        <path
          d={trail}
          fill="none"
          stroke={s.flow ? 'var(--z-hold)' : 'var(--z-ink)'}
          strokeOpacity={s.flow ? 0.75 : 0.12}
          strokeWidth={R * 1.3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <SportBallMark
        view={v}
        at={{ x: b.x, y: b.y, z }}
        r={R + 3}
        fill="var(--z-ink)"
        lift={LIFT}
        data-disc
        data-has={b.has}
        data-phase={s.phase}
        data-flight={up ? (s.air[4] ? 'curve' : 'pass') : s.dead ? 'down' : ''}
      >
        {(r) => (
          <g transform={`rotate(${spin})`} fill="none" stroke="var(--z-paper)">
            <circle r={r * 0.6} strokeWidth={2.5} />
            {up && <path d={`M${r * 0.6} 0H${r}M${-r * 0.6} 0H${-r}`} strokeWidth={3} />}
          </g>
        )}
      </SportBallMark>
    </g>
  );
}

const bounds = (v: FieldView) => (v.turned ? [H, W] : [W, H]);

/** Where the holder's timer sits: beside them, clear of other players and the throw. */
function beside(s: State, v: FieldView): [number, number] {
  const p = s.p[s.ball.has];
  const [x, y] = v.at(p.x, p.y);
  const [w, h] = bounds(v);
  const px = Math.max(20, 12 * v.px);
  const wide = px * 2.6;
  const tall = px * 1.9;
  const [ax, ay] = v.at(p.x + sport.court.way(s.ball.side) * 10, p.y);
  const fx = (ax - x) / 10;
  const fy = (ay - y) / 10;
  const across = SIZE + 16 + wide / 2;
  const down = SIZE + 18 + tall / 2;
  const spots: [number, number][] = [
    [0, down],
    [0, -down],
    [across, 0],
    [-across, 0],
  ];
  let best = spots[0];
  let least = Infinity;
  for (const [ox, oy] of spots) {
    const cx = x + ox;
    const cy = y + oy;
    const l = Math.hypot(ox, oy);
    let cost =
      ((ox * fx + oy * fy) / l) * 60 +
      (oy < 0 || ox < 0 ? 6 : 0) +
      ((ox !== 0) === v.turned ? 0 : 25);
    if (cx < wide / 2 + 6 || cx > w - wide / 2 - 6 || cy < tall / 2 + 6 || cy > h - tall / 2 - 6)
      cost += 500;
    for (const q of s.p) {
      if (q === p) continue;
      const [qx, qy] = v.at(q.x, q.y);
      const dx = Math.max(0, Math.abs(qx - cx) - wide / 2);
      const dy = Math.max(0, Math.abs(qy - cy) - tall / 2);
      cost += Math.max(0, SIZE + 20 - Math.hypot(dx, dy)) * 3;
    }
    if (cost < least) {
      least = cost;
      best = [ox, oy];
    }
  }
  return best;
}

function Clock({ s, v }: { s: State; v: FieldView }) {
  const [x, y] = v.at(CX, MID);
  const total = (s.extra ? 45 : secondsFor(s.goal)) * RATE;
  const left = Math.max(0, Math.min(1, s.clock / total));
  return (
    <g>
      <SportTimer
        view={v}
        at={{ x: CX, y: MID }}
        steps={s.clock}
        rate={RATE}
        note={s.extra ? 'Overtime' : `First to ${s.goal}`}
      />
      <rect x={x - 50} y={y + 54} width={100} height={7} rx={3.5} fill="var(--z-rule)" />
      <rect x={x - 50} y={y + 54} width={100 * left} height={7} rx={3.5} fill="var(--z-faint)" />
    </g>
  );
}

function Stall({ s, v }: { s: State; v: FieldView }) {
  const p = s.p[s.ball.has];
  const offset = beside(s, v);
  return (
    <SportCountdown
      view={v}
      at={p}
      steps={Math.max(0, s.stall)}
      total={STALL}
      rate={RATE}
      side={s.ball.side}
      small
      low={2}
      offset={offset}
      data-timer="stall"
    />
  );
}

/** The mark itself, drawn over the players so it is never hidden. */
function Mark({ s, v }: { s: State; v: FieldView }) {
  const to = aimOf(s);
  const risky = isRisky(s);
  const [x, y] = v.at(to.x, to.y);
  const recv = receiverNow(s);
  const over = recv >= 0 && gap(s.p[recv], to) < SIZE + 10;
  const r = over ? SIZE + 14 : 20;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" fill="none">
      <circle r={r} stroke="var(--z-paper)" strokeWidth={10} />
      <circle
        r={r}
        fill={over ? 'none' : risky ? 'var(--z-bad)' : 'var(--z-hold)'}
        fillOpacity={0.85}
        stroke={over && risky ? 'var(--z-red)' : 'var(--z-ink)'}
        strokeWidth={5}
      />
      {!over && (
        <path
          d={risky ? 'M-7 -7l14 14m0 -14l-14 14' : 'M-8 0h16M0 -8v16'}
          stroke="var(--z-ink)"
          strokeWidth={4}
          strokeLinecap="round"
        />
      )}
      {over && risky && (
        <g transform={`translate(${r * 0.72} ${-r * 0.72})`}>
          <circle r={13} fill="var(--z-bad)" stroke="var(--z-ink)" strokeWidth={3.5} />
          <path
            d="M-5 -5l10 10m0 -10l-10 10"
            stroke="var(--z-ink)"
            strokeWidth={3.5}
            strokeLinecap="round"
          />
        </g>
      )}
    </g>
  );
}

const isRisky = (s: State) =>
  safety(s, s.ball.side, throwFor(s, s.ball.has, aimOf(s)), receiverNow(s)) < -0.04;

/** Where a throw would go, and who would run for it. */
function Aim({ s }: { s: State }) {
  const i = s.ball.has;
  const p = s.p[i];
  const side = s.ball.side;
  const to = aimOf(s);
  const recv = receiverNow(s);
  const straight = throwFor(s, i, to);
  const curve = throwFor(s, i, to, bowFor(gap(p, to)) * s.bend);
  const risky = isRisky(s);
  const around = risky && safety(s, side, curve, recv) >= -0.04;
  const far = gap(p, to);
  return (
    <g
      data-aim={risky ? 'risky' : 'open'}
      data-to={recv}
      data-x={Math.round(to.x)}
      data-y={Math.round(to.y)}
    >
      {s.free === 1 && far > RANGE - 120 && (
        <circle
          cx={p.x}
          cy={p.y}
          r={RANGE}
          fill="none"
          stroke="var(--z-faint)"
          strokeWidth={3}
          strokeDasharray="14 12"
          clipPath="url(#disc-field)"
        />
      )}
      <path
        d={pathOf(curve)}
        fill="none"
        stroke="var(--z-ink)"
        strokeOpacity={around ? 0.7 : 0.22}
        strokeWidth={around ? 5 : 3}
        strokeDasharray="2 12"
        strokeLinecap="round"
      />
      <path
        d={pathOf(straight)}
        fill="none"
        stroke="var(--z-ink)"
        strokeOpacity={risky ? 0.35 : 0.7}
        strokeWidth={5}
        strokeDasharray={risky ? '10 14' : '4 13'}
        strokeLinecap="round"
      />
      {recv >= 0 && (
        <g>
          {gap(s.p[recv], to) > 40 && (
            <line
              x1={s.p[recv].x}
              y1={s.p[recv].y}
              x2={to.x}
              y2={to.y}
              stroke={seatColor(side)}
              strokeWidth={6}
              strokeLinecap="round"
            />
          )}
          {gap(s.p[recv], to) >= SIZE + 10 && <TargetMark at={s.p[recv]} r={SIZE + 11} />}
        </g>
      )}
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...fieldSounds(me) });
  const s = run.state;
  const b = s.ball;
  const look = lookAtSport(sport, s, me, { done: !!result, held: !!run.hold });
  const { live, carrying, attacking } = look;
  const names = useSportNames(sport, s, me);
  const up = flying(s);
  const dead = s.dead > 0;
  const defending = live && !!look.seat && !attacking && !dead;
  const canSwitch = !!look.seat && me !== null && sport.free(s, me).length > 0;
  const next = defending && canSwitch ? sport.next(s, me!, focus(s)) : -1;

  const main = me === null || !look.seat ? 'Throw' : action(s, me);
  const alt = me === null || !look.seat ? 'Curve' : second(s, me);

  const call = result
    ? null
    : s.call in SCORES
      ? `${names.say(s.last, 'score', 'scores')}${SCORES[s.call]}!`
      : s.call
        ? (CALLS[s.call] ?? null)
        : s.over
          ? "Time's up"
          : null;
  const land = target(s);
  const hot = s.phase === 'pause' ? 1 - s.last : up && inZone(b.side, land.x) ? 1 - b.side : -1;
  const done = up ? covered(s.air, b.age) : 0;
  const left = up ? Math.max(0, 1 - b.age / s.air[5]) : 0;

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} points`}
        sides={look.sides}
        scores={s.scores}
        turn={result ? undefined : s.phase === 'pause' ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={12}
        label={`Disc field. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls="steer"
        button={main}
        altButton={alt}
        swapButton={alt === 'Switch'}
        showKeys
        picks={dead ? [] : look.picks}
        onInput={run.input}
        hint={look.crowded ? CROWDED : HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => (
          <g>
            <Clock s={s} v={v} />
            <RunnerLayer view={v} runners={s.p}>
              {(p, i) => <Player s={s} p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />}
            </RunnerLayer>
            <Disc s={s} v={v} />
            {live && carrying && <Mark s={s} v={v} />}
            {b.has >= 0 && s.phase !== 'pause' && !result && !s.over && <Stall s={s} v={v} />}
            {live && s.call === 'grab' && s.p[b.has] && (
              <SportNote view={v} at={s.p[b.has]} text="Great catch!" under={beside(s, v)[1] < 0} />
            )}
          </g>
        )}
      >
        <Field hot={hot} />
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 12} />}
        {live && carrying && <Aim s={s} />}
        {live &&
          s.seats.map(
            (t, k) =>
              t.ask &&
              t.side === look.side && (
                <g key={k} data-ask={t.on}>
                  <CountdownRing at={s.p[t.on]} left={t.ask / sport.steps(1.5)} r={SIZE + 20} />
                </g>
              ),
          )}
        {up && (
          <g>
            <path
              d={pathOf(s.air, done, 1)}
              fill="none"
              stroke="var(--z-ink)"
              strokeOpacity={0.3}
              strokeWidth={4}
              strokeDasharray="4 13"
              strokeLinecap="round"
            />
            <LandingMark at={land} left={left} r={34} fill={seatColor(b.side)} />
          </g>
        )}
        {dead && <TargetMark at={s.mark} r={26} />}
        {b.has >= 0 && s.got < 16 && (
          <circle
            cx={s.p[b.has].x}
            cy={s.p[b.has].y}
            r={SIZE + 8 + s.got * 1.6}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={4}
            opacity={1 - s.got / 16}
          />
        )}
      </Playfield>
    </Board>
  );
}
