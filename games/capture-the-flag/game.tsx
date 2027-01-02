import {
  type ArenaMap,
  ArenaTerrain,
  Board,
  CountdownRing,
  defineGame,
  type FieldView,
  lookAtPlay,
  type PadInput,
  type PlayBall,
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
import { choose, step } from './bot';
import { CX, field, H, home, MID, RING, reading, SIZE, W } from './field';
import {
  ASK,
  action,
  active,
  atBase,
  flagOf,
  GOAL,
  GRACE,
  holder,
  land,
  mark,
  nextFor,
  prize,
  REST,
  receivers,
  SIDES,
  type State,
  second,
  sideOf,
  sport,
  start,
} from './play';
import { fieldSounds } from './sounds';

export const game = defineGame({
  name: 'Capture the Flag',
  description: 'Grab the other flag and race it over the middle line in a game of three on three.',
  seats: [2, 6],
  teams: 2,
  squad: sport.squad,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: String(GOAL),
      options: [2, 3, 5].map((n) => ({ value: String(n), label: `${n} captures` })),
    },
    map: {
      type: 'choice',
      label: 'Field',
      default: 'new',
      options: [
        { value: 'new', label: 'New every game' },
        { value: 'classic', label: 'Classic hedges' },
      ],
    },
  },
  setup: ({ settings, random, seats, squad }) =>
    start(Number(settings.goal) || GOAL, random, seats, squad, String(settings.map ?? 'new')),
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
  touch: 'Drag to run. Dash past defenders or lunge to tag. Toss the flag to a teammate.',
  keys: 'Move with the arrow keys or mouse. Space or click dashes. E or right-click tosses or switches.',
};
const CROWDED = {
  touch: 'Drag to run. Dash past defenders or lunge to tag. Call asks teammates for help.',
  keys: 'Move with the arrow keys or mouse. Space or click dashes. E or right-click tosses or calls for help.',
};
const NOTES: Record<string, string> = {
  tag: 'Frozen!',
  free: 'Free!',
  juke: 'Juke!',
  stop: 'Stopped!',
  cut: 'Cut off!',
};

function Field({ s, way }: { s: State; way?: { side: number; y: number } }) {
  const map = land(s);
  return (
    <g data-map={map.seed}>
      <rect width={W} height={H} rx={14} fill="var(--z-paper)" />
      <ArenaTerrain map={map} layer="ground" corner={14} />
      {SIDES.map((side) => {
        const b = field.home(side);
        const there = atBase(flagOf(s, side));
        return (
          <g key={side} data-base={side}>
            <circle
              cx={b.x}
              cy={b.y}
              r={RING - 6}
              fill={seatColor(side)}
              fillOpacity={there ? 0.22 : 0.08}
              stroke={seatColor(side)}
              strokeWidth={5}
              strokeDasharray={there ? undefined : '14 12'}
            />
            <circle
              cx={b.x}
              cy={b.y}
              r={24}
              fill="var(--z-paper)"
              stroke="var(--z-ink)"
              strokeWidth={4}
            />
          </g>
        );
      })}
      <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-faint)" strokeWidth={6} />
      {way && <WayHome map={map} side={way.side} y={way.y} />}
      <ArenaTerrain map={map} layer="solids" corner={14} />
      <rect width={W} height={H} rx={14} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
    </g>
  );
}

