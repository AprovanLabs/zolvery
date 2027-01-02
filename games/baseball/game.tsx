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
  SportTrail,
  seatColor,
  TargetMark,
  useRealtime,
  useSportNames,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  actions,
  aloft,
  along,
  BASE_NAMES,
  BASES,
  BOX,
  batting,
  CX,
  D,
  fence,
  fielding,
  goalOf,
  gone,
  H,
  HOME,
  INNINGS,
  legOf,
  legsOf,
  limit,
  loose,
  MOUND,
  meter,
  OUTS,
  PICK_BASE,
  PLATE,
  pitcher,
  pitchWindow,
  R,
  reach,
  SIZE,
  STRIKES,
  type State,
  sport,
  start,
  step,
  sweet,
  swingMeter,
  switchTo,
  timer,
  W,
  WALL,
  WIND,
  ZONE,
} from './play';
import { diamondSounds } from './sounds';

export const game = defineGame({
  name: 'Baseball',
  description:
    'Time your swing, run the bases, and throw runners out in a quick game of five a side.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    innings: {
      type: 'choice',
      label: 'Innings',
      default: String(INNINGS),
      options: [1, 2, 3].map((n) => ({
        value: String(n),
        label: n === 1 ? '1 inning' : `${n} innings`,
      })),
    },
  },
  setup: ({ settings, random, seats, squad }) =>
    start(Number(settings.innings) || INNINGS, random, seats, squad),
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
    'Tap to swing as the ball crosses the plate. In the field, drag to aim and hold Pitch. Let go in the green zone.',
  keys: 'Space or click swings as the ball crosses the plate. In the field, aim with the arrows or mouse, hold Space, and let go in the green.',
};
const CALLS: Record<string, string> = {
  strike: 'Strike',
  miss: 'Swing and a miss',
  struck: 'Struck out',
  foul: 'Foul',
  dive: 'Diving catch!',
  caught: 'Caught',
  homer: 'Home run!',
  walkoff: 'Walk-off!',
  double2: 'Double play!',
  out: 'Out',
  tag: 'Tagged out',
  run: 'Run scored',
  single: 'Single',
  double: 'Double!',
  triple: 'Triple!',
  safe: 'Safe',
  extra: 'Extra innings',
};

const CLOCKS: Record<string, string> = {
  'Pitch clock': 'Pitch',
  'Throw clock': 'Throw',
  'Play ends': 'Ends',
};

const MARGIN = 10;
/** The middle of the strip of readouts beneath the field. */
const STRIP = H + 10;
const SEAM = '#d9480f';
const FAR = fence(Math.SQRT1_2, -Math.SQRT1_2) * Math.SQRT1_2;
const FAN = `M${CX} ${HOME.y}L${CX - FAR} ${HOME.y - FAR}A${WALL.r} ${WALL.r} 0 0 1 ${CX + FAR} ${HOME.y - FAR}Z`;
const DIAMOND = `M${CX} ${HOME.y}L${CX + D} ${HOME.y - D}L${CX} ${HOME.y - 2 * D}L${CX - D} ${HOME.y - D}Z`;
const INNER = `M${CX} ${HOME.y - 34}L${CX + D - 34} ${HOME.y - D}L${CX} ${HOME.y - 2 * D + 34}L${CX - D + 34} ${HOME.y - D}Z`;
const DIRT = 210;

function Field() {
  return (
    <g strokeLinejoin="round">
      <rect width={W} height={H + 50} rx={18} fill="var(--z-soft)" />
      <path d={FAN} fill="var(--z-paper)" />
      {/* The infield dirt, cut off at the foul lines. */}
      <path
        d={`M${CX} ${HOME.y}L${CX - DIRT} ${HOME.y - DIRT}A330 330 0 0 1 ${CX + DIRT} ${HOME.y - DIRT}Z`}
        fill="var(--z-used)"
        fillOpacity={0.55}
      />
      <path d={INNER} fill="var(--z-paper)" />
      <path d={FAN} fill="none" stroke="var(--z-faint)" strokeWidth={5} />
      <path
        d={`M${CX - FAR} ${HOME.y - FAR}A${WALL.r} ${WALL.r} 0 0 1 ${CX + FAR} ${HOME.y - FAR}`}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={9}
        strokeLinecap="round"
      />
      <path d={DIAMOND} fill="none" stroke="var(--z-faint)" strokeWidth={4} />
      <circle cx={MOUND.x} cy={MOUND.y} r={30} fill="var(--z-used)" />
      <rect x={MOUND.x - 12} y={MOUND.y + 14} width={24} height={6} rx={2} fill="var(--z-paper)" />
      <circle cx={CX} cy={HOME.y} r={44} fill="var(--z-used)" fillOpacity={0.55} />
      {BASES.slice(1, 4).map((b, n) => (
        <rect
          key={n}
          x={-13}
          y={-13}
          width={26}
          height={26}
          rx={3}
          transform={`translate(${b.x} ${b.y}) rotate(45)`}
          fill="var(--z-paper)"
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
      ))}
      <path
        d={`M${CX - 18} ${HOME.y - 14}H${CX + 18}V${HOME.y + 2}L${CX} ${HOME.y + 18}L${CX - 18} ${HOME.y + 2}Z`}
        fill="var(--z-paper)"
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
    </g>
  );
}

