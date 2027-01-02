import {
  Board,
  CountdownRing,
  defineGame,
  type FieldView,
  fieldAngle,
  type Keeper,
  LandingMark,
  lookAtPlay,
  type PadInput,
  Playfield,
  PlayTimers,
  ReleaseNote,
  type Runner,
  RunnerFigure,
  RunnerLayer,
  Seats,
  ShotMeterBar,
  SideMark,
  SportBallMark,
  SportNote,
  SportTrail,
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  BOX,
  BOX_HALF,
  CLOSE,
  CX,
  DEEP,
  FAR,
  GOAL,
  H,
  inBox,
  isShot,
  LINE,
  MID,
  MOUTH,
  R,
  SIZE,
  sport,
  start,
  step,
  toGoal,
  W,
  way,
} from './pitch';
import { pitchSounds } from './sounds';

export const game = defineGame({
  name: 'Soccer',
  description: 'Dribble, cross, and volley past the keeper in three-on-three soccer.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [3, 5, 7].map((n) => ({ value: String(n), label: `${n} goals` })),
    },
  },
  setup: ({ settings, random, seats, squad }) =>
    start(Number(settings.goal) || GOAL, random, seats, squad),
  moves: {},
  realtime: {
    rate: sport.rate,
    maxSteps: sport.maxSteps,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: sport.end,
});

const GLIDE = sport.glide();
const HINT = {
  touch:
    'Drag to dribble. Hold Shoot and let go in the green zone. Tap a teammate to pass. Shoot during a pass into the box for a volley.',
  keys: 'Move with the arrow keys or mouse. Hold Space or click to shoot. E or right-click passes. Q switches on defense.',
};
const CROWDED = {
  touch:
    'Drag to dribble. Hold Shoot and let go in the green zone. Call asks a teammate for the ball.',
  keys: 'Move with the arrow keys or mouse. Hold Space or click to shoot. E or right-click passes or calls for the ball.',
};
const CALLS: Record<string, string> = {
  goal: 'Goal!',
  quick: 'Top corner!',
  volley: 'Volley!',
  clock: 'Out of time',
  extra: 'Golden goal. Next goal wins',
};
const NOTES: Record<string, string> = {
  steal: 'Won it!',
  block: 'Blocked!',
  save: 'Saved!',
  trip: 'Wrong-footed!',
};
const BUTTONS = {
  shoot: 'Shoot',
  finish: 'Finish',
  cut: 'Cut',
  tackle: 'Tackle',
  block: 'Block',
  jump: 'Jump',
  dash: 'Dash',
};
const PREVIEW = 3;
const STRIPES = 8;

function Pitch() {
  const long = W - LINE * 2;
  const stripe = long / STRIPES;
  const end = (side: number) => (
    <g key={side} transform={side ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
      <g fill="none" stroke="var(--z-faint)" strokeWidth={4}>
        <path d={`M${LINE} ${MID - BOX_HALF}H${LINE + BOX}V${MID + BOX_HALF}H${LINE}`} />
        <path d={`M${LINE} ${MID - 112}H${LINE + 70}V${MID + 112}H${LINE}`} />
        <path d={`M${LINE + BOX} ${MID - 62}A75 75 0 0 1 ${LINE + BOX} ${MID + 62}`} />
      </g>
      <circle cx={LINE + 140} cy={MID} r={5} fill="var(--z-faint)" />
      <g data-goal={side}>
        <rect
          x={LINE - DEEP}
          y={MID - MOUTH}
          width={DEEP}
          height={MOUTH * 2}
          rx={6}
          fill="var(--z-paper)"
        />
        <path
          d={`${[1, 2].map((k) => `M${LINE - k * 15} ${MID - MOUTH}V${MID + MOUTH}`).join('')}${[-60, -30, 0, 30, 60].map((o) => `M${LINE - DEEP} ${MID + o}H${LINE}`).join('')}`}
          stroke="var(--z-faint)"
          strokeWidth={2.5}
        />
        <path
          d={`M${LINE} ${MID - MOUTH}H${LINE - DEEP + 8}q-8 0 -8 8V${MID + MOUTH - 8}q0 8 8 8H${LINE}`}
          fill="none"
          stroke="var(--z-ink)"
          strokeWidth={6}
          strokeLinejoin="round"
        />
        <line
          x1={LINE}
          y1={MID - MOUTH}
          x2={LINE}
          y2={MID + MOUTH}
          stroke={seatColor(side)}
          strokeWidth={7}
        />
      </g>
    </g>
  );
  return (
    <g>
      <rect x={LINE} width={long} height={H} fill="var(--z-paper)" />
      {Array.from({ length: STRIPES / 2 }, (_, k) => (
        <rect key={k} x={LINE + k * 2 * stripe} width={stripe} height={H} fill="var(--z-soft)" />
      ))}
      <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-faint)" strokeWidth={4} />
      <circle cx={CX} cy={MID} r={88} fill="none" stroke="var(--z-faint)" strokeWidth={4} />
      <circle cx={CX} cy={MID} r={6} fill="var(--z-faint)" />
      {end(0)}
      {end(1)}
      <path
        d={`M${LINE} ${MID - MOUTH}V0H${W - LINE}V${MID - MOUTH}M${W - LINE} ${MID + MOUTH}V${H}H${LINE}V${MID + MOUTH}`}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={7}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </g>
  );
}

