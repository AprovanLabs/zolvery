import {
  Board,
  CountdownRing,
  defineGame,
  type FieldView,
  LandingMark,
  lookAtPlay,
  type PadInput,
  Playfield,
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
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  action,
  aiming,
  airOf,
  attacking,
  CX,
  focus,
  GOAL,
  H,
  LINE,
  LONG,
  landOf,
  MID,
  meter,
  passing,
  R,
  REACH,
  SIZE,
  type State,
  second,
  serving,
  setting,
  sport,
  start,
  step,
  swinging,
  W,
  WALL,
  WIDE,
  windowOf,
} from './play';
import { volleySounds } from './sounds';

export const game = defineGame({
  name: 'Volleyball',
  description: 'Bump, set, and spike past the block in a quick game of three on three.',
  seats: [2, 6],
  teams: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [5, 7, 11].map((n) => ({ value: String(n), label: `${n} points` })),
    },
  },
  squad: sport.squad,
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
    'Drag to move. Tap Bump as the ring closes. Hold Spike and let go in the green, or Lob over the block.',
  keys: 'Move with the arrow keys or mouse. Space or click bumps. Hold it to spike. E or right-click lobs or switches.',
};
const KEPT = {
  touch:
    'Drag to move. Tap Bump as the ring closes. Hold Spike and let go in the green. Call asks for the ball.',
  keys: 'Move with the arrow keys or mouse. Space or click bumps. Hold it to spike. E or right-click lobs, calls, or dashes.',
};
const CALLS: Record<string, string> = {
  kill: 'Kill!',
  ace: 'Ace!',
  stuffed: 'Stuffed!',
  dink: 'Nice touch!',
  tooled: 'Off the block!',
  out: 'Out!',
  net: 'Into the net',
  extra: 'Next point wins',
};
const NOTES: Record<string, string> = { block: 'Blocked!', dig: 'Dug up!', tool: 'Touched!' };

const lift = (v: FieldView) => (v.turned ? 0.4 : 0.55);
const bounds = (v: FieldView) => (v.turned ? [H, W] : [W, H]);

function Court() {
  return (
    <g>
      <rect x={CX - LONG} y={MID - WIDE} width={LONG * 2} height={WIDE * 2} fill="var(--z-paper)" />
      <path
        d={`M${CX - LINE} ${MID - WIDE}V${MID + WIDE}M${CX + LINE} ${MID - WIDE}V${MID + WIDE}`}
        stroke="var(--z-faint)"
        strokeWidth={4}
      />
      <rect
        x={CX - LONG}
        y={MID - WIDE}
        width={LONG * 2}
        height={WIDE * 2}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={6}
        strokeLinejoin="round"
      />
    </g>
  );
}