const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
const inningName = (s: State) => `${s.inn.half ? 'Bottom' : 'Top'} ${ordinal(s.inn.n)}`;

/** Inning, strikes, and outs beneath home plate. */
function Count({ s, v }: { s: State; v: FieldView }) {
  const px = Math.min(26, Math.max(22, 13 * v.px));
  const tall = px * 2.2;
  const mid = tall / 2;
  const pips = (label: string, n: number, of: number, x: number, name: string) => (
    <g data-count={name} data-n={n} transform={`translate(${x * px} ${mid})`}>
      <text
        dominantBaseline="central"
        fill="var(--z-muted)"
        style={{ font: `700 ${px * 0.8}px var(--z-body)` }}
      >
        {label}
      </text>
      {Array.from({ length: of }, (_, i) => (
        <circle
          key={i}
          cx={px * ((label.length > 4 ? 3.4 : 2.5) + i * 0.95)}
          r={px * 0.34}
          fill={i < n ? 'var(--z-ink)' : 'var(--z-paper)'}
          stroke="var(--z-ink)"
          strokeWidth={3}
        />
      ))}
    </g>
  );
  const a = px * 0.36;
  return (
    <g data-inning={`${s.inn.n}-${s.inn.half}`} transform={`translate(8 ${STRIP - mid})`}>
      <rect
        width={px * 16.6}
        height={tall}
        rx={px * 0.5}
        fill="var(--z-paper)"
        stroke="var(--z-ink)"
        strokeWidth={3}
      />
      <path
        d={`M${-a} ${a * 0.7}L0 ${-a * 0.8}L${a} ${a * 0.7}Z`}
        transform={`translate(${px} ${mid}) rotate(${s.inn.half ? 180 : 0})`}
        fill={seatColor(batting(s))}
        stroke="var(--z-ink)"
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <text
        x={px * 1.7}
        y={mid}
        dominantBaseline="central"
        fill="var(--z-ink)"
        style={{ font: `800 ${px * 0.9}px var(--z-display)` }}
      >
        {inningName(s)}
      </text>
      {pips('Strikes', Math.min(s.strikes, STRIKES), STRIKES, 7.3, 'strikes')}
      {pips('Outs', Math.min(s.inn.outs, OUTS), OUTS, 12.4, 'outs')}
    </g>
  );
}

