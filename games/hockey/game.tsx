import {
  Board,
  defineGame,
  type FieldView,
  type Glide,
  leaders,
  type PadInput,
  Playfield,
  Seats,
  seatColor,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  at,
  CORNER,
  CX,
  DEEP,
  dist,
  H,
  isQuick,
  type Keeper,
  LENGTH,
  LINE,
  MID,
  MOUTH,
  nextUp,
  R,
  RATE,
  SIZE,
  type Skater,
  start,
  step,
  target,
  teamOf,
  W,
  way,
} from './rink';

export const game = defineGame({
  name: 'Hockey',
  description: 'Skate three on three, pass across the ice, and beat the goalie.',
  seats: 2,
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
  setup: ({ settings, random }) => start(Number(settings.goal) || 5, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: (s) => (s.over ? { winners: leaders(s.scores) } : null),
});

const GLIDE: Glide = {
  paths: ['puck.x', 'puck.y', 'p.*.x', 'p.*.y', 'k.*.x', 'k.*.y'],
  jump: 120,
};
const HINT = {
  touch:
    'Drag to skate. Pass, then shoot right away for a one-timer. On defense, Switch takes the player nearest the puck.',
  keys: 'Skate with the arrow keys or mouse. E or right-click passes. Space or click shoots. On defense, Q or E switches players.',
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

const angle = (v: FieldView, x: number, y: number, dx: number, dy: number) => {
  const [ax, ay] = v.at(x, y);
  const [bx, by] = v.at(x + dx, y + dy);
  return (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
};

function Mark({ seat, x, y }: { seat: number; x: number; y: number }) {
  return seat ? (
    <rect x={x - 6.5} y={y - 6.5} width={13} height={13} rx={2} fill="var(--z-ink)" />
  ) : (
    <circle cx={x} cy={y} r={7} fill="var(--z-ink)" />
  );
}

function Player({ p, i, v, mine }: { p: Skater; i: number; v: FieldView; mine: boolean }) {
  const seat = teamOf(i);
  const [x, y] = v.at(p.x, p.y);
  const face = angle(v, p.x, p.y, p.fx, p.fy);
  const swing = p.hit < 16 ? -50 * Math.sin((p.hit / 16) * Math.PI) : 0;
  return (
    <g
      data-skater={i}
      data-on={mine ? seat : undefined}
      data-x={p.x.toFixed(1)}
      data-y={p.y.toFixed(1)}
      opacity={p.cool > 20 ? 0.6 : 1}
    >
      {mine && (
        <g>
          <circle
            cx={x}
            cy={y}
            r={SIZE + 10}
            fill="var(--z-hold)"
            stroke="var(--z-ink)"
            strokeWidth={3.5}
          />
        </g>
      )}
      <g transform={`translate(${x} ${y}) rotate(${face + swing})`}>
        <path
          d="M4 14L30 6L34 -8"
          fill="none"
          stroke="var(--z-ink)"
          strokeWidth={6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <circle cx={x} cy={y + 5} r={SIZE + 1} fill="var(--z-ink)" />
      <circle
        cx={x}
        cy={y}
        r={SIZE}
        fill={seatColor(seat)}
        stroke="var(--z-ink)"
        strokeWidth={4.5}
      />
      <Mark seat={seat} x={x} y={y} />
    </g>
  );
}

function Goalie({ k, seat, v }: { k: Keeper; seat: number; v: FieldView }) {
  const [x, y] = v.at(k.x, k.y);
  const face = angle(v, k.x, k.y, way(seat), 0);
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
      <Mark seat={seat} x={x} y={y} />
    </g>
  );
}

function clockText(steps: number) {
  const n = Math.ceil(steps / RATE);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

function Clock({ v, time, note }: { v: FieldView; time: string; note: string }) {
  const [x, y] = v.at(CX, MID);
  return (
    <g data-clock textAnchor="middle" dominantBaseline="central" fill="var(--z-faint)">
      <text x={x} y={y - 10} style={{ font: '800 52px var(--z-display)' }}>
        {time}
      </text>
      <text x={x} y={y + 32} fill="var(--z-muted)" style={{ font: '700 23px var(--z-body)' }}>
        {note}
      </text>
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const table = useTable();
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000 });
  const s = run.state;
  const b = s.puck;
  const done = !!result || s.over;
  const team = me === null ? null : s.team[me];
  const live = s.phase === 'play' && !done && !run.hold;
  const carrying = !!team && s.has === team.on;
  const attacking = carrying || (s.flight === 'pass' && s.side === me);
  const quick = carrying && isQuick(s);
  const time = clockText(s.clock);

  const call = result
    ? null
    : s.call === 'goal'
      ? `${table.say(s.last, 'score', 'scores')}!`
      : s.call === 'quick'
        ? `${table.say(s.last, 'score', 'scores')} on a one-timer!`
        : s.call === 'extra'
          ? 'Overtime. Next goal wins'
          : s.over
            ? "Time's up"
            : null;
  const scored = s.phase === 'pause';
  const pace = Math.hypot(b.vx, b.vy);
  const mates =
    live && team && me !== null && !(attacking && !carrying)
      ? [0, 1, 2].map((n) => me * 3 + n).filter((i) => i !== team.on)
      : [];
  const next = live && team && me !== null && !attacking ? nextUp(s, me) : -1;
  const inRange = carrying && me !== null && dist(b.x, b.y, target(me), MID) < 420;

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} goals`}
        scores={s.scores}
        turn={result ? undefined : scored ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={10}
        label={`Hockey rink. ${table.name(0)} ${s.scores[0]}, ${table.name(1)} ${s.scores[1]}`}
        flip={me === 1}
        controls="steer"
        button={attacking ? 'Shoot' : 'Check'}
        altButton={attacking ? 'Pass' : 'Switch'}
        swapButton={!attacking}
        showKeys
        picks={mates.map((i) => ({ id: i, x: s.p[i].x, y: s.p[i].y, r: SIZE + 10 }))}
        onInput={run.input}
        hint={HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => (
          <g>
            <Clock v={v} time={time} note={s.extra ? 'Overtime' : `First to ${s.goal}`} />
            {s.k.map((k, i) => (
              <Goalie key={i} k={k} seat={i} v={v} />
            ))}
            {s.p
              .map((p, i) => ({ p, i, y: v.at(p.x, p.y)[1] }))
              .sort((m, n) => m.y - n.y)
              .map(({ p, i }) => (
                <Player key={i} p={p} i={i} v={v} mine={!!team && team.on === i && !done} />
              ))}
            <circle
              data-puck
              data-has={s.has}
              data-phase={s.phase}
              data-flight={s.flight}
              cx={v.at(b.x, b.y)[0]}
              cy={v.at(b.x, b.y)[1]}
              r={R + 1}
              fill="var(--z-ink)"
              stroke="var(--z-paper)"
              strokeWidth={2.5}
            />
          </g>
        )}
      >
        <Rink />
        {next >= 0 && (
          <circle
            data-next={next}
            cx={s.p[next].x}
            cy={s.p[next].y}
            r={SIZE + 10}
            fill="none"
            stroke="var(--z-ink)"
            strokeOpacity={0.6}
            strokeWidth={3.5}
            strokeDasharray="9 8"
          />
        )}
        {live && carrying && team && me !== null && (
          <g>
            <line
              x1={b.x}
              y1={b.y}
              x2={s.p[team.to].x}
              y2={s.p[team.to].y}
              stroke="var(--z-ink)"
              strokeOpacity={0.45}
              strokeWidth={4}
              strokeDasharray="4 14"
              strokeLinecap="round"
            />
            <circle
              cx={s.p[team.to].x}
              cy={s.p[team.to].y}
              r={SIZE + 10}
              fill="none"
              stroke="var(--z-ink)"
              strokeOpacity={0.6}
              strokeWidth={3.5}
              strokeDasharray="9 8"
            />
            {inRange && (
              <g data-aim={quick ? 'quick' : 'shot'}>
                <line
                  x1={b.x}
                  y1={b.y}
                  x2={target(me)}
                  y2={team.aim}
                  stroke={quick ? 'var(--z-ink)' : 'var(--z-faint)'}
                  strokeWidth={quick ? 5 : 3}
                />
                <circle
                  cx={at(1 - me, LINE + 4)}
                  cy={team.aim}
                  r={11}
                  fill={quick ? 'var(--z-hold)' : 'var(--z-paper)'}
                  stroke="var(--z-ink)"
                  strokeWidth={4}
                />
              </g>
            )}
          </g>
        )}
        {quick && team && (
          <circle
            cx={s.p[team.on].x}
            cy={s.p[team.on].y}
            r={SIZE + 18}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
        )}
        {s.has < 0 && pace > 300 && (
          <line
            x1={b.x - b.vx * 0.09}
            y1={b.y - b.vy * 0.09}
            x2={b.x}
            y2={b.y}
            stroke={s.flight === 'quick' ? 'var(--z-hold)' : 'var(--z-ink)'}
            strokeOpacity={s.flight === 'quick' ? 1 : 0.15}
            strokeWidth={R * 1.7}
            strokeLinecap="round"
          />
        )}
      </Playfield>
    </Board>
  );
}
