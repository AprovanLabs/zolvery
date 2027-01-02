import {
  Board,
  defineGame,
  type FieldView,
  fieldAngle,
  lookAtSport,
  type PadInput,
  Playfield,
  type Runner,
  RunnerFigure,
  RunnerLayer,
  Seats,
  SideMark,
  SportBallMark,
  SportTimer,
  SportTrail,
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  at,
  CORNER,
  CX,
  DEEP,
  H,
  type Keeper,
  LINE,
  MID,
  MOUTH,
  R,
  RATE,
  SIZE,
  sport,
  start,
  step,
  target,
  W,
  way,
} from './rink';
import { rinkSounds } from './sounds';

export const game = defineGame({
  name: 'Hockey',
  description: 'Skate three on three, pass across the ice, and beat the goalie.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: '5',
      options: [
        { value: '3', label: '3 goals' },
        { value: '5', label: '5 goals' },
        { value: '7', label: '7 goals' },
      ],
    },
  },
  setup: ({ settings, random, seats, squad }) =>
    start(Number(settings.goal) || 5, random, seats, squad),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: sport.maxSteps,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: sport.end,
});

const GLIDE = sport.glide(['k.*.x', 'k.*.y']);
const HINT = {
  touch:
    'Drag to skate. Pass, then shoot right away for a one-timer. On defense, Switch takes the player nearest the puck.',
  keys: 'Skate with the arrow keys or mouse. E or right-click passes. Space or click shoots. On defense, Q or E switches players.',
};

const CROWDED = {
  touch:
    'Drag to skate. Call asks a teammate for the puck. Shoot right after a pass for a one-timer.',
  keys: 'Skate with the arrow keys or mouse. E or right-click passes or calls for the puck. Space or click shoots.',
};

const ZONE = 360;
/** Where a goal line meets the curved boards. */
const EDGE = CORNER - Math.sqrt(CORNER * CORNER - (CORNER - LINE) ** 2);

function Rink() {
  const end = (seat: number) => (
    <g key={seat} transform={seat ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
      <line x1={LINE} y1={EDGE} x2={LINE} y2={H - EDGE} stroke="var(--z-faint)" strokeWidth={3} />
      <line x1={ZONE} y1={0} x2={ZONE} y2={H} stroke="var(--z-used)" strokeWidth={12} />
      <path
        d={`M${LINE} ${MID - MOUTH}h20a${MOUTH} ${MOUTH} 0 0 1 0 ${MOUTH * 2}h-20z`}
        fill="var(--z-soft)"
        stroke="var(--z-faint)"
        strokeWidth={3}
      />
      {[-150, 150].map((o) => (
        <g key={o}>
          <circle cx={230} cy={MID + o} r={62} fill="none" stroke="var(--z-rule)" strokeWidth={4} />
          <circle cx={230} cy={MID + o} r={6} fill="var(--z-used)" />
        </g>
      ))}
      <path
        d={`M${LINE} ${MID - MOUTH}H${LINE - DEEP + 12}q-12 0 -12 12V${MID + MOUTH - 12}q0 12 12 12H${LINE}z`}
        fill="var(--z-soft)"
        stroke="var(--z-ink)"
        strokeWidth={6}
        strokeLinejoin="round"
      />
      <path
        d={`M${LINE - 20} ${MID - MOUTH}V${MID + MOUTH}M${LINE - DEEP} ${MID - 32}H${LINE}M${LINE - DEEP} ${MID}H${LINE}M${LINE - DEEP} ${MID + 32}H${LINE}`}
        stroke="var(--z-faint)"
        strokeWidth={2.5}
      />
      <line
        x1={LINE}
        y1={MID - MOUTH}
        x2={LINE}
        y2={MID + MOUTH}
        stroke={seatColor(seat)}
        strokeWidth={7}
      />
      <circle cx={LINE} cy={MID - MOUTH} r={7} fill="var(--z-ink)" />
      <circle cx={LINE} cy={MID + MOUTH} r={7} fill="var(--z-ink)" />
    </g>
  );
  return (
    <g>
      <rect width={W} height={H} rx={CORNER} fill="var(--z-paper)" />
      <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-used)" strokeWidth={8} />
      <circle
        cx={CX}
        cy={MID}
        r={80}
        fill="var(--z-paper)"
        stroke="var(--z-used)"
        strokeWidth={5}
      />
      {end(0)}
      {end(1)}
      <rect width={W} height={H} rx={CORNER} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
    </g>
  );
}