const BAT = (
  <g>
    <path
      d="M14 -3L30 -4L62 -7A7 7 0 0 1 62 7L30 4L14 3Z"
      fill="#e8b878"
      stroke="var(--z-ink)"
      strokeWidth={3.5}
      strokeLinejoin="round"
    />
    <circle cx={14} r={5} fill="var(--z-ink)" />
  </g>
);
const GLOVE = (
  <circle cx={20} cy={-13} r={10} fill="#c98a4b" stroke="var(--z-ink)" strokeWidth={3.5} />
);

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
  const side = sport.sideOf(i);
  const before = s.st === 'set' || s.st === 'wind' || s.st === 'pitch';
  const leg = legOf(s, i);
  const atBat = i === s.bat && (before || (s.swung > 0 && p.hit < 14 && s.k < 14));
  let held = side === fielding(s) ? GLOVE : undefined;
  let swing = 0;
  let at: SportSpot & { fx?: number; fy?: number } = p;
  let hop = 0;
  if (atBat) {
    held = BAT;
    // Face across the plate, with the bat cocked back over the shoulder.
    at = { x: BOX.x, y: BOX.y, fx: 1, fy: 0 };
    if (s.swung === 2) swing = -8;
    else if (s.swung === 1) swing = 150 - 250 * Math.min(1, p.hit / 8);
    else swing = 150 + Math.sin(s.t / 14) * 4;
  } else if (side === batting(s)) {
    if (before && leg?.w === 2) at = { ...p, ...along(leg.d + 0.15) };
    if (!leg && p.hit < 20) hop = Math.sin((p.hit / 20) * Math.PI) * 12;
  } else {
    if (p.dash > 0) swing = 30;
    if (i === pitcher(s) && s.st === 'wind') swing = -90 + (s.k / WIND) * 120;
    else if (i === pitcher(s) && s.st === 'set' && s.m.rise > 0)
      swing = -90 * Math.min(1, s.m.rise / meter.peak);
    else if (p.hit < 12) swing = 40 * Math.sin((p.hit / 12) * Math.PI);
  }
  return (
    <g data-player={i} data-on={ring === 'mine' ? side : undefined}>
      <RunnerFigure
        view={v}
        at={at}
        side={side}
        r={p.dash > 0 ? SIZE * 1.12 : SIZE}
        ring={ring}
        tag={tag}
        held={held}
        swing={swing}
        transform={hop ? `translate(0 ${-hop})` : undefined}
      />
    </g>
  );
}

/** The strike zone across the plate, with the pitcher's aim or the batter's cue. */
function Zone({ s, pitching, swinging }: { s: State; pitching: boolean; swinging: boolean }) {
  const flying = s.st === 'pitch';
  const x = PLATE.x + (s.st === 'set' ? s.aim : s.at) * ZONE;
  const off = s.k - s.due;
  const good = flying && Math.abs(off) <= sweet(s);
  const near = flying && Math.abs(off) <= reach(s);
  return (
    <g data-zone={flying ? (good ? 'in' : near ? 'near' : 'out') : 'set'}>
      <rect
        x={CX - ZONE - 8}
        y={PLATE.y - 9}
        width={ZONE * 2 + 16}
        height={18}
        rx={6}
        fill={swinging && good ? 'var(--z-good)' : 'var(--z-paper)'}
        fillOpacity={swinging && good ? 0.9 : 0.7}
        stroke="var(--z-ink)"
        strokeWidth={3}
      />
      {pitching && s.st === 'set' && (
        <g data-aim={s.aim}>
          <line
            x1={MOUND.x + 14}
            y1={MOUND.y + 20}
            x2={x}
            y2={PLATE.y}
            stroke="var(--z-ink)"
            strokeOpacity={0.35}
            strokeWidth={4}
            strokeDasharray="4 12"
            strokeLinecap="round"
          />
          <circle
            cx={x}
            cy={PLATE.y}
            r={13}
            fill="var(--z-hold)"
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
          <circle cx={x} cy={PLATE.y} r={4} fill="var(--z-ink)" />
        </g>
      )}
      {swinging && flying && !s.swung && off < reach(s) && (
        <CountdownRing
          at={PLATE}
          left={-off / s.due}
          r={30}
          close={110}
          color={good ? 'var(--z-good)' : 'var(--z-ink)'}
        />
      )}
    </g>
  );
}

