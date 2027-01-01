import {
  Board,
  CountdownRing,
  clockText,
  defineGame,
  type FieldView,
  type Glide,
  type PadInput,
  Playfield,
  Seats,
  SideMark,
  SportBallMark,
  SportTrail,
  seatColor,
  TargetMark,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { tableSounds } from './sounds';
import './style.css';
import {
  BODY,
  CUT,
  CUT_IN,
  clock,
  controls,
  focusOf,
  goalX,
  H,
  HOLD,
  MID,
  MOUTH,
  manId,
  manY,
  NET,
  quick,
  R,
  RATE,
  RODS,
  receiver,
  rodOf,
  SWING,
  start,
  step,
  W,
  way,
} from './table';
import { useThumb } from './thumb';

export const game = defineGame({
  name: 'Foosball',
  description: 'Slide your rods, pass up the table, and shoot past the keeper.',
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
    maxSteps: clock.maxSteps,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: (s) => clock.end(s),
});

const GLIDE: Glide = { paths: ['ball.x', 'ball.y', 'sides.*.u'], jump: 150 };
const HINT = {
  touch: 'Drag sideways to slide your rods. Flick up to shoot where you aim. Flick down to pass.',
  keys: 'Slide with the mouse or arrow keys. Click or Space shoots. Right-click or E passes.',
};

/** Cabinet around the playing surface. */
const END = 50;
const RAIL = 30;

const PITCH = `M${CUT} 0H${W - CUT}L${W} ${CUT_IN}V${H - CUT_IN}L${W - CUT} ${H}H${CUT}L0 ${H - CUT_IN}V${CUT_IN}Z`;

function Cabinet() {
  const end = (side: number) => (
    <g key={side} transform={side ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
      <path
        d={`M0 ${MID - 140}H104V${MID + 140}H0`}
        fill="var(--z-soft)"
        stroke="var(--z-used)"
        strokeWidth={4}
      />
      <path
        d={`M104 ${MID - 40}a40 40 0 0 1 0 80`}
        fill="none"
        stroke="var(--z-used)"
        strokeWidth={4}
      />
      <path
        d={`M2 ${MID - MOUTH}H${-NET + 10}q-10 0 -10 10V${MID + MOUTH - 10}q0 10 10 10H2z`}
        fill="var(--z-ink)"
        stroke="var(--z-ink)"
        strokeWidth={5}
        strokeLinejoin="round"
      />
      <path
        d={[-3, -2, -1, 0, 1, 2, 3].map((i) => `M${-NET + 4} ${MID + i * 26}H0`).join('')}
        stroke="var(--z-muted)"
        strokeWidth={2.5}
      />
      <path
        d={`M${-NET / 2} ${MID - MOUTH}V${MID + MOUTH}`}
        stroke="var(--z-muted)"
        strokeWidth={2.5}
      />
      <line
        x1={0}
        y1={MID - MOUTH}
        x2={0}
        y2={MID + MOUTH}
        stroke={seatColor(side)}
        strokeWidth={8}
      />
      <circle cx={0} cy={MID - MOUTH} r={7} fill="var(--z-ink)" />
      <circle cx={0} cy={MID + MOUTH} r={7} fill="var(--z-ink)" />
    </g>
  );
  return (
    <g>
      <path d={PITCH} fill="var(--z-paper)" />
      <line x1={W / 2} y1={0} x2={W / 2} y2={H} stroke="var(--z-rule)" strokeWidth={5} />
      <circle cx={W / 2} cy={MID} r={84} fill="none" stroke="var(--z-rule)" strokeWidth={5} />
      <circle cx={W / 2} cy={MID} r={7} fill="var(--z-used)" />
      <path d={PITCH} fill="none" stroke="var(--z-ink)" strokeWidth={6} strokeLinejoin="round" />
      {end(0)}
      {end(1)}
    </g>
  );
}
const CABINET = <Cabinet />;

/** How far a player's foot swings out, in field units. */
function stride(swing: number) {
  if (swing <= 0) return 24;
  const k = 1 - swing / SWING;
  return k < 0.25 ? 24 + (k / 0.25) * 26 : 50 - ((k - 0.25) / 0.75) * 26;
}

function RodArt({
  i,
  u,
  swing,
  up,
  has,
}: {
  i: number;
  u: number;
  swing: number;
  up: boolean;
  has: number;
}) {
  const r = RODS[i];
  const shift = u * r.travel;
  const foot = up ? 40 : stride(swing);
  // Each side's handles stick out on its own right.
  const grip = r.side ? -1 : 1;
  const edge = grip > 0 ? H : 0;
  const out = RAIL - 6 - 10 + grip * u * 8;
  return (
    <g data-rod={i} data-side={r.side} data-rank={r.rank} data-shift={shift.toFixed(1)}>
      <line x1={r.x} y1={-RAIL} x2={r.x} y2={H + RAIL} stroke="var(--z-ink)" strokeWidth={7} />
      <line x1={r.x} y1={-RAIL} x2={r.x} y2={H + RAIL} stroke="var(--z-used)" strokeWidth={3} />
      <rect
        x={r.x - 10}
        y={grip > 0 ? edge + out - 26 : edge - out}
        width={20}
        height={26}
        rx={7}
        fill={seatColor(r.side)}
        stroke="var(--z-ink)"
        strokeWidth={4}
      />
      {r.men.map((_, k) => {
        const id = manId(i, k);
        const y = manY(i, k, u);
        return (
          <g key={id} data-man={id} transform={`translate(${r.x} ${y}) scale(${way(r.side)} 1)`}>
            {has === id && (
              <circle r={BODY + 15} fill="var(--z-hold)" stroke="var(--z-ink)" strokeWidth={3.5} />
            )}
            <rect
              x={0}
              y={-9}
              width={foot}
              height={18}
              rx={6}
              fill={up ? 'var(--z-used)' : 'var(--z-ink)'}
              stroke="var(--z-ink)"
              strokeWidth={3.5}
            />
            <rect
              x={-14}
              y={-BODY - 7}
              width={28}
              height={(BODY + 7) * 2}
              rx={12}
              fill={seatColor(r.side)}
              stroke="var(--z-ink)"
              strokeWidth={4.5}
            />
            <circle cx={-1} r={12} fill="var(--z-paper)" stroke="var(--z-ink)" strokeWidth={3.5} />
            <SideMark side={r.side} x={-1} y={0} r={5.5} />
          </g>
        );
      })}
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const table = useTable();
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...tableSounds(me) });
  const s = run.state;
  const b = s.ball;
  const side = me ?? 0;
  const mine = s.sides[side];
  const live = me !== null && !result && !run.over && !run.hold && !s.over;
  const holding = b.has >= 0 ? rodOf(b.has) : -1;
  const ours = live && s.phase === 'play' && holding >= 0 && b.side === side;
  const fast = ours && quick(s);

  // The rod that matters now follows the finger.
  const focus = focusOf(s, side);
  const thumb = useThumb({
    live,
    at: mine.u,
    counts: mine,
    travel: Math.max(95, Math.min(125, RODS[focus].travel)),
    width: H + 2 * RAIL,
    sign: way(side),
    encode: controls,
    send: run.input,
  });

  const to = ours && RODS[holding].rank < 3 ? receiver(s, holding) : -1;
  // From deep in your own half only the start of the aim shows.
  const shown = ours && RODS[holding].rank < 2 ? 0.3 : 1;
  const scored = table.say(s.last, 'score', 'scores');
  const call = result
    ? null
    : s.call === 'goal'
      ? `${scored}!`
      : s.call === 'quick'
        ? `${scored} on a one-touch shot!`
        : s.call === 'extra'
          ? 'Overtime. Next goal wins'
          : s.over
            ? "Time's up"
            : null;
  const inner = (v: FieldView): FieldView => ({ ...v, at: (x, y) => v.at(x + END, y + RAIL) });
  const left = Math.ceil(s.clock / RATE);
  const lifted = (i: number) =>
    b.has < 0 &&
    s.phase === 'play' &&
    !!b.flight &&
    RODS[i].side === b.side &&
    i !== b.by &&
    i !== b.to &&
    (RODS[i].x - b.x) * b.vx > 0;

  return (
    <Board accent="stone" width={960} className="foos">
      <Seats
        label={`First to ${s.goal} goals`}
        scores={s.scores}
        turn={result ? undefined : s.phase === 'pause' ? [s.last] : []}
      />
      <Playfield
        width={W + 2 * END}
        height={H + 2 * RAIL}
        turn
        flip={side === 1}
        label={`Foosball table. ${table.name(0)} ${s.scores[0]}, ${table.name(1)} ${s.scores[1]}`}
        background="var(--z-wood)"
        controls="stick"
        button="Shoot"
        altButton="Pass"
        showKeys
        onInput={thumb.onPad}
        hint={HINT}
        call={call}
        callSeat={s.last >= 0 && s.call ? s.last : null}
        hud={() =>
          live && (
            <div
              className="foos-grab"
              role="application"
              aria-label="Drag to slide your rods. Tap to shoot."
              {...thumb.surface}
            />
          )
        }
        overlay={(outer) => {
          const v = inner(outer);
          const size = Math.max(26, 13 * v.px);
          const wide = size * 3.5;
          const tall = Math.min(END - 12, size * 1.35);
          // The clock sits in the far rail, to the right of the goal.
          const full = H + 2 * RAIL;
          const cx = full - (full / 2 - MOUTH) / 2 + 6;
          const cy = END / 2 + 1;
          return (
            <g>
              <g data-clock textAnchor="middle" dominantBaseline="central">
                <rect
                  x={cx - wide / 2}
                  y={cy - tall / 2}
                  width={wide}
                  height={tall}
                  rx={tall / 2}
                  fill={left <= 10 ? 'var(--z-hold)' : 'var(--z-paper)'}
                  stroke="var(--z-ink)"
                  strokeWidth={3}
                />
                <text
                  x={cx}
                  y={cy + 1}
                  fill="var(--z-ink)"
                  style={{ font: `800 ${size}px var(--z-display)` }}
                >
                  {clockText(left)}
                </text>
                <text
                  x={full - cx}
                  y={cy + 1}
                  fill="var(--z-ink)"
                  style={{ font: `700 ${size * 0.85}px var(--z-body)` }}
                >
                  {s.extra ? 'Overtime' : `First to ${s.goal}`}
                </text>
              </g>
              <SportBallMark
                view={v}
                at={b}
                r={R + 2}
                data-ball
                data-has={b.has}
                data-side={b.side}
                data-phase={s.phase}
                data-flight={b.flight}
              />
            </g>
          );
        }}
      >
        <g transform={`translate(${END} ${RAIL})`}>
          {CABINET}
          {to >= 0 && (
            <TargetMark
              data-to={to}
              at={{ x: RODS[rodOf(to)].x, y: manY(rodOf(to), to % 8, mine.u) }}
              from={b}
              r={BODY + 16}
            />
          )}
          {ours && (
            <g data-aim={fast ? 'quick' : 'shot'} data-y={mine.aim}>
              <line
                x1={b.x}
                y1={b.y}
                x2={b.x + (goalX(side) - b.x) * shown}
                y2={b.y + (mine.aim - b.y) * shown}
                stroke="var(--z-ink)"
                strokeOpacity={fast ? 1 : 0.4}
                strokeWidth={fast ? 5 : 4}
                strokeLinecap="round"
              />
              {shown === 1 && (
                <circle
                  cx={goalX(side) - way(side) * 8}
                  cy={mine.aim}
                  r={11}
                  fill={fast ? 'var(--z-hold)' : 'var(--z-paper)'}
                  stroke="var(--z-ink)"
                  strokeWidth={4}
                />
              )}
            </g>
          )}
          {b.has < 0 && <SportTrail ball={b} r={R} bright={b.flight === 'quick'} />}
          {RODS.map((r, i) => (
            <RodArt
              key={i}
              i={i}
              u={s.sides[r.side].u}
              swing={
                s.sides[r.side].rod === i || s.sides[r.side].rod < 0 ? s.sides[r.side].swing : 0
              }
              up={lifted(i)}
              has={b.has}
            />
          ))}
          {holding >= 0 && s.phase === 'play' && b.age > HOLD / 3 && (
            <CountdownRing
              at={{ x: RODS[holding].x, y: manY(holding, b.has % 8, s.sides[b.side].u) }}
              left={1 - b.age / HOLD}
              r={BODY + 23}
            />
          )}
        </g>
      </Playfield>
    </Board>
  );
}
