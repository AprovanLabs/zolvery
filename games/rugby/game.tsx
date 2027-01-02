import {
  Board,
  defineGame,
  type FieldView,
  fieldAngle,
  lookAtPlay,
  Meter,
  type PadInput,
  Playfield,
  PlayTimers,
  type Runner,
  RunnerFigure,
  RunnerLayer,
  Seats,
  SideMark,
  SportCountdown,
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
  action,
  at,
  behind,
  CX,
  GOAL,
  H,
  LINE,
  leader,
  MID,
  R,
  RATE,
  REST,
  SIZE,
  type State,
  sport,
  start,
  step,
  TACKLES,
  toLine,
  W,
  way,
} from './pitch';
import { pitchSounds } from './sounds';
import './style.css';

export const game = defineGame({
  name: 'Rugby',
  description: 'Run, sidestep, and pass backward to ground the ball in three-a-side touch rugby.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [2, 3, 5].map((n) => ({ value: String(n), label: `${n} tries` })),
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

const GLIDE = sport.glide();
const HINT = {
  touch:
    'Drag to run. Pass backward before you are tackled, or Dodge past. On defense, Switch takes the player nearest the ball.',
  keys: 'Run with the arrow keys or mouse. E or right-click passes backward. Space or click dodges or tackles. On defense, Q or E switches.',
};
const CROWDED = {
  touch: 'Drag to run. Passes only go backward. Call asks a teammate for the ball.',
  keys: 'Run with the arrow keys or mouse. E or right-click passes or calls for the ball. Space or click dodges or tackles.',
};

const POSTS = 52;

function Pitch() {
  const end = (seat: number) => (
    <g key={seat} transform={seat ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
      <path d={`M${LINE} 0H14Q0 0 0 14V${H - 14}Q0 ${H} 14 ${H}H${LINE}z`} fill="var(--z-soft)" />
      <line x1={LINE + 190} y1={0} x2={LINE + 190} y2={H} stroke="var(--z-used)" strokeWidth={6} />
      <path
        d={`M${CX - 130} 16V${H - 16}M${LINE + 50} 80H${CX - 50}M${LINE + 50} ${H - 80}H${CX - 50}`}
        stroke="var(--z-used)"
        strokeWidth={5}
        strokeDasharray="22 26"
      />
      {/* Goalposts laid flat behind the line. */}
      <path
        data-posts={seat}
        d={`M${LINE} ${MID - POSTS}H14M${LINE} ${MID + POSTS}H14M${LINE - 32} ${MID - POSTS}V${MID + POSTS}`}
        fill="none"
        stroke="var(--z-faint)"
        strokeWidth={7}
        strokeLinecap="round"
      />
      <line x1={LINE} y1={0} x2={LINE} y2={H} stroke="var(--z-ink)" strokeWidth={12} />
      <line x1={LINE} y1={0} x2={LINE} y2={H} stroke={seatColor(seat)} strokeWidth={7} />
      {[-POSTS, POSTS].map((o) => (
        <rect
          key={o}
          x={LINE - 10}
          y={MID + o - 10}
          width={20}
          height={20}
          rx={5}
          fill="var(--z-paper)"
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
      ))}
    </g>
  );
  return (
    <g>
      <rect width={W} height={H} rx={14} fill="var(--z-paper)" />
      <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-used)" strokeWidth={6} />
      <line x1={CX - 14} y1={MID} x2={CX + 14} y2={MID} stroke="var(--z-used)" strokeWidth={6} />
      {end(0)}
      {end(1)}
      <rect width={W} height={H} rx={14} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
      {[0, 1].map((seat) =>
        [0, H].map((y) => (
          <circle
            key={`${seat}-${y}`}
            cx={at(seat, LINE)}
            cy={y}
            r={9}
            fill={seatColor(seat)}
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
        )),
      )}
    </g>
  );
}

/** Arrows in the scoring area this player attacks. */
function Arrows({ side, near, v }: { side: number; near: boolean; v: FieldView }) {
  const x = at(1 - side, LINE / 2);
  const [fx, fy] = v.at(x + way(side), MID);
  const [ox, oy] = v.at(x, MID);
  const dx = fx - ox;
  const dy = fy - oy;
  return (
    <path
      data-arrows={side}
      d={[-160, 160]
        .map((o) => v.at(x, MID + o))
        // The match clock takes the top left corner of an upright field.
        .filter(([px]) => !v.turned || px > H / 2)
        .map(([px, py]) => {
          const bx = px - dx * 11;
          const by = py - dy * 11;
          return `M${bx - dy * 24} ${by - dx * 24}L${px + dx * 11} ${py + dy * 11}L${bx + dy * 24} ${by + dx * 24}`;
        })
        .join('')}
      fill="none"
      stroke={near ? 'var(--z-ink)' : 'var(--z-faint)'}
      strokeWidth={7}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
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
  ring: 'mine' | 'mate' | null;
  tag?: string;
}) {
  const side = sport.sideOf(i);
  const carrying = s.ball.has === i;
  const defending = s.ball.side !== side;
  const reach =
    p.dash > 0 && !carrying ? 14 : p.hit < 14 ? 10 * Math.sin((p.hit / 14) * Math.PI) : 0;
  const sway = p.stun && s.phase === 'play' ? Math.sin(p.stun * 0.7) * 3 : 0;
  // Defenders keep facing the attack.
  const face = defending && p.dash === 0 ? { x: p.x, y: p.y, fx: way(side), fy: 0 } : p;
  const k = v.turned ? 1.15 : 1;
  const hand = defending ? 14 + reach : 12 + reach;
  const wide = defending ? 21 : 15;
  return (
    <RunnerFigure
      view={v}
      at={face}
      side={side}
      r={SIZE * k}
      ring={ring}
      tag={tag}
      dim={!!p.stun}
      transform={sway ? `translate(${sway} 0)` : undefined}
      held={
        <g transform={`scale(${k})`}>
          <rect
            x={-13}
            y={-27}
            width={24}
            height={54}
            rx={12}
            fill={seatColor(side)}
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
          <circle cx={hand} cy={wide} r={7} fill="var(--z-ink)" />
          <circle cx={hand} cy={-wide} r={7} fill="var(--z-ink)" />
        </g>
      }
      data-player={i}
      data-on={ring === 'mine' ? side : undefined}
      data-dash={p.dash > 0 || undefined}
      data-x={p.x.toFixed(1)}
      data-y={p.y.toFixed(1)}
    />
  );
}

function Ball({ s, v }: { s: State; v: FieldView }) {
  const b = s.ball;
  const [x, y] = v.at(b.x, b.y);
  const p = s.p[b.has >= 0 ? b.has : b.by];
  const flying = b.has < 0 && !s.roll && !!b.flight;
  const fx = flying ? b.vx : (p?.fx ?? 1);
  const fy = flying ? b.vy : (p?.fy ?? 0);
  const angle = fieldAngle(v, b.x, b.y, fx || 0.001, fy);
  const up = flying ? Math.min(1, b.age / 8) : 0;
  const shape = 'M-17 0C-11 -14 11 -14 17 0C11 14 -11 14 -17 0Z';
  return (
    <g data-ball data-has={b.has} data-phase={s.phase} data-flight={s.roll ? 'roll' : b.flight}>
      {up > 0 && <ellipse cx={x} cy={y + 4} rx={14} ry={8} fill="var(--z-ink)" opacity={0.2} />}
      <g
        transform={`translate(${x} ${y - up * 8}) rotate(${angle}) scale(${(1 + up * 0.15) * (v.turned ? 1.15 : 1)})`}
      >
        <path
          d={shape}
          fill="none"
          stroke="var(--z-paper)"
          strokeWidth={9}
          strokeLinejoin="round"
        />
        <path
          d={shape}
          fill="var(--z-paper)"
          stroke="var(--z-ink)"
          strokeWidth={4}
          strokeLinejoin="round"
        />
        <path
          d="M-8 -8Q-4 0 -8 8M8 -8Q4 0 8 8"
          fill="none"
          stroke="var(--z-ink)"
          strokeWidth={3.5}
        />
      </g>
    </g>
  );
}

/** Tackles and time left for the side with the ball. */
function Strip({ s }: { s: State }) {
  const side = s.ball.side;
  const left = TACKLES - s.tackles;
  const time = s.kit.hold?.left ?? 0;
  const secs = Math.ceil(time / RATE);
  const low = secs <= 5;
  return (
    <div className="rugby-strip">
      <div className="rugby-tackles" data-tackles={left}>
        <svg viewBox="-10 -10 20 20" aria-hidden="true">
          <circle r={8.5} fill={seatColor(side)} stroke="var(--z-ink)" strokeWidth={2.5} />
          <SideMark side={side} x={0} y={0} r={3.4} />
        </svg>
        <span className="rugby-label">{left === 1 ? 'Last tackle' : 'Tackles'}</span>
        <Meter label="Tackles left" value={left} max={TACKLES} seat={side} hideLabel />
      </div>
      <div
        className="rugby-clock"
        role="timer"
        aria-label={`Possession time: ${secs} seconds`}
        data-drive={secs}
        data-low={low || undefined}
      >
        <Meter
          label="Possession seconds"
          value={Math.ceil(time / 6) / 10}
          max={(sport.holdClock?.full ?? 1) / RATE}
          bar
          hideLabel
          seat={low ? undefined : side}
          tone={low ? 'bad' : undefined}
        />
        <b>{secs}s</b>
      </div>
    </div>
  );
}

const CALLS: Record<string, string> = {
  over: 'Turnover!',
  clock: 'Out of time!',
  pick: 'Intercepted!',
  extra: 'Overtime. Next try wins',
};
const NOTES: Record<string, string> = {
  beat: 'Beaten!',
  last: 'Last tackle',
  back: 'Pass backward',
};

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...pitchSounds(me) });
  const s = run.state;
  const b = s.ball;
  const look = lookAtPlay(sport, s, me, {
    done: !!result,
    held: !!run.hold,
    near: s.p[leader(s)],
  });
  const { live, carrying, attacking, next, to, mine } = look;
  const names = useSportNames(sport, s, me);
  const scored = s.phase === 'pause';
  const supporting = attacking && !carrying && b.recv !== look.seat?.on;
  const second = attacking ? (supporting ? 'Call' : 'Pass') : look.second;
  const call = result
    ? null
    : s.call === 'try'
      ? `Try! ${names.say(s.last, 'score', 'scores')}`
      : s.call === 'dive'
        ? `${names.say(s.last, 'dive', 'dives')} over!`
        : (CALLS[s.call] ?? (s.over ? "Time's up" : null));
  let note = '';
  if (live && s.who >= 0) {
    if (s.call === 'tackle') note = `Tackle ${s.tackles}`;
    else if (s.call === 'back') note = s.last === look.side ? NOTES.back : '';
    else note = NOTES[s.call] ?? '';
  }
  const gate = at(b.side, s.gate);
  const button = me === null ? 'Dodge' : action(s, me);
  const ask = (i: number) =>
    sport.sideOf(i) === look.side && b.has !== i ? (s.seats[sport.seatOf(s, i)]?.ask ?? 0) : 0;
  const near = live && attacking && mine ? toLine(b.side, mine) < 220 : false;

  return (
    <Board accent="stone" width={960} className="rugby">
      <Seats
        label={`First to ${s.goal} tries`}
        sides={look.sides}
        scores={s.scores}
        turn={result ? undefined : scored ? [s.last] : []}
      />
      <Strip s={s} />
      <Playfield
        width={W}
        height={H}
        margin={14}
        label={`Rugby pitch. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}. ${names.say(b.side, 'have', 'has')} the ball with ${TACKLES - s.tackles} tackles left`}
        flip={look.flip}
        controls="steer"
        button={button}
        altButton={second}
        swapButton={look.swap}
        showKeys
        picks={carrying ? look.picks.filter((k) => behind(s, k.id)) : look.picks}
        onInput={run.input}
        hint={look.crowded ? CROWDED : HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => (
          <g>
            {look.side !== null && !result && <Arrows side={look.side} near={near} v={v} />}
            <PlayTimers
              view={v}
              sport={sport}
              state={s}
              hold={false}
              place={v.turned ? 'corners' : 'top'}
            />
            <RunnerLayer view={v} runners={s.p}>
              {(p, i) => <Player s={s} p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />}
            </RunnerLayer>
            <Ball s={s} v={v} />
            {live && mine && mine.rest > 0 && mine.dash === 0 && button !== 'Dive' && (
              <SportCountdown
                view={v}
                at={mine}
                steps={mine.rest}
                total={REST}
                rate={RATE}
                small
                low={0}
                offset={[0, 68]}
                data-timer="rest"
              />
            )}
            {s.p.map(
              (p, i) =>
                live &&
                ask(i) > 0 && (
                  <g key={i} data-ask={i}>
                    <SportCountdown
                      view={v}
                      at={p}
                      steps={ask(i)}
                      total={sport.steps(1.2)}
                      rate={RATE}
                      label="Call"
                      small
                      low={0}
                      offset={[0, -68]}
                    />
                  </g>
                ),
            )}
            {note && <SportNote view={v} at={s.p[s.who]} text={note} />}
          </g>
        )}
      >
        <Pitch />
        {live && s.set > 0 && (
          <g data-gate>
            <line
              x1={gate}
              y1={6}
              x2={gate}
              y2={H - 6}
              stroke="var(--z-ink)"
              strokeOpacity={0.45}
              strokeWidth={5}
              strokeDasharray="16 14"
            />
            <path
              d={`M${s.mark.x - 9} ${s.mark.y - 9}l18 18m0 -18l-18 18`}
              stroke="var(--z-ink)"
              strokeOpacity={0.5}
              strokeWidth={5}
              strokeLinecap="round"
            />
          </g>
        )}
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 14} />}
        {to >= 0 && <TargetMark data-to={to} at={s.p[to]} from={b} r={SIZE + 14} />}
        {s.p.map(
          (p, i) =>
            p.dash > 0 && (
              <line
                key={i}
                x1={p.x - p.vx * 0.14}
                y1={p.y - p.vy * 0.14}
                x2={p.x}
                y2={p.y}
                stroke={seatColor(sport.sideOf(i))}
                strokeOpacity={0.6}
                strokeWidth={SIZE * 1.5}
                strokeLinecap="round"
              />
            ),
        )}
        {b.has < 0 && <SportTrail ball={b} r={R} />}
        {scored && (
          <circle
            cx={b.x}
            cy={b.y}
            r={20 + (1.6 * RATE - s.wait) * 1.2}
            fill="none"
            stroke={seatColor(s.last)}
            strokeWidth={8}
            opacity={Math.max(0, 1 - (1.6 * RATE - s.wait) / 40)}
          />
        )}
      </Playfield>
    </Board>
  );
}
