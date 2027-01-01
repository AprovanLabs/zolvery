import {
  Board,
  CountdownRing,
  defineGame,
  type FieldView,
  type Glide,
  type Mallet,
  type PadInput,
  Playfield,
  Seats,
  SideMark,
  SportBallMark,
  SportTimer,
  SportTrail,
  seatColor,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { tableSounds } from './sounds';
import {
  CORNER,
  CX,
  clock,
  depth,
  H,
  holdLeft,
  M,
  MID,
  MOUTH,
  OVERTIME,
  R,
  RATE,
  type State,
  secondsFor,
  start,
  step,
  W,
  WARN,
} from './table';

export const game = defineGame({
  name: 'Air Hockey',
  description: 'Slide your mallet, bank the puck off the rails, and score past your rival.',
  seats: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: '7',
      options: [
        { value: '3', label: '3 goals' },
        { value: '7', label: '7 goals' },
        { value: '11', label: '11 goals' },
      ],
    },
  },
  setup: ({ settings, random }) => start(Number(settings.goal) || 7, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: clock.maxSteps,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: (s) => clock.end(s),
});

const GLIDE: Glide = { paths: ['puck.x', 'puck.y', 'm.*.x', 'm.*.y'], jump: 120 };
const HINT = {
  touch: 'Drag your mallet through the puck. Swing faster to hit harder.',
  keys: 'Move your mouse through the puck, or use the arrow keys and Space. Swing faster to hit harder.',
};

const RAIL = 16;
const MARGIN = 26;
const LO = MID - MOUTH;
const HI = MID + MOUTH;
/** One long rail, drawn just outside the playing surface. */
const rail = (o: number) => {
  const c = CORNER + o;
  return `M${-o} ${LO}V${CORNER}A${c} ${c} 0 0 1 ${CORNER} ${-o}H${W - CORNER}A${c} ${c} 0 0 1 ${W + o} ${CORNER}V${LO}`;
};
const RAILS = rail(RAIL / 2);

const Surface = () => (
  <g>
    <rect width={W} height={H} rx={CORNER} fill="var(--z-paper)" />
    <defs>
      <pattern id="air" width={40} height={40} patternUnits="userSpaceOnUse">
        <circle cx={20} cy={20} r={2.4} fill="var(--z-rule)" />
      </pattern>
    </defs>
    <rect x={20} y={20} width={W - 40} height={H - 40} rx={CORNER - 20} fill="url(#air)" />
    <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--z-used)" strokeWidth={6} />
    <circle cx={CX} cy={MID} r={96} fill="var(--z-paper)" stroke="var(--z-used)" strokeWidth={5} />
    {[0, 1].map((i) => (
      <g key={i} transform={i ? `matrix(-1 0 0 1 ${W} 0)` : undefined}>
        <path
          d={`M0 ${LO}A${MOUTH} ${MOUTH} 0 0 1 0 ${HI}z`}
          fill="var(--z-soft)"
          stroke="var(--z-used)"
          strokeWidth={5}
        />
        <rect x={-RAIL} y={LO} width={RAIL + 2} height={MOUTH * 2} fill="var(--z-ink)" />
        <line x1={0} y1={LO} x2={0} y2={HI} stroke={seatColor(i)} strokeWidth={8} />
      </g>
    ))}
  </g>
);

const Frame = () => (
  <g fill="none" strokeLinecap="round">
    {[undefined, `matrix(1 0 0 -1 0 ${H})`].map((t, i) => (
      <g key={i} transform={t}>
        <path d={RAILS} stroke="var(--z-ink)" strokeWidth={RAIL + 8} />
        <path d={RAILS} stroke="var(--z-used)" strokeWidth={RAIL - 2} />
      </g>
    ))}
  </g>
);

function MalletMark({ m, i, v, phase }: { m: Mallet; i: number; v: FieldView; phase: string }) {
  const [x, y] = v.at(m.x, m.y);
  const pulse = m.hit < 8 ? 1 + 0.1 * Math.sin((m.hit / 8) * Math.PI) : 1;
  return (
    <g
      data-mallet={i}
      data-phase={phase}
      data-x={m.x.toFixed(1)}
      data-y={m.y.toFixed(1)}
      transform={`translate(${x} ${y}) scale(${pulse})`}
    >
      <circle cy={5} r={M} fill="var(--z-ink)" />
      <circle r={M} fill={seatColor(i)} stroke="var(--z-ink)" strokeWidth={4.5} />
      <circle r={M * 0.7} fill="none" stroke="var(--z-ink)" strokeOpacity={0.25} strokeWidth={3} />
      <circle cy={4} r={M * 0.46} fill="var(--z-ink)" />
      <circle r={M * 0.46} fill="var(--z-paper)" stroke="var(--z-ink)" strokeWidth={4} />
      <SideMark side={i} x={0} y={0} r={6.5} />
    </g>
  );
}