/** Chevrons on the middle line, pointing home, while a flag is on the move. */
function WayHome({ map, side, y }: { map: ArenaMap; side: number; y: number }) {
  const d = -field.way(side);
  const cx = CX + d * 34;
  const mid = Math.max(130, Math.min(H - 130, y));
  let ys = [-1, 0, 1].map((k) => mid + k * 90);
  // Where terrain crowds the line, point through the ways across it.
  if (ys.some((yy) => map.room(cx, yy) < 24))
    ys = reading(map)
      .exits[side].map((e) => e.y)
      .sort((a, b) => Math.abs(a - y) - Math.abs(b - y))
      .slice(0, 3);
  return (
    <g data-home={side}>
      <line x1={CX} y1={4} x2={CX} y2={H - 4} stroke={seatColor(side)} strokeWidth={12} />
      {ys.map((yy) => {
        return (
          <path
            key={yy}
            d={`M${cx - d * 10} ${yy - 18}L${cx + d * 8} ${yy}L${cx - d * 10} ${yy + 18}`}
            fill="none"
            stroke="var(--z-ink)"
            strokeOpacity={0.55}
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
    </g>
  );
}

function Figure({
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
  const [x, y] = v.at(p.x, p.y);
  const frozen = sport.frozen(s, i);
  const slip = s.slip[i];
  const sway = slip > 0 ? Math.sin(slip * 0.8) * 4 : 0;
  const reach = p.hit < 14 ? 14 * Math.sin((p.hit / 14) * Math.PI) : s.lunge[i] ? 14 : 0;
  const box = SIZE + (ring ? 16 : 10);
  return (
    <g
      data-player={i}
      data-on={ring === 'mine' ? sideOf(i) : undefined}
      data-frozen={frozen || undefined}
      data-dash={p.dash > 0 || undefined}
    >
      {frozen && (
        <rect
          x={x - box}
          y={y - box}
          width={box * 2}
          height={box * 2}
          rx={12}
          fill="var(--z-soft)"
          stroke="var(--z-ink)"
          strokeWidth={3.5}
        />
      )}
      <RunnerFigure
        view={v}
        at={p}
        side={sideOf(i)}
        r={SIZE}
        ring={ring}
        tag={tag}
        dim={frozen || slip > 0}
        transform={sway ? `translate(${sway} 0)` : undefined}
        held={
          frozen ? undefined : (
            <g fill="var(--z-ink)">
              <circle cx={16 + reach} cy={17 - reach * 0.3} r={7} />
              <circle cx={16 + reach} cy={-17 + reach * 0.3} r={7} />
            </g>
          )
        }
      />
      {frozen && (
        <path
          d={`M${x - box + 8} ${y - box + 20}l12 -12M${x + box - 20} ${y + box - 8}l12 -12`}
          stroke="var(--z-ink)"
          strokeWidth={3}
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function Flag({
  f,
  owner,
  v,
  t,
  phase,
}: {
  f: PlayBall;
  owner: number;
  v: FieldView;
  t: number;
  phase: string;
}) {
  const [x, y] = v.at(f.x, f.y);
  const [w] = v.size ?? [W, H];
  const k = Math.max(1, Math.min(1.25, v.px / 1.4));
  const held = f.has >= 0;
  const flying = !!f.flight;
  const dir = x > w - 70 * k ? -1 : 1;
  const tall = (held ? 78 : flying ? 52 : 66) * k;
  const wide = 54 * k;
  const deep = 38 * k;
  const wave = Math.sin(t * (held || flying ? 0.35 : 0.1) + owner * 2) * (held || flying ? 5 : 2.5);
  // Near the top edge a carried flag trails beside its runner.
  const px = held ? x + dir * (y < 70 ? 24 : 12) : x;
  const py = held ? Math.max(y - 4, tall - 6) : flying ? Math.max(y - 14, tall - 6) : y;
  const top = py - tall;
  return (
    <g
      data-flag={owner}
      data-has={f.has}
      data-flight={f.flight}
      data-phase={phase}
      pointerEvents="none"
    >
      {flying && <ellipse cx={x} cy={y} rx={14} ry={8} fill="var(--z-ink)" opacity={0.25} />}
      <path d={`M${px} ${py}V${top}`} stroke="var(--z-ink)" strokeWidth={6} strokeLinecap="round" />
      <path
        d={`M${px} ${top + 2}Q${px + dir * wide * 0.5} ${top - 6 + wave} ${px + dir * wide} ${top + 4 + wave}L${px + dir * (wide - 10)} ${top + deep / 2 + 3 + wave}L${px + dir * wide} ${top + deep + 2 + wave}Q${px + dir * wide * 0.5} ${top + deep - 6 + wave} ${px} ${top + deep + 2}Z`}
        fill={seatColor(owner)}
        stroke="var(--z-ink)"
        strokeWidth={4.5}
        strokeLinejoin="round"
      />
      <SideMark
        side={owner}
        x={px + dir * wide * 0.42}
        y={top + deep / 2 + 1 + wave / 2}
        r={6.5 * k}
      />
      {!held && <circle cx={px} cy={py} r={8} fill="var(--z-ink)" />}
    </g>
  );
}

const labelSpots = new WeakMap<ArenaMap, { d: number; y: number }>();

/** An open place on the left half for words, as near the usual one as the terrain allows. */
function labelSpot(map: ArenaMap) {
  let best = labelSpots.get(map);
  if (best) return best;
  best = { d: 380, y: MID };
  let top = -Infinity;
  for (let d = 300; d <= 480; d += 20)
    for (let y = 120; y <= H - 120; y += 20) {
      const v = Math.min(90, map.room(d, y)) * 2 - Math.hypot(d - 380, y - MID) * 0.4;
      if (v > top) {
        top = v;
        best = { d, y };
      }
    }
  labelSpots.set(map, best);
  return best;
}

/** Words on each half before the first capture, so newcomers know where they are safe. */
function Halves({ v, side, map }: { v: FieldView; side: number; map: ArenaMap }) {
  const px = Math.max(24, 12 * v.px);
  const style = {
    font: `700 ${px}px var(--z-body)`,
    paintOrder: 'stroke',
    stroke: 'var(--z-paper)',
    strokeWidth: px * 0.3,
    strokeLinejoin: 'round' as const,
  };
  const spot = labelSpot(map);
  return (
    <g pointerEvents="none" textAnchor="middle" dominantBaseline="central" fill="var(--z-muted)">
      {SIDES.map((o) => {
        const who = o === side ? 'Your' : 'Their';
        const at = field.spot(o, spot.d, spot.y - MID);
        const [x, y] = v.at(at.x, at.y);
        if (v.turned) {
          return (
            <text key={o} x={x} y={y} style={style}>
              {who} half
            </text>
          );
        }
        return (
          <text key={o} x={x} y={y} style={style}>
            <tspan x={x} dy={-px * 0.6}>
              {who}
            </tspan>
            <tspan x={x} dy={px * 1.2}>
              half
            </tspan>
          </text>
        );
      })}
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...fieldSounds(me) });
  const s = run.state;
  const look = lookAtPlay(sport, s, me, { done: !!result, held: !!run.hold, pass: 'Toss' });
  const names = useSportNames(sport, s, me);
  const { live, carrying, seat, mine } = look;
  const side = look.side ?? 0;
  const can = live && me !== null && !!seat;
  const alt = me !== null && seat ? second(s, me) : 'Switch';
  const main = me !== null && seat ? action(s, me) : 'Dash';
  const next = can && alt === 'Switch' ? nextFor(s, me) : -1;
  const open = can && carrying ? receivers(s, seat.on) : [];
  const to = open.includes(look.to) ? look.to : -1;
  const picks = !can
    ? []
    : carrying
      ? look.picks.filter((q) => open.includes(q.id))
      : holder(prize(s, side)) === seat.on
        ? []
        : look.picks;
  const prey = can && main === 'Tag' && mine!.rest === 0 ? mark(s, seat.on) : -1;
  const scored = s.phase === 'pause';
  const ours = prize(s, side);
  const theirs = flagOf(s, side);

  let call: string | null = null;
  if (!result) {
    if (s.call === 'goal')
      call =
        me === null
          ? `${names.say(s.last, 'capture', 'captures')} the flag!`
          : s.last === side
            ? 'Captured!'
            : 'They captured your flag';
    else if (s.call === 'toss')
      call = me === null || s.last === side ? 'Toss and capture!' : 'They captured your flag';
    else if (s.call === 'extra') call = 'Overtime. Next capture wins';
    else if (s.over) call = "Time's up";
  }

  let note = '';
  let noted: Runner | null | undefined = s.p[s.who];
  let under = false;
  if (live && s.call === 'grab') {
    note = me === null ? 'Got the flag!' : s.last === side ? 'Run it home!' : 'Stop them!';
    under = true;
  } else if (live && NOTES[s.call]) {
    note = NOTES[s.call];
    under = s.call === 'tag';
  } else if (can && sport.frozen(s, seat.on) && alt === 'Switch' && next >= 0 && active(s, next)) {
    note = 'Switch to keep playing';
    noted = mine;
    under = true;
  } else if (can && carrying && seat.ask && !open.length) {
    note = 'Coming!';
    noted = mine;
    under = true;
  } else if (can && seat.ask && !carrying) {
    note = ours.has >= 0 ? 'Over here!' : 'With me!';
    noted = mine;
  }

  const opening = !result && me !== null && s.t < 240;
  const resting = can && mine!.rest > 0 && mine!.dash === 0 && active(s, seat.on);

  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal} captures`}
        sides={look.sides}
        scores={s.scores}
        goal={s.goal}
        turn={result ? undefined : scored ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        margin={16}
        label={`Capture the Flag field. ${names.name(0)} ${s.scores[0]}, ${names.name(1)} ${s.scores[1]}`}
        flip={look.flip}
        controls="steer"
        button={main}
        altButton={alt}
        swapButton={alt === 'Switch'}
        showKeys
        picks={picks}
        onInput={run.input}
        hint={look.crowded ? CROWDED : HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        overlay={(v) => {
          const [w, h] = v.size ?? [W, H];
          // Keep the dash timer clear of words under the runner.
          const [mx, my] = mine ? v.at(mine.x, mine.y) : [0, 0];
          const beside = my > h - 110 || (under && !!note && noted === mine);
          const away = mx > w / 2 ? -1 : 1;
          return (
            <g>
              {opening && <Halves v={v} side={side} map={land(s)} />}
              {/* In a corner, clear of the flags and the middle line. */}
              <SportCountdown
                view={v}
                steps={s.clock}
                total={s.kit.full}
                rate={sport.rate}
                label={s.extra ? 'OT' : undefined}
                offset={[-w, 0]}
                data-timer="match"
              />
              <RunnerLayer view={v} runners={s.p}>
                {(p, i) => (
                  <Figure s={s} p={p} i={i} v={v} ring={look.ring(i)} tag={names.tag(i)} />
                )}
              </RunnerLayer>
              {SIDES.map((o) => (
                <Flag key={o} f={flagOf(s, o)} owner={o} v={v} t={s.t} phase={s.phase} />
              ))}
              {!result && <PlayTimers view={v} sport={sport} state={s} match={false} />}
              {resting && (
                <SportCountdown
                  view={v}
                  at={mine!}
                  steps={mine!.rest}
                  total={REST}
                  rate={sport.rate}
                  small
                  low={0}
                  offset={beside ? [away * (SIZE + 56), 0] : [0, SIZE + 40]}
                  data-timer="dash"
                />
              )}
              {note && noted && <SportNote view={v} at={noted} text={note} under={under} />}
            </g>
          );
        }}
      >
        <Field s={s} way={live && me !== null && !atBase(ours) ? { side, y: ours.y } : undefined} />
        {live && me !== null && !atBase(theirs) && atBase(ours) && s.p[holder(theirs)] && (
          <circle
            cx={theirs.x}
            cy={theirs.y}
            r={SIZE + 16}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={4}
            strokeDasharray="6 8"
          />
        )}
        {s.p.map((p, i) => p.dash > 0 && <SportTrail key={i} ball={p} r={14} from={300} />)}
        {SIDES.map((o) => {
          const f = flagOf(s, o);
          return f.flight ? <SportTrail key={o} ball={f} r={10} from={100} bright /> : null;
        })}
        {next >= 0 && <TargetMark data-next={next} at={s.p[next]} r={SIZE + 12} />}
        {to >= 0 && mine && <TargetMark data-to={to} at={s.p[to]} from={mine} r={SIZE + 12} />}
        {prey >= 0 && mine && (
          <line
            data-prey={prey}
            x1={mine.x}
            y1={mine.y}
            x2={s.p[prey].x}
            y2={s.p[prey].y}
            stroke="var(--z-ink)"
            strokeWidth={5}
            strokeDasharray="3 12"
            strokeLinecap="round"
          />
        )}
        {live &&
          s.p.map(
            (p, i) =>
              p.cool > 0 &&
              !home(sideOf(i), p) && (
                <CountdownRing
                  key={i}
                  at={p}
                  left={p.cool / GRACE}
                  r={SIZE + 16}
                  color="var(--z-good)"
                />
              ),
          )}
        {live &&
          s.seats.map(
            (t, k) =>
              !!t.ask &&
              t.side === look.side && (
                <g key={k} data-ask={t.on}>
                  <CountdownRing
                    at={s.p[t.on]}
                    left={(t.ask % ASK) / ASK}
                    r={SIZE + 16}
                    close={SIZE + 40}
                  />
                </g>
              ),
          )}
      </Playfield>
    </Board>
  );
}
