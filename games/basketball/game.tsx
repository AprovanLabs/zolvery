import {
  Board,
  CountdownRing,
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
  SportBallMark,
  type SportLook,
  type SportSpot,
  SportTimer,
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  ARC,
  action,
  type Ball,
  CLOSE,
  CX,
  contest,
  GOAL,
  H,
  HANG,
  HOOP,
  JUMP,
  MID,
  MOST,
  PEAK,
  R,
  RIM_Z,
  SIZE,
  sport,
  start,
  step,
  toHoop,
  W,
  windowOf,
} from './play';
import { courtSounds } from './sounds';

const { at, way } = sport.court;

export const game = defineGame({
  name: 'Basketball',
  description: 'Dribble, pass, and time your shot in a quick game of three on three.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [11, 21, 31].map((n) => ({ value: String(n), label: `${n} points` })),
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

const GLIDE = sport.glide(['ball.z', 'still']);
const HINT = {
  touch: 'Drag to dribble. Hold Shoot and let go in the green zone. Tap a teammate to pass.',
  keys: 'Move with the arrow keys or mouse. Hold Space or click to shoot. E or right-click passes. Q switches on defense.',
};
const CROWDED = {
  touch:
    'Drag to dribble. Hold Shoot and let go in the green zone. Call asks a teammate for the ball.',
  keys: 'Move with the arrow keys or mouse. Hold Space or click to shoot. E or right-click passes or calls for the ball.',
};
const CALLS: Record<string, string> = {
  two: '+2',
  three: 'Three!',
  dunk: 'Slam!',
  swish: 'Swish!',
  oop: 'Alley-oop!',
  block: 'Blocked!',
  steal: 'Steal!',
  ankles: 'Ankle breaker!',
  clock: 'Shot clock',
  extra: 'Overtime. Next basket wins',
};

const BALL = '#d9480f';
/** How far up the picture a unit of height draws. */
const lift = (v: FieldView) => (v.turned ? 0.35 : 0.7);
const MARGIN = 16;
const RIM = 21;

function Court() {
  const end = (seat: number) => (
    <g key={seat} transform={seat ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
      <path
        d={`M0 ${MID - ARC}H${HOOP}A${ARC} ${ARC} 0 0 1 ${HOOP} ${MID + ARC}H0`}
        fill="none"
        stroke="var(--z-faint)"
        strokeWidth={5}
      />
      <rect
        x={0}
        y={MID - 80}
        width={210}
        height={160}
        fill="var(--z-soft)"
        stroke="var(--z-faint)"
        strokeWidth={4}
      />
      <circle cx={210} cy={MID} r={60} fill="none" stroke="var(--z-faint)" strokeWidth={4} />
      <path
        d={`M${HOOP - 20} ${MID - 44}H${HOOP}a44 44 0 0 1 0 88H${HOOP - 20}`}
        fill="none"
        stroke="var(--z-used)"
        strokeWidth={4}
      />
    </g>
  );
  return (
    <g>
      <rect width={W} height={H} rx={14} fill="var(--z-paper)" />
      <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-used)" strokeWidth={5} />
      <circle
        cx={CX}
        cy={MID}
        r={88}
        fill="var(--z-paper)"
        stroke="var(--z-used)"
        strokeWidth={5}
      />
      {end(0)}
      {end(1)}
      <rect width={W} height={H} rx={14} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
    </g>
  );
}

function facing(v: FieldView, p: { x: number; y: number }, fx: number, fy: number) {
  const [ax, ay] = v.at(p.x, p.y);
  const [bx, by] = v.at(p.x + fx, p.y + fy);
  return [bx - ax, by - ay];
}

function Hooper({
  p,
  i,
  v,
  ring,
  air,
  rise,
  tag,
}: {
  p: Runner;
  i: number;
  v: FieldView;
  ring: ReturnType<SportLook['ring']>;
  air: number;
  rise: number;
  tag?: string;
}) {
  const [x, y] = v.at(p.x, p.y);
  const up = air > 0 ? Math.sin((air / JUMP) * Math.PI) : rise ? Math.min(1, rise / PEAK) * 0.6 : 0;
  const reach = p.hit < 14 ? 14 * Math.sin((p.hit / 14) * Math.PI) : 0;
  const sway = p.stun ? Math.sin(p.stun * 0.7) * 4 : 0;
  const hand = up > 0 ? 25 : 17 + reach;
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
        transform={`translate(${sway} ${-up * 22})`}
        swing={up > 0 ? -90 - fieldAngle(v, p.x, p.y, p.fx, p.fy) : 0}
        held={
          <g fill="var(--z-ink)">
            <circle cx={hand} cy={17} r={7.5} />
            <circle cx={hand} cy={-17} r={7.5} />
          </g>
        }
      />
    </g>
  );
}

function Hoop({ seat, v, swish }: { seat: number; v: FieldView; swish: number }) {
  const spot = { x: at(seat, HOOP), y: MID };
  const [x, y] = v.at(spot.x, spot.y);
  const [fx, fy] = facing(v, spot, way(seat), 0);
  const top = y - RIM_Z * lift(v);
  const drop = 24 + swish * 10;
  const rim = (
    <g>
      <path
        d={`M${x - RIM} ${top}L${x - 11} ${top + drop}H${x + 11}L${x + RIM} ${top}Z`}
        fill="var(--z-paper)"
        fillOpacity={0.85}
        stroke="var(--z-ink)"
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <path
        d={`M${x - 8} ${top + 4}L${x + 3} ${top + drop}M${x + 8} ${top + 4}L${x - 3} ${top + drop}M${x - 15} ${top + 13}H${x + 15}`}
        stroke="var(--z-ink)"
        strokeWidth={2}
      />
      <ellipse
        cx={x}
        cy={top}
        rx={RIM}
        ry={RIM * 0.55}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={10}
      />
      <ellipse cx={x} cy={top} rx={RIM} ry={RIM * 0.55} fill="none" stroke={BALL} strokeWidth={5} />
    </g>
  );
  if (!v.turned) {
    const bx = x - fx * (RIM + 8);
    return (
      <g data-hoop={seat}>
        <path
          d={`M${x - fx * 52} ${y}V${top - 16}H${bx}`}
          fill="none"
          stroke="var(--z-ink)"
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect
          x={bx - 7}
          y={top - 46}
          width={14}
          height={66}
          rx={6}
          fill={seatColor(seat)}
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
        {rim}
      </g>
    );
  }
  // Seen end on, the backboard lies flat behind the rim so the rim stays in sight.
  const far = fy > 0;
  const by = far ? top - 26 : top + drop + 14;
  return (
    <g data-hoop={seat}>
      <path
        d={`M${x} ${far ? -6 : W + 6}V${by}M${x} ${by}V${top}`}
        stroke="var(--z-ink)"
        strokeWidth={8}
      />
      <rect
        x={x - 52}
        y={by - 8}
        width={104}
        height={16}
        rx={7}
        fill={seatColor(seat)}
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      {rim}
    </g>
  );
}

function BallMark({ b, v, phase, spin }: { b: Ball; v: FieldView; phase: string; spin: number }) {
  return (
    <SportBallMark
      view={v}
      at={{ x: b.x, y: b.y, z: Math.max(1, b.z) }}
      r={R + 2}
      fill={BALL}
      lift={lift(v)}
      data-ball
      data-has={b.has}
      data-phase={phase}
      data-flight={b.flight}
    >
      {(r) => (
        <g transform={`rotate(${spin})`} fill="none">
          <circle r={r + 3} stroke="var(--z-paper)" strokeWidth={3} />
          <path
            d={`M${-r} 0H${r}M0 ${-r}V${r}M${-r * 0.7} ${-r * 0.7}Q${-r * 0.2} 0 ${-r * 0.7} ${r * 0.7}M${r * 0.7} ${-r * 0.7}Q${r * 0.2} 0 ${r * 0.7} ${r * 0.7}`}
            stroke="var(--z-ink)"
            strokeWidth={2}
          />
        </g>
      )}
    </SportBallMark>
  );
}

function bounds(v: FieldView) {
  return v.turned ? [H, W] : [W, H];
}

/** Steps of standing still before the meter shows what a shot would get. */
const PREVIEW = 3;

/**
 * The shot meter. With `most` it previews the window while the carrier stands
 * still, and outlines how far standing still can grow it.
 */
function Meter({
  p,
  v,
  rise,
  win,
  most,
  fade = 1,
}: {
  p: SportSpot;
  v: FieldView;
  rise: number;
  win: number;
  most?: number;
  fade?: number;
}) {
  const [x, y] = v.at(p.x, p.y);
  const [w, h] = bounds(v);
  const k = Math.max(1, Math.min(1.3, v.px / 1.2));
  const tall = 150 * k;
  const wide = 26 * k;
  const mx = x > w - 100 * k ? x - 48 - wide : x + 48;
  const my = Math.max(8, Math.min(h - tall - 8, y - tall + 30));
  const level = (n: number) => my + tall - (n / MOST) * tall;
  const inside = Math.abs(rise - PEAK) <= win;
  const zone = (n: number) => ({
    x: mx,
    y: level(PEAK + n + 0.5),
    width: wide,
    height: ((n * 2 + 1) / MOST) * tall,
  });
  const mark = most === undefined ? { 'data-meter': inside ? 'in' : 'out' } : { 'data-steady': '' };
  return (
    <g {...mark} data-win={win} opacity={fade} pointerEvents="none">
      <rect x={mx} y={my} width={wide} height={tall} rx={9} fill="var(--z-paper)" />
      {most !== undefined && most > win && (
        <rect {...zone(most)} fill="var(--z-good)" fillOpacity={0.3} />
      )}
      <rect {...zone(win)} fill="var(--z-good)" stroke="var(--z-ink)" strokeWidth={2.5} />
      {most === undefined && (
        <rect
          x={mx + wide / 2 - 4}
          y={level(rise)}
          width={8}
          height={my + tall - level(rise)}
          rx={4}
          fill="var(--z-ink)"
        />
      )}
      <rect
        x={mx}
        y={my}
        width={wide}
        height={tall}
        rx={9}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={4.5}
      />
      {most === undefined && (
        <rect
          x={mx - 7}
          y={level(rise) - 5}
          width={wide + 14}
          height={10}
          rx={5}
          fill={inside ? 'var(--z-hold)' : 'var(--z-ink)'}
          stroke="var(--z-ink)"
          strokeWidth={3}
        />
      )}
    </g>
  );
}

function Note({ p, v, text, under }: { p: SportSpot; v: FieldView; text: string; under: boolean }) {
  const [x, y] = v.at(p.x, p.y);
  const [w, h] = bounds(v);
  return (
    <text
      data-note
      x={Math.max(110, Math.min(w - 110, x))}
      y={(under && y < h - 100) || y < (v.turned ? W / 2 : 100) ? y + 72 : y - 62}
      textAnchor="middle"
      fill="var(--z-ink)"
      stroke="var(--z-paper)"
      strokeWidth={7}
      strokeLinejoin="round"
      paintOrder="stroke"
      style={{ font: '800 28px var(--z-display)' }}
    >
      {text}
    </text>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...courtSounds(me) });
  const s = run.state;
  const b = s.ball;
  const look = lookAtSport(sport, s, me, { done: !!result, held: !!run.hold });
  const { live, carrying, attacking, quick, next, to } = look;
  const side = look.side ?? 0;
  const names = useSportNames(sport, s, me);
  const second = look.supporting
    ? 'Call'
    : look.crowded
      ? carrying
        ? 'Pass'
        : 'Dash'
      : attacking
        ? 'Pass'
        : 'Switch';
  const scored = s.phase === 'pause';
  const shotLeft = Math.ceil(s.shot / sport.rate);
  const minor = s.call === 'steal' || s.call === 'block' || s.call === 'ankles';
  const call = result ? null : s.call && !minor ? CALLS[s.call] : s.over ? "Time's up" : null;
  const mine = look.seat ? s.p[look.seat.on] : null;
  const far = carrying && mine ? toHoop(side, mine) : 0;
  const goal = sport.court.goal(side);
  const aiming = carrying && s.rise === 0;
  const steady = live && aiming && far >= CLOSE && far < ARC + 150 && s.still > PREVIEW;

  let note = '';
  let noted = mine;
  if (live && minor) {
    note = CALLS[s.call];
    noted = s.p[b.by];
    if (s.seats.length > 2 && noted !== mine) note = '';
  } else if (live && aiming) {
    if (shotLeft <= 5) note = `${shotLeft}s`;
    else if (quick && far > CLOSE && far < ARC + 60 && contest(s, b.has) < 0.4) note = 'Open look';
  } else if (live && b.flight === 'shot' && b.side === look.side && s.rel !== 2 && b.age < 40) {
    note = s.rel === 0 ? 'Perfect' : s.rel < 0 ? 'Early' : 'Late';
    noted = s.p[b.by];
    if (s.seats.length > 2 && noted !== mine) note = '';
  }

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} points`}
        sides={look.sides}
        scores={s.scores}
        turn={result ? undefined : scored ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={MARGIN}
        label={`Basketball court. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls="steer"
        button={me === null ? 'Shoot' : action(s, me)}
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
              rate={sport.rate}
              note={s.extra ? 'Overtime' : `First to ${s.goal}`}
            />
            {[0, 1].map((seat) => (
              <Hoop
                key={seat}
                seat={seat}
                v={v}
                swish={scored && b.side !== seat ? Math.max(0, (s.wait - 45) / 30) : 0}
              />
            ))}
            <RunnerLayer view={v} runners={s.p}>
              {(p, i) => (
                <Hooper
                  p={p}
                  i={i}
                  v={v}
                  ring={look.ring(i)}
                  air={s.air[i]}
                  rise={b.has === i ? s.rise : 0}
                  tag={names.tag(i)}
                />
              )}
            </RunnerLayer>
            <BallMark b={b} v={v} phase={s.phase} spin={(s.t * (b.has >= 0 ? 3 : 9)) % 360} />
            {carrying && mine && s.rise > 0 && <Meter p={mine} v={v} rise={s.rise} win={s.win} />}
            {steady && mine && (
              <Meter
                p={mine}
                v={v}
                rise={0}
                win={windowOf(s)}
                most={windowOf(s, 1)}
                fade={Math.min(0.85, (s.still - PREVIEW) / 6)}
              />
            )}
            {note && noted && (
              <Note p={noted} v={v} text={note} under={b.flight === 'shot' || steady} />
            )}
          </g>
        )}
      >
        <Court />
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 12} />}
        {to >= 0 && mine && aiming && <TargetMark at={s.p[to]} from={mine} r={SIZE + 12} />}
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
        {live && aiming && far > ARC && far < ARC + 70 && (
          <path
            d={`M${goal.x} ${MID - ARC}A${ARC} ${ARC} 0 0 ${side ? 1 : 0} ${goal.x} ${MID + ARC}`}
            fill="none"
            stroke="var(--z-ink)"
            strokeOpacity={0.5}
            strokeWidth={5}
          />
        )}
        {b.flight === 'board' && (
          <g data-land>
            <circle cx={s.land.x} cy={s.land.y} r={36} fill="var(--z-hold)" fillOpacity={0.6} />
            <CountdownRing at={s.land} left={1 - b.age / HANG} r={14} close={50} />
          </g>
        )}
      </Playfield>
    </Board>
  );
}
