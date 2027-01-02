import {
  Board,
  CountdownRing,
  defineGame,
  type FieldView,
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
  SportBallMark,
  SportCountdown,
  type SportLook,
  SportNote,
  type SportSpot,
  SportTrail,
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  type Ball,
  balls,
  CATCH,
  CX,
  FREEZE,
  forced,
  frozen,
  GAP,
  GOAL,
  H,
  HOLD,
  held,
  meter,
  nextFor,
  R,
  SIZE,
  type State,
  sport,
  start,
  step,
  threat,
  thrown,
  W,
} from './play';
import { gymSounds } from './sounds';

export const game = defineGame({
  name: 'Dodgeball',
  description: 'Throw, dodge, and catch in a quick game of three on three.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [6, 10, 15].map((n) => ({ value: String(n), label: `${n} points` })),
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
    'Drag to move and grab a ball. Hold Throw and let go in the green. Dodge or Catch what comes back.',
  keys: 'Move with the arrow keys or mouse. Hold Space or click to throw. E or right-click dodges. Q switches.',
};
const CROWDED = {
  touch: HINT.touch,
  keys: 'Move with the arrow keys or mouse. Hold Space or click to throw. E or right-click dodges.',
};
const CALLS: Record<string, string> = {
  catch: 'Caught! +2',
  extra: 'Overtime. Next point wins',
};
const BALL = '#e5484d';
const MARGIN = 16;

function Court() {
  return (
    <g>
      <rect width={W} height={H} rx={14} fill="var(--z-paper)" />
      <rect x={CX - GAP} width={GAP * 2} height={H} fill="var(--z-soft)" />
      {[0, 1].map((side) => (
        <g key={side}>
          <line
            x1={CX + (side ? GAP : -GAP)}
            x2={CX + (side ? GAP : -GAP)}
            y1={0}
            y2={H}
            stroke="var(--z-faint)"
            strokeWidth={4}
          />
          <path
            data-end={side}
            d={`M${sport.court.at(side, 14)} 90v90m0 200v90`}
            stroke={seatColor(side)}
            strokeWidth={10}
            strokeLinecap="round"
          />
        </g>
      ))}
      <line
        x1={CX}
        y1={0}
        x2={CX}
        y2={H}
        stroke="var(--z-used)"
        strokeWidth={4}
        strokeDasharray="18 14"
      />
      <rect width={W} height={H} rx={14} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
    </g>
  );
}

function Dodger({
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
  const [x, y] = v.at(p.x, p.y);
  const ice = frozen(s, i);
  const g = s.grab[i];
  const b = held(s, i);
  const reach = p.hit < 14 ? 12 * Math.sin((p.hit / 14) * Math.PI) : 0;
  const wind = b && b.m.rise > 0 ? Math.min(1, b.m.rise / meter.peak) : 0;
  const shake =
    ice && p.stun! > FREEZE * sport.rate - 16
      ? Math.sin(p.stun! * 1.6) * 5
      : g < 0
        ? Math.sin(g) * 2.5
        : 0;
  const [bx, by] = v.at(p.x - p.vx * 0.07, p.y - p.vy * 0.07);
  const blink = s.safe[i] > 0 && Math.floor(s.safe[i] / 6) % 2 === 0;
  return (
    <g
      data-player={i}
      data-on={ring === 'mine' ? sport.sideOf(i) : undefined}
      data-frozen={ice || undefined}
      data-grab={g > 0 || undefined}
      data-dash={p.dash > 0 || undefined}
    >
      {p.dash > 0 && (
        <circle cx={bx} cy={by} r={SIZE * 0.85} fill={seatColor(sport.sideOf(i))} opacity={0.45} />
      )}
      <RunnerFigure
        view={v}
        at={p}
        side={sport.sideOf(i)}
        r={SIZE}
        ring={ring}
        tag={tag}
        dim={blink}
        transform={shake ? `translate(${shake} 0)` : undefined}
        held={
          ice ? undefined : (
            <g fill="var(--z-ink)">
              <circle
                cx={g > 0 ? 27 : 17 + reach - wind * 26}
                cy={g > 0 ? 21 : 17 + wind * 6}
                r={7.5}
              />
              <circle cx={g > 0 ? 27 : 17 + reach} cy={g > 0 ? -21 : -17} r={7.5} />
            </g>
          )
        }
      />
      {ice && (
        <g data-ice transform={shake ? `translate(${shake} 0)` : undefined}>
          <rect
            x={x - SIZE - 3}
            y={y - SIZE - 3}
            width={SIZE * 2 + 6}
            height={SIZE * 2 + 6}
            rx={10}
            fill="var(--z-paper)"
            fillOpacity={0.25}
            stroke="var(--z-ink)"
            strokeWidth={3.5}
          />
          <path
            d={`M${x} ${y - 11}V${y + 11}M${x - 10} ${y - 6}L${x + 10} ${y + 6}M${x - 10} ${y + 6}L${x + 10} ${y - 6}`}
            stroke="var(--z-ink)"
            strokeWidth={8}
            strokeLinecap="round"
          />
          <path
            d={`M${x} ${y - 11}V${y + 11}M${x - 10} ${y - 6}L${x + 10} ${y + 6}M${x - 10} ${y + 6}L${x + 10} ${y - 6}`}
            stroke="var(--z-paper)"
            strokeWidth={3.5}
            strokeLinecap="round"
          />
        </g>
      )}
    </g>
  );
}

/** How high a ball is drawn. */
function height(b: Ball) {
  if (b.has >= 0) return b.m.rise > 0 ? 14 + Math.min(1, b.m.rise / meter.peak) * 16 : 10;
  if (thrown(b)) return 22 + Math.sin(Math.min(1, b.age / 50) * Math.PI) * 14;
  const v = Math.hypot(b.vx, b.vy);
  return v > 60 ? Math.abs(Math.sin(b.age / 7)) * Math.min(22, v / 14) : 0;
}

function BallMark({ b, i, v, phase }: { b: Ball; i: number; v: FieldView; phase: string }) {
  const spin = b.has >= 0 ? 0 : (b.x + b.y) * 1.5;
  return (
    <SportBallMark
      view={v}
      at={{ x: b.x, y: b.y, z: height(b) }}
      r={R + 1}
      fill={BALL}
      lift={v.turned ? 0.35 : 0.6}
      data-ball={i}
      data-has={b.has}
      data-phase={phase}
      data-flight={b.flight}
    >
      {(r) => (
        <g transform={`rotate(${spin})`} fill="none" stroke="var(--z-ink)" strokeWidth={2.5}>
          <path d={`M${-r * 0.92} ${-r * 0.35}Q0 ${r * 0.15} ${r * 0.92} ${-r * 0.35}`} />
          <path d={`M${-r * 0.92} ${r * 0.4}Q0 ${r * 0.85} ${r * 0.92} ${r * 0.4}`} />
        </g>
      )}
    </SportBallMark>
  );
}

/** The place on the field drawn `dx` and `dy` away from `p` in the picture. */
function beside(v: FieldView, p: SportSpot, dx: number, dy: number): SportSpot {
  const [x, y] = v.at(p.x, p.y);
  const [ax, ay] = v.at(p.x + 1, p.y);
  const [bx, by] = v.at(p.x, p.y + 1);
  return { x: p.x + (ax - x) * dx + (ay - y) * dy, y: p.y + (bx - x) * dx + (by - y) * dy };
}

/** Keeps the meter behind the thrower, clear of the aim. */
function meterAt(v: FieldView, p: SportSpot) {
  if (v.turned) return p;
  const [x] = v.at(p.x, p.y);
  return x > 100 && x <= W - 130 ? beside(v, p, -122, 0) : p;
}

/** A warning lane from a runner winding up to the one they aim at. */
function WindUp({ s, b, loud }: { s: State; b: Ball; loud: boolean }) {
  const from = s.p[b.has];
  const to = s.p[b.at];
  const k = Math.min(1, b.m.rise / meter.peak);
  return (
    <g data-windup={b.at}>
      <line
        x1={from.x}
        y1={from.y}
        x2={from.x + (to.x - from.x) * k}
        y2={from.y + (to.y - from.y) * k}
        stroke={seatColor(b.side)}
        strokeOpacity={loud ? 0.75 : 0.35}
        strokeWidth={loud ? 22 : 12}
        strokeLinecap="round"
      />
      {loud && <CountdownRing at={to} left={1 - k} r={SIZE + 16} close={SIZE + 50} />}
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...gymSounds(me) });
  const s = run.state;
  const look = lookAtPlay(sport, s, me, {
    done: !!result,
    held: !!run.hold,
    alt: 'Dodge',
    pass: 'Dodge',
  });
  const names = useSportNames(sport, s, me);
  const { live, seat } = look;
  const on = seat ? seat.on : -1;
  const mine = look.mine;
  const all = balls(s);
  const ball = seat ? held(s, on) : undefined;
  const can = live && !!seat && me !== null;
  const free = seat && me !== null ? sport.free(s, me) : [];
  const switches = !!seat && !look.crowded && free.length > 0;
  const next = can && switches ? nextFor(s, me) : -1;
  const picks = can ? free.map((i) => ({ id: i, x: s.p[i].x, y: s.p[i].y, r: SIZE * 1.5 })) : [];
  const call = result ? null : (CALLS[s.call] ?? (s.over ? "Time's up" : null));
  const danger = can && mine && !frozen(s, on) ? threat(s, on) : null;
  const [popAt, pts, popLeft] = s.pop;
  const popSide = popAt < 0 ? 0 : pts > 1 ? sport.sideOf(popAt) : 1 - sport.sideOf(popAt);
  const sent = can ? all.find((b) => b.m.by === on && b.m.rel !== 2 && b.m.since < 42) : undefined;

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} points`}
        sides={look.sides}
        scores={s.scores}
        turn={result ? undefined : popLeft > 0 && s.last >= 0 ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={MARGIN}
        label={`Dodgeball court. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls="steer"
        button={ball ? 'Throw' : 'Catch'}
        altButton={look.second}
        swapButton={switches ? 'Switch' : false}
        showKeys
        picks={picks}
        onInput={run.input}
        hint={switches ? HINT : CROWDED}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => {
          const tall = Math.max(20, 12 * v.px) * 1.9;
          return (
            <g>
              <RunnerLayer view={v} runners={s.p}>
                {(p, i) => (
                  <Dodger s={s} p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />
                )}
              </RunnerLayer>
              {all.map((b, i) => (
                <BallMark key={i} b={b} i={i} v={v} phase={s.phase} />
              ))}
              {!result && (
                <PlayTimers view={v} sport={sport} state={s} place={v.turned ? 'corners' : 'top'} />
              )}
              {!result &&
                all.map((b, i) =>
                  b.has >= 0 ? (
                    <SportCountdown
                      key={i}
                      view={v}
                      at={s.p[b.has]}
                      steps={Math.max(0, HOLD - b.age)}
                      total={HOLD}
                      rate={sport.rate}
                      small
                      low={2}
                      side={b.side}
                      offset={[0, SIZE + 16 + tall / 2]}
                      data-timer="hold"
                    />
                  ) : null,
                )}
              {can && mine && ball && ball.m.rise > 0 && !forced(ball) && (
                <ShotMeterBar view={v} at={meterAt(v, mine)} meter={meter} state={ball.m} />
              )}
              {sent && mine && !(popLeft > 0 && popAt === on) && (
                <ReleaseNote view={v} at={mine} meter={meter} state={sent.m} under={false} />
              )}
              {popLeft > 0 && popAt >= 0 && (
                <SportNote
                  view={v}
                  at={s.p[popAt]}
                  under={frozen(s, popAt)}
                  size={36}
                  text={
                    <tspan fill={seatColor(popSide)} stroke="var(--z-ink)" strokeWidth={6}>
                      +{pts}
                    </tspan>
                  }
                />
              )}
            </g>
          );
        }}
      >
        <Court />
        {all.map((b, i) =>
          live && b.has >= 0 && b.m.rise > 0 && b.at >= 0 && b.side !== seat?.side ? (
            <WindUp key={i} s={s} b={b} loud={b.at === on} />
          ) : null,
        )}
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 12} />}
        {can && mine && ball && ball.at >= 0 && (
          <TargetMark data-aim={ball.at} at={s.p[ball.at]} from={mine} r={SIZE + 12} />
        )}
        {danger && mine && !ball && s.grab[on] === 0 && danger.soon < 40 && (
          <g data-danger>
            <CountdownRing
              at={mine}
              left={danger.soon / 40}
              r={SIZE + 18}
              close={SIZE + 64}
              color={danger.soon <= CATCH - 2 ? 'var(--z-good)' : 'var(--z-ink)'}
            />
          </g>
        )}
        {all.map((b, i) =>
          thrown(b) ? <SportTrail key={i} ball={b} r={R} bright={b.flight === 'quick'} /> : null,
        )}
      </Playfield>
    </Board>
  );
}