/** The seconds left to play a puck kept too long in one half. */
function HoldClock({ s, v }: { s: State; v: FieldView }) {
  const left = holdLeft(s);
  if (left < 0) return null;
  const [px, py] = v.at(s.puck.x, s.puck.y);
  const [w, h] = v.size ?? [W, H];
  const size = Math.max(30, 16 * v.px);
  const x = Math.min(w - 40, Math.max(40, px));
  const y = py > h / 2 ? py - R - 30 - size / 2 : py + R + 30 + size / 2;
  return (
    <g data-hold>
      <circle cx={px} cy={py} r={R + 13} fill="none" stroke="var(--z-rule)" strokeWidth={5} />
      <CountdownRing at={{ x: px, y: py }} left={left / (WARN * RATE)} r={R + 13} />
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--z-ink)"
        stroke="var(--z-paper)"
        strokeWidth={7}
        strokeLinejoin="round"
        paintOrder="stroke"
        style={{ font: `800 ${size}px var(--z-display)` }}
      >
        {Math.ceil(left / RATE)}s
      </text>
    </g>
  );
}

function MatchClock({ s, v }: { s: State; v: FieldView }) {
  const [x, y] = v.at(CX, MID);
  const total = (s.extra ? OVERTIME : secondsFor(s.goal)) * RATE;
  const half = 50 * Math.max(0, Math.min(1, s.clock / total));
  return (
    <g>
      <SportTimer
        view={v}
        at={{ x: CX, y: MID }}
        steps={s.clock}
        rate={RATE}
        note={s.extra ? 'Overtime' : `First to ${s.goal}`}
      />
      <g strokeWidth={6} strokeLinecap="round">
        <line x1={x - 50} y1={y + 60} x2={x + 50} y2={y + 60} stroke="var(--z-rule)" />
        {half > 0 && (
          <line x1={x - half} y1={y + 60} x2={x + half} y2={y + 60} stroke="var(--z-faint)" />
        )}
      </g>
    </g>
  );
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const seats = useTable();
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 1000, ...tableSounds(me) });
  const s = run.state;
  const b = s.puck;
  const scored = s.phase === 'pause' && (s.call === 'goal' || s.call === 'bank');
  const held = s.phase === 'pause' && s.call === 'held';
  const call = result
    ? null
    : scored
      ? `${seats.say(s.last, 'score', 'scores')}${s.call === 'bank' ? ' off the rail!' : '!'}`
      : held
        ? 'Held too long'
        : s.over
          ? "Time's up"
          : s.call === 'extra'
            ? 'Overtime. Next goal wins'
            : null;
  const flash = scored ? Math.max(0, (s.wait - 30) / 48) : 0;
  const into = 1 - s.last;
  const sunk = scored ? Math.max(0, Math.min(1, 2 + depth(into, b.x) / R)) : 1;
  const fresh = s.phase === 'ready' ? 1 - s.wait / clock.steps(0.6) : 1;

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
        margin={MARGIN}
        label={`Air hockey table. ${seats.name(0)} ${s.scores[0]}, ${seats.name(1)} ${s.scores[1]}`}
        flip={me === 1}
        onInput={run.input}
        hint={HINT}
        call={call}
        callSeat={scored ? s.last : held ? 1 - s.last : null}
        overlay={(v) => (
          <g>
            <MatchClock s={s} v={v} />
            <HoldClock s={s} v={v} />
            {sunk > 0 && (
              <SportBallMark
                view={v}
                at={b}
                r={R * (0.5 + 0.5 * sunk)}
                fill="var(--z-hold)"
                opacity={held ? 0.4 : sunk}
                data-puck
                data-x={b.x.toFixed(1)}
                data-y={b.y.toFixed(1)}
              >
                {(r) => (
                  <circle
                    r={r * 0.55}
                    fill="none"
                    stroke="var(--z-ink)"
                    strokeOpacity={0.35}
                    strokeWidth={3}
                  />
                )}
              </SportBallMark>
            )}
            {s.m.map((m, i) => (
              <MalletMark key={i} m={m} i={i} v={v} phase={s.phase} />
            ))}
          </g>
        )}
      >
        <Surface />
        {flash > 0 && (
          <g transform={into ? `matrix(-1 0 0 1 ${W} 0)` : undefined} opacity={flash}>
            <path d={`M0 ${LO}A${MOUTH} ${MOUTH} 0 0 1 0 ${HI}z`} fill={seatColor(s.last)} />
          </g>
        )}
        {s.phase === 'ready' && s.t > 0 && (
          <CountdownRing at={b} left={1 - fresh} r={R + 8} close={R + 50} />
        )}
        {s.phase === 'play' &&
          (Math.hypot(b.vx, b.vy) > 1300 ? (
            <g opacity={0.45}>
              <SportTrail ball={b} r={R * 0.9} bright />
            </g>
          ) : (
            <SportTrail ball={b} r={R} from={450} />
          ))}
        {s.by >= 0 && s.age < 10 && s.phase === 'play' && (
          <circle
            cx={b.x}
            cy={b.y}
            r={R + 6 + s.age * 2.5}
            fill="none"
            stroke={seatColor(s.by)}
            strokeWidth={6 - s.age * 0.4}
            opacity={1 - s.age / 10}
          />
        )}
        <Frame />
      </Playfield>
    </Board>
  );
}