function Player({
  p,
  i,
  v,
  ring,
  up,
  tag,
}: {
  p: Runner;
  i: number;
  v: FieldView;
  ring: 'mine' | 'mate' | null;
  up: number;
  tag?: string;
}) {
  const [x, y] = v.at(p.x, p.y);
  const kick = p.hit < 14 ? 14 * Math.sin((p.hit / 14) * Math.PI) : 0;
  const sway = p.stun ? Math.sin(p.stun * 0.7) * 4 : 0;
  const stride = Math.min(1, Math.hypot(p.vx, p.vy) / 200) * Math.sin((p.x + p.y) * 0.12) * 7;
  return (
    <g data-player={i} data-on={ring === 'mine' ? sport.sideOf(i) : undefined}>
      {up > 0 && (
        <ellipse cx={x} cy={y + 4} rx={SIZE} ry={SIZE * 0.7} fill="var(--z-ink)" opacity={0.25} />
      )}
      <RunnerFigure
        view={v}
        at={p}
        side={sport.sideOf(i)}
        r={SIZE * (1 + up * 0.12)}
        ring={ring}
        tag={tag}
        dim={!!p.stun}
        transform={`translate(${sway} ${-up * 16})`}
        held={
          <g fill="var(--z-ink)">
            <ellipse cx={20 + kick + stride} cy={10} rx={10} ry={6.5} />
            <ellipse cx={20 - stride} cy={-10} rx={10} ry={6.5} />
          </g>
        }
      />
    </g>
  );
}

function Goalie({ k, side, v }: { k: Keeper; side: number; v: FieldView }) {
  const [x, y] = v.at(k.x, k.y);
  const face = fieldAngle(v, k.x, k.y, way(side), 0);
  const wide = 30 + (k.hit < 20 ? 10 * Math.sin((k.hit / 20) * Math.PI) : 0);
  return (
    <g data-keeper={side}>
      <g transform={`translate(${x} ${y}) rotate(${face})`}>
        <path
          d={`M0 ${-wide}V${wide}`}
          stroke="var(--z-ink)"
          strokeWidth={9}
          strokeLinecap="round"
        />
        {[-wide, wide].map((o) => (
          <circle
            key={o}
            cx={4}
            cy={o}
            r={10}
            fill="var(--z-paper)"
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
        ))}
      </g>
      <circle cx={x} cy={y} r={18} fill={seatColor(side)} stroke="var(--z-ink)" strokeWidth={4.5} />
      <SideMark side={side} x={x} y={y} r={6} />
    </g>
  );
}