function Net() {
  const top = MID - WIDE - 22;
  const len = WIDE * 2 + 44;
  let mesh = '';
  for (let y = top + 16; y < top + len; y += 16) mesh += `M${CX - 7} ${y}h14`;
  return (
    <g data-net>
      <rect
        x={CX - 7}
        y={top}
        width={14}
        height={len}
        fill="var(--z-paper)"
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      <path d={mesh} stroke="var(--z-ink)" strokeWidth={2.5} />
      <path d={`M${CX} ${top}v${len}`} stroke="var(--z-ink)" strokeWidth={2.5} />
      {[top, top + len].map((y) => (
        <circle key={y} cx={CX} cy={y} r={11} fill="var(--z-ink)" />
      ))}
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
  const [x, y] = v.at(p.x, p.y);
  const side = sport.sideOf(i);
  const air = airOf(s)[i];
  const blocking = air > 0 && !attacking(s, side) && s.ball.by !== i;
  const rising = swinging(s) && s.ball.recv === i;
  const up = rising ? Math.min(1, s.swing.rise / meter.peak) * 0.7 : sport.lift(s, i);
  const reach = p.hit < 14 ? Math.sin((p.hit / 14) * Math.PI) : 0;
  const low = p.dash > 0 || s.down[i] > 0;
  const hand = low ? 34 : 18 + reach * 14 + up * 8;
  const apart = blocking ? 24 : low || reach > 0 ? 9 : 18;
  return (
    <g data-player={i} data-on={ring === 'mine' ? side : undefined}>
      {up > 0 && (
        <ellipse cx={x} cy={y + 5} rx={SIZE} ry={SIZE * 0.75} fill="var(--z-ink)" opacity={0.22} />
      )}
      <RunnerFigure
        view={v}
        at={blocking ? { x: p.x, y: p.y, fx: sport.court.way(side), fy: 0 } : p}
        side={side}
        r={SIZE * (1 + up * 0.18)}
        ring={ring}
        tag={tag}
        dim={s.down[i] > 0 && p.hit > 20}
        transform={`translate(0 ${-up * 12})`}
        held={
          blocking ? (
            <g strokeLinecap="round">
              <path d={`M30 ${-WALL + 12}V${WALL - 12}`} stroke="var(--z-ink)" strokeWidth={17} />
              <path d={`M30 ${-WALL + 12}V${WALL - 12}`} stroke={seatColor(side)} strokeWidth={9} />
            </g>
          ) : (
            <g fill="var(--z-ink)">
              <circle cx={hand} cy={apart} r={8} />
              <circle cx={hand} cy={-apart} r={8} />
            </g>
          )
        }
      />
    </g>
  );
}

function BallMark({ s, v }: { s: State; v: FieldView }) {
  const b = s.ball;
  const k = lift(v);
  const z = Math.max(1, b.z);
  const [x, y] = v.at(b.x, b.y);
  const back = 0.08;
  const [tx, ty] = v.at(b.x - b.vx * back, b.y - b.vy * back);
  const tz = Math.max(0, b.z - b.vz * back);
  const fast = b.flight === 'spike' || b.flight === 'stuff';
  return (
    <g>
      {fast && (
        <line
          x1={tx}
          y1={ty - tz * k}
          x2={x}
          y2={y - z * k}
          stroke={s.kind === 'kill' ? 'var(--z-hold)' : 'var(--z-ink)'}
          strokeOpacity={s.kind === 'kill' ? 0.9 : 0.2}
          strokeWidth={R * 1.6}
          strokeLinecap="round"
        />
      )}
      <SportBallMark
        view={v}
        at={{ x: b.x, y: b.y, z }}
        r={R + 1}
        fill="var(--z-paper)"
        lift={k}
        data-ball
        data-has={b.has}
        data-side={b.side}
        data-phase={s.phase}
        data-flight={b.flight}
        data-touch={s.n}
      >
        {(r) => (
          <g
            transform={`rotate(${b.flight ? (s.t * 8) % 360 : 20})`}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={2.5}
          >
            {[0, 120, 240].map((a) => (
              <path
                key={a}
                transform={`rotate(${a})`}
                d={`M0 0Q${r * 0.55} ${-r * 0.3} ${r * 0.5} ${-r * 0.86}`}
              />
            ))}
          </g>
        )}
      </SportBallMark>
    </g>
  );
}

function Landing({ s, mine }: { s: State; mine: boolean }) {
  const at = landOf(s);
  const { x, y } = at;
  if (!s.good)
    return (
      <path
        data-out
        d={`M${x - 14} ${y - 14}l28 28M${x + 14} ${y - 14}l-28 28`}
        stroke="var(--z-bad)"
        strokeWidth={8}
        strokeLinecap="round"
      />
    );
  return (
    <g data-for={mine ? 'me' : s.to}>
      <LandingMark
        at={at}
        left={sport.left(s.ball)}
        r={REACH - 8}
        fill={mine ? 'var(--z-hold)' : 'var(--z-faint)'}
      />
    </g>
  );
}

function Aim({ at, from }: { at: SportSpot; from: SportSpot }) {
  const d = 'M-34 0h16M18 0h16M0 -34v16M0 18v16';
  return (
    <g data-aim>
      <line
        x1={from.x}
        y1={from.y}
        x2={at.x}
        y2={at.y}
        stroke="var(--z-ink)"
        strokeOpacity={0.35}
        strokeWidth={4}
        strokeDasharray="4 14"
        strokeLinecap="round"
      />
      <g transform={`translate(${at.x} ${at.y})`} fill="none" strokeLinecap="round">
        <circle
          r={24}
          fill="var(--z-hold)"
          fillOpacity={0.7}
          stroke="var(--z-ink)"
          strokeWidth={5}
        />
        <path d={d} stroke="var(--z-ink)" strokeWidth={5} />
      </g>
    </g>
  );
}

/** The timing meter, kept behind the hitter so the block stays in view. */
function Meter({ s, v, at }: { s: State; v: FieldView; at: SportSpot }) {
  const [x, y] = v.at(at.x, at.y);
  const [cx, cy] = v.at(CX, MID);
  const [w, h] = bounds(v);
  const k = Math.max(1, Math.min(1.3, v.px / 1.2));
  const tall = 150 * k;
  const wide = 26 * k;
  // Where the shared meter draws itself.
  const mx = x > w - 100 * k ? x - 48 - wide : x + 48;
  const my = Math.max(8, Math.min(h - tall - 8, y - tall + 30));
  let dx = 0;
  let dy = 0;
  if (setting(s)) {
    if (v.turned) dy = Math.min(h - tall - 8, cy < y ? y + 40 : y - tall - 40) - my;
    else dx = (cx > x ? x - 48 - wide : x + 48) - mx;
  }
  const idle = !swinging(s);
  return (
    <g transform={`translate(${dx} ${dy})`}>
      <ShotMeterBar
        view={v}
        at={at}
        meter={meter}
        state={s.swing}
        win={idle ? windowOf(s) : undefined}
        preview={idle ? windowOf(s) : undefined}
        fade={idle ? 0.6 : 1}
      />
    </g>
  );
}

/** Three pips for the touches a side has used. */
function Touches({ s, v }: { s: State; v: FieldView }) {
  const r = Math.max(10, 6 * v.px);
  const [w] = bounds(v);
  const [cx, cy] = v.turned ? [w - r * 4.5, r * 2.2] : [w - r * 5, r * 1.6];
  const used = passing(s) ? s.n : 0;
  return (
    <g data-touches={used}>
      {[0, 1, 2].map((n) => (
        <circle
          key={n}
          cx={cx + (n - 1) * r * 2.7}
          cy={cy}
          r={r}
          fill={n < used ? seatColor(s.ball.side) : 'var(--z-paper)'}
          stroke="var(--z-ink)"
          strokeWidth={3}
        />
      ))}
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...volleySounds(me) });
  const s = run.state;
  const b = s.ball;
  const own = me === null ? undefined : s.seats[me];
  const look = lookAtPlay(sport, s, me, {
    done: !!result,
    held: !!run.hold,
    near: own && focus(s, own.side),
  });
  const names = useSportNames(sport, s, me);
  const seat = look.seat;
  const live = look.live && !!seat && me !== null;
  const mine = look.mine;
  const first = seat && me !== null ? action(s, me) : 'Serve';
  const other = seat && me !== null ? second(s, me) : 'Switch';
  const scored = s.phase === 'pause';
  const call = result
    ? null
    : s.call === 'point'
      ? `${names.say(s.last, 'score', 'scores')}!`
      : s.call && CALLS[s.call]
        ? CALLS[s.call]
        : s.over
          ? "Time's up"
          : null;

  const aims = live && aiming(s, me!);
  const getting = live && passing(s) && b.recv === seat!.on;
  const next = live && other === 'Switch' ? look.next : -1;
  const picks = !live
    ? []
    : getting && s.n === 1
      ? sport
          .members(seat!.side)
          .filter((i) => i !== seat!.on)
          .map((i) => ({ id: i, x: s.p[i].x, y: s.p[i].y, r: SIZE * 1.5 }))
      : other === 'Switch'
        ? look.picks
        : [];

  let note = '';
  let noted: SportSpot | null = mine;
  const released = live && s.swing.by === seat!.on && s.swing.rel !== 2 && s.swing.since <= 42;
  if (look.live && NOTES[s.call] && b.by >= 0) {
    note = NOTES[s.call];
    noted = s.p[b.by];
  } else if (
    live &&
    !released &&
    b.flight &&
    b.recv === seat!.on &&
    !s.want[me!] &&
    !swinging(s) &&
    b.due < 50
  ) {
    // A nudge for the first few rallies.
    if (s.scores[0] + s.scores[1] < 3) note = first;
  }
  const land = landOf(s);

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
        margin={8}
        label={`Volleyball court. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}. First to ${s.goal}.`}
        flip={look.flip}
        controls="steer"
        button={first}
        altButton={other}
        swapButton={other === 'Switch'}
        showKeys
        picks={picks}
        onInput={run.input}
        hint={look.crowded ? KEPT : HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => {
          const [w, h] = bounds(v);
          const server = serving(s) ? v.at(b.x, b.y) : null;
          const inward = server && server[0] < w / 2 ? 1 : -1;
          return (
            <g>
              <SportCountdown
                view={v}
                at={{ x: 0, y: 0 }}
                offset={[-2000, -2000]}
                steps={s.clock}
                total={s.kit.full}
                rate={sport.rate}
                label={s.extra ? 'OT' : undefined}
                low={10}
                small
                data-timer="match"
              />
              <Touches s={s} v={v} />
              <RunnerLayer view={v} runners={s.p}>
                {(p, i) => (
                  <Player s={s} p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />
                )}
              </RunnerLayer>
              <BallMark s={s} v={v} />
              {server && look.live && !swinging(s) && (
                <SportCountdown
                  view={v}
                  at={b}
                  offset={v.turned ? [0, server[1] > h / 2 ? -110 : 130] : [inward * 130, 0]}
                  steps={s.kit.hold!.left}
                  total={sport.holdClock!.full}
                  rate={sport.rate}
                  label="Serve"
                  side={b.side}
                  low={2}
                  small
                  data-timer="serve"
                />
              )}
              {aims && mine && (swinging(s) || setting(s)) && (
                <Meter s={s} v={v} at={setting(s) ? land : mine} />
              )}
              {note && noted ? (
                <SportNote
                  view={v}
                  at={noted}
                  text={note}
                  under={v.turned && aims && !NOTES[s.call]}
                />
              ) : (
                released && mine && <ReleaseNote view={v} at={mine} meter={meter} state={s.swing} />
              )}
            </g>
          );
        }}
      >
        <Court />
        {s.fell < 60 && (
          <circle
            cx={land.x}
            cy={land.y}
            r={14 + s.fell * 0.6}
            fill="none"
            stroke={seatColor(s.last)}
            strokeWidth={8}
            opacity={1 - s.fell / 60}
          />
        )}
        <Net />
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 12} />}
        {getting && s.n === 1 && s.mate >= 0 && (
          <TargetMark at={s.p[s.mate]} from={land} r={SIZE + 12} />
        )}
        {look.live &&
          s.seats.map(
            (t, k) =>
              t.ask &&
              t.side === look.side && (
                <g key={k} data-ask={t.on}>
                  <CountdownRing at={s.p[t.on]} left={t.ask / 90} r={SIZE + 20} />
                </g>
              ),
          )}
        {(b.flight && s.n < 3) || (b.flight && !s.good) ? (
          <Landing s={s} mine={!!seat && b.recv === seat.on} />
        ) : null}
        {aims && <Aim at={s.aim} from={setting(s) ? land : b} />}
      </Playfield>
    </Board>
  );
}
