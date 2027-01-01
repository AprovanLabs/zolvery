import {
  Board,
  CountdownRing,
  clampTo,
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
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { tableSounds } from './sounds';
import './style.css';
import {
  CORNER,
  clock,
  controls,
  FOOT,
  focusOf,
  H,
  inReach,
  lifted,
  MID,
  MOUTH,
  manId,
  manY,
  nearest,
  pace,
  R,
  RATE,
  RODS,
  type Side,
  SPEEDS,
  staleLeft,
  start,
  step,
  W,
  way,
} from './table';
import { useThumb } from './thumb';

export const game = defineGame({
  name: 'Foosball',
  description: 'Slide your rods and strike a free ball past the keeper.',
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
  touch:
    'Drag sideways to slide your rods. Flick up to kick: harder flicks hit harder. Tap to kick.',
  keys: 'Slide with the mouse or arrow keys. Click or Space kicks. Kick while sliding to angle it.',
};
/** Depth of each goal behind the end wall. */
const NET = 32;

/** Cabinet around the playing surface. */
const END = 50;
const RAIL = 30;

const arc = (x: number, y: number) => `A${CORNER} ${CORNER} 0 0 1 ${x} ${y}`;
const PITCH = `M${CORNER} 0H${W - CORNER}${arc(W, CORNER)}V${H - CORNER}${arc(W - CORNER, H)}H${CORNER}${arc(0, H - CORNER)}V${CORNER}${arc(CORNER, 0)}Z`;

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
        d={[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i) => `M${-NET + 4} ${MID + i * 26}H0`).join('')}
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

function RodArt({
  i,
  t,
  up,
  ready,
}: {
  i: number;
  t: Side;
  up: boolean;
  /** The player who can kick the ball now, or -1. */
  ready: number;
}) {
  const r = RODS[i];
  const u = t.u;
  const shift = u * r.travel;
  const swinging = t.kick > 0 && (t.rod === i || t.rod < 0);
  const out = swinging ? t.out : 0;
  // The toe of the foot sits where the foot meets the ball.
  const toe = out + FOOT;
  const heel = clampTo(out - 6, -30, 0);
  const tilt = swinging && t.kick >= 2 ? t.angle * 30 * way(r.side) : 0;
  // Each side's handles stick out on its own right.
  const grip = r.side ? -1 : 1;
  const edge = grip > 0 ? H : 0;
  const handle = RAIL - 6 - 10 + grip * u * 8;
  return (
    <g
      data-rod={i}
      data-side={r.side}
      data-rank={r.rank}
      data-shift={shift.toFixed(1)}
      data-ready={ready >= 0 || undefined}
    >
      <line x1={r.x} y1={-RAIL} x2={r.x} y2={H + RAIL} stroke="var(--z-ink)" strokeWidth={7} />
      <line x1={r.x} y1={-RAIL} x2={r.x} y2={H + RAIL} stroke="var(--z-used)" strokeWidth={3} />
      <rect
        x={r.x - 10}
        y={grip > 0 ? edge + handle - 26 : edge - handle}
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
        const front = up ? 44 : Math.max(toe, 27);
        return (
          <g key={id} data-man={id} transform={`translate(${r.x} ${y}) scale(${way(r.side)} 1)`}>
            {ready === k && (
              <circle
                r={FOOT + 15}
                fill="none"
                stroke="var(--z-ink)"
                strokeOpacity={0.35}
                strokeWidth={4}
              />
            )}
            <rect
              x={heel}
              y={-11}
              width={front - heel}
              height={22}
              rx={9}
              transform={tilt ? `rotate(${tilt})` : undefined}
              fill={up ? 'var(--z-used)' : 'var(--z-ink)'}
              stroke="var(--z-ink)"
              strokeWidth={3.5}
            />
            <rect
              x={-14}
              y={-FOOT - 5}
              width={28}
              height={(FOOT + 5) * 2}
              rx={12}
              fill={seatColor(r.side)}
              stroke="var(--z-ink)"
              strokeWidth={4.5}
              opacity={up ? 0.6 : undefined}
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

  // The rod that matters now follows the finger.
  const focus = focusOf(s, side);
  const thumb = useThumb({
    live,
    at: mine.u,
    counts: mine,
    travel: Math.max(95, Math.min(125, RODS[focus].travel)),
    width: H + 2 * RAIL,
    sign: way(side),
    encode: (move, c) =>
      controls(move, {
        ...c,
        slope: (c.slope ?? 0) * 0.8,
        // The softest kick is kept for a pass.
        power: 1 + Math.round((c.force ?? 0.5) * (SPEEDS.length - 2)),
      }),
    send: run.input,
  });

  const playing = s.phase === 'play' && !s.over;
  const ready = live && playing && inReach(s, focus) ? nearest(focus, mine.u, b.y) : -1;
  const stale = staleLeft(s);
  const scored = table.say(s.last, 'score', 'scores');
  const call = result
    ? null
    : s.call === 'goal'
      ? `${scored}!`
      : s.call === 'bank'
        ? `${scored} off the wall!`
        : s.call === 'extra'
          ? 'Overtime. Next goal wins'
          : s.over
            ? "Time's up"
            : null;
  const inner = (v: FieldView): FieldView => ({ ...v, at: (x, y) => v.at(x + END, y + RAIL) });
  const left = Math.ceil(s.clock / RATE);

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
        button="Kick"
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
              aria-label="Drag to slide your rods. Flick up or tap to kick."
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
                r={R + 1}
                data-ball
                data-side={b.side}
                data-phase={s.phase}
                data-flow={['', 'pass', 'shot', ''][b.flow]}
                data-kicks={mine.kicks}
              />
            </g>
          );
        }}
      >
        <g transform={`translate(${END} ${RAIL})`}>
          {CABINET}
          <SportTrail ball={b} r={R} bright={b.flow === 2 && pace(b) > 1100} />
          {RODS.map((r, i) => (
            <RodArt
              key={i}
              i={i}
              t={s.sides[r.side]}
              up={playing && b.flow !== 3 && lifted(s, i) && (r.x - b.x) * b.vx > 0}
              ready={i === focus ? ready : -1}
            />
          ))}
          {stale >= 0 && <CountdownRing at={b} left={stale / (RATE * 2)} r={R + 12} />}
        </g>
      </Playfield>
    </Board>
  );
}