const PENTAGON = [0, 1, 2, 3, 4]
  .map((k) => {
    const a = (k * 2 * Math.PI) / 5;
    return `${(Math.cos(a) * 0.45).toFixed(3)},${(Math.sin(a) * 0.45).toFixed(3)}`;
  })
  .join(' ');

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...pitchSounds(me) });
  const s = run.state;
  const b = s.ball;
  const look = lookAtPlay(sport, s, me, { done: !!result, held: !!run.hold });
  const { live, carrying, quick, next, to, mine, meter, aiming } = look;
  const side = look.side ?? 0;
  const names = useSportNames(sport, s, me);
  const call = result
    ? null
    : s.call && CALLS[s.call]
      ? CALLS[s.call]
      : s.over
        ? "Time's up"
        : null;
  const far = carrying && mine ? toGoal(side, mine) : 0;
  const ready = live && carrying && !aiming;
  const steady = ready && !!meter && far >= CLOSE && far < FAR + 120 && meter.still > PREVIEW;
  const volley =
    live &&
    b.flight === 'pass' &&
    !!look.seat &&
    b.recv === look.seat.on &&
    !!mine &&
    inBox(side, mine);
  const land = b.flight === 'rebound' ? sport.landing(b) : null;
  const goal = sport.court.goal(side);

  let note = '';
  let noted = mine as { x: number; y: number } | null;
  if (live && NOTES[s.call]) {
    note = NOTES[s.call];
    noted = s.call === 'save' ? s.kit.k![s.last] : (s.p[b.by] ?? mine);
    if (s.seats.length > 2 && s.call !== 'save' && noted !== mine) note = '';
  } else if (volley) note = look.seat!.queued ? 'Volley!' : 'Volley?';
  else if (ready && quick && far > CLOSE && far < FAR && sport.pressure(s, b.has) < 0.4)
    note = 'Open look';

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
        margin={12}
        label={`Soccer pitch. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls="steer"
        button={me === null ? 'Shoot' : volley ? 'Volley' : BUTTONS[look.action]}
        altButton={look.second}
        swapButton={look.swap}
        showKeys
        picks={look.picks}
        onInput={run.input}
        hint={look.crowded ? CROWDED : HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => (
          <g>
            <PlayTimers view={v} sport={sport} state={s} />
            {s.kit.k!.map((k, i) => (
              <Goalie key={i} k={k} side={i} v={v} />
            ))}
            <RunnerLayer view={v} runners={s.p}>
              {(p, i) => (
                <Player
                  p={p}
                  i={i}
                  v={v}
                  ring={look.ring(i)}
                  up={sport.lift(s, i)}
                  tag={names.tag(i)}
                />
              )}
            </RunnerLayer>
            <SportBallMark
              view={v}
              at={b}
              r={R + 2}
              fill="var(--z-paper)"
              lift={v.turned ? 0.4 : 0.6}
              data-ball
              data-has={b.has}
              data-phase={s.phase}
              data-flight={b.flight}
            >
              {(r) => (
                <g transform={`rotate(${(b.x + b.y) * 2}) scale(${r})`}>
                  <polygon points={PENTAGON} fill="var(--z-ink)" />
                  <path
                    d="M0.45 0H1M0.14 0.43L0.31 0.95M-0.36 0.26L-0.81 0.59M-0.36 -0.26L-0.81 -0.59M0.14 -0.43L0.31 -0.95"
                    stroke="var(--z-ink)"
                    strokeWidth={0.13}
                  />
                </g>
              )}
            </SportBallMark>
            {carrying && mine && meter && aiming && (
              <ShotMeterBar view={v} at={mine} meter={sport.meter!} state={meter} />
            )}
            {steady && mine && meter && me !== null && (
              <ShotMeterBar
                view={v}
                at={mine}
                meter={sport.meter!}
                state={meter}
                win={sport.zone(s, me)}
                preview={sport.zone(s, me, 1)}
                fade={Math.min(0.85, (meter.still - PREVIEW) / 6)}
              />
            )}
            {note && noted ? (
              <SportNote view={v} at={noted} text={note} under={steady} />
            ) : (
              live &&
              meter && (
                <ReleaseNote view={v} at={s.p[meter.by]} meter={sport.meter!} state={meter} />
              )
            )}
          </g>
        )}
      >
        <Pitch />
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 12} />}
        {to >= 0 && mine && ready && <TargetMark at={s.p[to]} from={mine} r={SIZE + 12} />}
        {live &&
          s.seats.map(
            (t, k) =>
              t.ask &&
              t.side === look.side && (
                <g key={k} data-ask={t.on}>
                  <CountdownRing at={s.p[t.on]} left={t.ask / sport.steps(1.2)} r={SIZE + 20} />
                </g>
              ),
          )}
        {live && carrying && far < FAR + 40 && s.kit.aim !== undefined && (
          <g data-aim>
            {aiming && (
              <line
                x1={b.x}
                y1={b.y}
                x2={goal.x}
                y2={s.kit.aim}
                stroke="var(--z-ink)"
                strokeOpacity={0.4}
                strokeWidth={4}
                strokeDasharray="14 12"
              />
            )}
            <circle
              cx={goal.x - way(side) * 4}
              cy={s.kit.aim}
              r={10}
              fill={aiming || quick ? 'var(--z-hold)' : 'var(--z-paper)'}
              stroke="var(--z-ink)"
              strokeWidth={4}
            />
          </g>
        )}
        {land && <LandingMark at={land} left={sport.left(b)} />}
        {b.has < 0 && b.z < 20 && (
          <SportTrail ball={b} r={R} bright={isShot(s) && b.flight !== 'shot'} />
        )}
      </Playfield>
    </Board>
  );
}