function Label({
  at,
  v,
  text,
  dy = 0,
}: {
  at: SportSpot;
  v: FieldView;
  text: string;
  dy?: number;
}) {
  const px = Math.max(20, 12 * v.px);
  return (
    <text
      x={Math.max(60, Math.min(W - 60, at.x))}
      y={Math.min(H - 6, at.y + dy)}
      textAnchor="middle"
      fill="var(--z-ink)"
      stroke="var(--z-paper)"
      strokeWidth={6}
      strokeLinejoin="round"
      paintOrder="stroke"
      pointerEvents="none"
      style={{ font: `800 ${px}px var(--z-display)` }}
    >
      {text}
    </text>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...diamondSounds(me) });
  const s = run.state;
  const b = s.ball;
  const look = lookAtPlay(sport, s, me, {
    done: !!result,
    held: !!run.hold,
    flip: false,
    near: switchTo(s, me),
  });
  const names = useSportNames(sport, s, me);
  const { live, mine, seat } = look;
  const off = batting(s);
  const def = fielding(s);
  const before = s.st === 'set' || s.st === 'wind' || s.st === 'pitch';
  const playing = s.st === 'live' && s.phase === 'play';
  const up = look.attacking;
  const pitching = me !== null && me === s.ps && before;
  const swinging = me !== null && me === s.bs && before;
  const holding = playing && look.carrying && s.tgt >= 0;
  const [button, second] = me === null || !seat ? ['Swing', 'Bunt'] : actions(s, me);
  const picks = !playing
    ? []
    : holding
      ? [1, 2, 3, 4].map((n) => ({ id: PICK_BASE + n, x: BASES[n].x, y: BASES[n].y, r: 46 }))
      : look.picks;

  let call: string | null = result || !s.call ? null : (CALLS[s.call] ?? null);
  if (!result && s.call === 'half')
    call = me === null ? inningName(s) : up ? 'Your turn to bat' : 'Your turn to field';
  if (!result && s.call === 'run' && s.runs > 1 && s.phase === 'pause') call = `${s.runs} runs`;
  if (!result && s.over && !s.call) call = "Time's up";

  const clock = result || run.hold ? null : timer(s);
  const closing = result || run.hold ? null : limit(s);
  const legs = me !== null && seat && playing ? legsOf(s, me) : [];
  const lead = legs.slice().sort((m, n) => n.d - m.d)[0];

  // One short prompt for what to do now.
  let prompt = '';
  if (live && seat && me !== null) {
    if (pitching && s.st === 'set')
      prompt = s.m.rise > 0 ? 'Let go in the green' : 'Aim, then hold Pitch';
    else if (swinging && s.st === 'set') prompt = 'Swing as the ball arrives';
    else if (before && up && s.st === 'set')
      prompt = legsOf(s, me).length ? 'Lead off for a head start' : 'Wait for your turn to bat';
    else if (before && !up && s.st === 'set') prompt = 'Get ready in the field';
    else if (lead && s.k > 20 && !s.call) {
      if (lead.w === 1) prompt = 'Waiting on the fly ball';
      else if (lead.f === 2) prompt = 'Get back to the base';
      else if (lead.d === lead.to) prompt = 'Run for the next base';
    } else if (playing && loose(s) && !up && s.ch !== seat.on && look.next >= 0 && s.k > 15)
      prompt = 'Switch to chase the ball';
  }

  const swingShown = s.sw.rel !== 2 && s.sw.since <= 42;
  const pitchShown = pitching && s.m.rel !== 2 && s.m.since <= 42;
  const showBall = !(s.st === 'trot' && b.z <= 0);

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`${s.inn.of} ${s.inn.of === 1 ? 'inning' : 'innings'}`}
        sides={look.sides}
        scores={s.scores}
        notes={[0, 1].map((side) => (side === off ? 'Batting' : 'Fielding'))}
        turn={result ? undefined : [off]}
      />
      <Playfield
        width={W}
        height={H + 50}
        margin={MARGIN}
        turn={false}
        label={`Baseball field. ${inningName(s)}. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls={up ? 'hold' : 'steer'}
        button={button}
        altButton={second}
        swapButton={second === 'Switch'}
        showKeys
        picks={picks}
        onInput={run.input}
        hint={HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => (
          <g>
            <Count s={s} v={v} />
            {clock && (
              <SportCountdown
                view={v}
                at={{ x: W, y: STRIP }}
                steps={clock[0]}
                total={clock[1]}
                rate={sport.rate}
                label={CLOCKS[clock[2]]}
                side={clock[2] === 'Play ends' ? -1 : def}
                low={clock[2] === 'Play ends' ? 0 : 2}
                data-timer={clock[2]}
              />
            )}
            {closing && closing[0] > 0 && (
              <SportCountdown
                view={v}
                at={{ x: 0, y: 0 }}
                steps={closing[0]}
                total={closing[1]}
                rate={sport.rate}
                label={closing[2] === 'Game ends' ? 'Game ends' : 'Time'}
                data-timer={closing[2]}
              />
            )}
            {closing && closing[0] === 0 && (
              <SportNote view={v} at={{ x: 0, y: 0 }} text="Last inning" size={22} />
            )}
            <RunnerLayer view={v} runners={s.p}>
              {(p, i) => <Player s={s} p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />}
            </RunnerLayer>
            {showBall && (
              <SportBallMark
                view={v}
                at={{ x: b.x, y: b.y, z: b.z }}
                r={R + 2}
                fill="var(--z-paper)"
                lift={s.st === 'pitch' ? 0 : 0.45}
                data-ball
                data-has={b.has}
                data-phase={s.phase}
                data-stage={s.st}
                data-flight={b.flight}
              >
                {(r) => (
                  <g>
                    <circle r={r} fill="none" stroke="var(--z-ink)" strokeWidth={4.5} />
                    <path
                      d={`M${-r * 0.6} ${-r * 0.75}Q${-r * 0.1} 0 ${-r * 0.6} ${r * 0.75}M${r * 0.6} ${-r * 0.75}Q${r * 0.1} 0 ${r * 0.6} ${r * 0.75}`}
                      transform={`rotate(${b.has >= 0 ? 0 : (s.t * 12) % 360})`}
                      fill="none"
                      stroke={SEAM}
                      strokeWidth={3}
                    />
                  </g>
                )}
              </SportBallMark>
            )}
            {pitching && live && s.st === 'set' && (
              <ShotMeterBar
                view={v}
                at={{ x: MOUND.x + 190, y: MOUND.y + 190 }}
                meter={meter}
                state={s.m}
                win={s.m.rise > 0 ? s.m.win : pitchWindow(s.aim, false)}
                preview={s.m.rise > 0 ? undefined : 0}
                fade={s.m.rise > 0 ? 1 : 0.8}
              />
            )}
            {pitchShown && !result && (
              <ReleaseNote view={v} at={MOUND} meter={meter} state={s.m} under={false} />
            )}
            {swingShown && !result && (me === null || me === s.bs) && (
              <ReleaseNote
                view={v}
                at={{ x: CX + 120, y: HOME.y + 110 }}
                meter={swingMeter}
                state={s.sw}
                words={s.swung === 2 ? ['Early', 'Good bunt', 'Late'] : undefined}
                under={false}
              />
            )}
            {holding && (
              <Label
                at={BASES[s.tgt]}
                v={v}
                text={BASE_NAMES[s.tgt]}
                dy={s.tgt === 4 ? 62 : s.tgt === 2 ? -44 : 64}
              />
            )}
            {prompt && !s.call && (
              <SportNote view={v} at={{ x: CX, y: 360 }} text={prompt} size={26} />
            )}
          </g>
        )}
      >
        <Field />
        {before && s.phase !== 'pause' && <Zone s={s} pitching={pitching} swinging={swinging} />}
        {playing && aloft(s) && !gone(s) && (
          <LandingMark at={{ x: b.lx, y: b.ly }} left={sport.left(b)} r={30} />
        )}
        {playing && loose(s) && !aloft(s) && !up && seat && (
          <circle
            data-land
            cx={b.lx}
            cy={b.ly}
            r={18}
            fill="var(--z-hold)"
            fillOpacity={0.5}
            stroke="var(--z-ink)"
            strokeOpacity={0.4}
            strokeWidth={3}
          />
        )}
        {playing && look.next >= 0 && loose(s) && (
          <TargetMark data-next={look.next} at={s.p[look.next]} r={SIZE + 12} />
        )}
        {holding && mine && (
          <g>
            {[1, 2, 3, 4].map((n) =>
              n === s.tgt ? null : (
                <circle
                  key={n}
                  cx={BASES[n].x}
                  cy={BASES[n].y}
                  r={30}
                  fill="none"
                  stroke="var(--z-ink)"
                  strokeOpacity={0.2}
                  strokeWidth={3}
                />
              ),
            )}
            <circle cx={BASES[s.tgt].x} cy={BASES[s.tgt].y} r={34} fill="var(--z-hold)" />
            <TargetMark data-target={s.tgt} at={BASES[s.tgt]} from={mine} r={36} />
          </g>
        )}
        {playing &&
          legs.map((l) => {
            const n = goalOf(l);
            const to = l.d === l.to ? Math.min(4, n + 1) : n;
            const from = along(l.d);
            const end = BASES[to];
            return (
              <g key={l.i} data-leg={to}>
                <line
                  x1={from.x}
                  y1={from.y}
                  x2={end.x}
                  y2={end.y}
                  stroke={seatColor(off)}
                  strokeWidth={8}
                  strokeOpacity={l.d === l.to ? 0.45 : 0.9}
                  strokeDasharray="2 14"
                  strokeLinecap="round"
                />
              </g>
            );
          })}
        {(s.st === 'pitch' || (playing && b.has < 0 && b.z < 40)) && (
          <SportTrail
            ball={b}
            r={R * 0.8}
            from={180}
            bright={b.flight === 'line' && s.sw.rel === 0}
          />
        )}
      </Playfield>
    </Board>
  );
}