const STICK = (
  <path
    d="M4 14L30 6L34 -8"
    fill="none"
    stroke="var(--z-ink)"
    strokeWidth={6}
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

function Player({
  p,
  i,
  v,
  ring,
  tag,
}: {
  tag?: string;
  p: Runner;
  i: number;
  v: FieldView;
  ring: 'mine' | 'mate' | null;
}) {
  const side = sport.sideOf(i);
  return (
    <RunnerFigure
      view={v}
      at={p}
      side={side}
      r={SIZE}
      ring={ring}
      tag={tag}
      dim={p.cool > 20}
      held={STICK}
      swing={p.hit < 16 ? -50 * Math.sin((p.hit / 16) * Math.PI) : 0}
      data-skater={i}
      data-on={ring === 'mine' ? side : undefined}
      data-x={p.x.toFixed(1)}
      data-y={p.y.toFixed(1)}
    />
  );
}

function Goalie({ k, seat, v }: { k: Keeper; seat: number; v: FieldView }) {
  const [x, y] = v.at(k.x, k.y);
  const face = fieldAngle(v, k.x, k.y, way(seat), 0);
  return (
    <g data-goalie={seat}>
      <g transform={`translate(${x} ${y}) rotate(${face})`}>
        <rect
          x={-12}
          y={-28}
          width={24}
          height={56}
          rx={10}
          fill="var(--z-paper)"
          stroke="var(--z-ink)"
          strokeWidth={4.5}
        />
        <path d="M-10 -14H10M-10 14H10" stroke="var(--z-ink)" strokeWidth={3} />
      </g>
      <circle cx={x} cy={y} r={16} fill={seatColor(seat)} stroke="var(--z-ink)" strokeWidth={4.5} />
      <SideMark side={seat} x={x} y={y} />
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...rinkSounds(me) });
  const s = run.state;
  const b = s.ball;
  const look = lookAtSport(sport, s, me, { done: !!result, held: !!run.hold });
  const { attacking, quick, next, to } = look;
  const side = look.side ?? 0;
  const names = useSportNames(sport, s, me);
  const scored = names.say(s.last, 'score', 'scores');
  const second = look.supporting
    ? 'Call'
    : look.crowded
      ? look.carrying
        ? 'Pass'
        : 'Dash'
      : attacking
        ? 'Pass'
        : 'Switch';

  const call = result
    ? null
    : s.call === 'goal'
      ? `${scored}!`
      : s.call === 'quick'
        ? `${scored} on a one-timer!`
        : s.call === 'extra'
          ? 'Overtime. Next goal wins'
          : s.over
            ? "Time's up"
            : null;
  const inRange = to >= 0 && Math.hypot(target(side) - b.x, MID - b.y) < 420;

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} goals`}
        sides={look.sides}
        scores={s.scores}
        turn={result ? undefined : s.phase === 'pause' ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={10}
        label={`Hockey rink. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls="steer"
        button={attacking ? 'Shoot' : 'Check'}
        altButton={second}
        swapButton={second === 'Switch'}
        showKeys
        picks={look.picks}
        onInput={run.input}
        hint={look.crowded ? CROWDED : HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => (
          <g>
            <SportTimer
              view={v}
              at={{ x: CX, y: MID }}
              steps={s.clock}
              rate={RATE}
              note={s.extra ? 'Overtime' : `First to ${s.goal}`}
            />
            {s.k.map((k, i) => (
              <Goalie key={i} k={k} seat={i} v={v} />
            ))}
            <RunnerLayer view={v} runners={s.p}>
              {(p, i) => <Player p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />}
            </RunnerLayer>
            <SportBallMark
              view={v}
              at={b}
              r={R + 1}
              data-puck
              data-has={b.has}
              data-phase={s.phase}
              data-flight={b.flight}
            />
          </g>
        )}
      >
        <Rink />
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 10} />}
        {to >= 0 && <TargetMark at={s.p[to]} from={b} r={SIZE + 10} />}
        {inRange && (
          <g data-aim={quick ? 'quick' : 'shot'}>
            <line
              x1={b.x}
              y1={b.y}
              x2={target(side)}
              y2={s.aim[side]}
              stroke={quick ? 'var(--z-ink)' : 'var(--z-faint)'}
              strokeWidth={quick ? 5 : 3}
            />
            <circle
              cx={at(1 - side, LINE + 4)}
              cy={s.aim[side]}
              r={11}
              fill={quick ? 'var(--z-hold)' : 'var(--z-paper)'}
              stroke="var(--z-ink)"
              strokeWidth={4}
            />
          </g>
        )}
        {quick && look.seat && (
          <circle
            cx={s.p[look.seat.on].x}
            cy={s.p[look.seat.on].y}
            r={SIZE + 18}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
        )}
        {b.has < 0 && <SportTrail ball={b} r={R} bright={b.flight === 'quick'} />}
      </Playfield>
    </Board>
  );
}
