import {
  Board,
  defineGame,
  type FieldView,
  type Glide,
  leaders,
  type PadInput,
  Playfield,
  Seats,
  seatColor,
  useRealtime,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  arrival,
  BOX,
  depth,
  H,
  INSIDE,
  LENGTH,
  LONG,
  MID,
  NET,
  type Player,
  RATE,
  REACH,
  SERVE_WAIT,
  type State,
  score,
  serveTarget,
  standing,
  start,
  step,
  target,
  W,
  WIDE,
  way,
} from './court';

export const game = defineGame({
  name: 'Tennis',
  description: 'Run down every ball and angle your shots into open court.',
  seats: 2,
  settings: {
    format: {
      type: 'choice',
      label: 'Match',
      description: 'A tiebreak is one long game to 7 points, won by two.',
      default: '2',
      options: [
        { value: '1', label: 'One game' },
        { value: '2', label: 'First to 2 games' },
        { value: '0', label: 'Tiebreak to 7' },
      ],
    },
  },
  setup: ({ settings, random }) => start(Number(settings.format) || 0, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: (s) => (s.over ? { winners: leaders(standing(s)) } : null),
});

const GLIDE: Glide = { paths: ['ball.x', 'ball.y', 'ball.z', 'p.*.x', 'p.*.y'], jump: 160 };
const HINT = {
  touch: 'Drag to run. You swing by yourself. Meet the ball off to one side to angle it.',
  keys: 'Move with the mouse or arrow keys. You swing by yourself. Meet the ball off to one side to angle it.',
};

const L = NET - LONG;
const T = MID - WIDE;
const LINES = `M${L} ${T}H${NET + LONG}V${MID + WIDE}H${L}Z M${NET - BOX} ${T}V${MID + WIDE} M${NET + BOX} ${T}V${MID + WIDE} M${NET - BOX} ${MID}H${NET + BOX} M${L} ${MID}h12 M${NET + LONG} ${MID}h-12`;
const POST = WIDE + 22;

function Court() {
  return (
    <g>
      <rect x={L} y={T} width={LONG * 2} height={WIDE * 2} fill="var(--z-accent)" />
      <path d={LINES} fill="none" stroke="var(--z-paper)" strokeWidth={6} strokeLinejoin="round" />
    </g>
  );
}

/** How far up the screen a unit of height lifts the ball. */
const rise = (v: FieldView) => (v.turned ? 0.5 : 0.22);

function Net({ v }: { v: FieldView }) {
  const [ax, ay] = v.at(NET, MID - POST);
  const [bx, by] = v.at(NET, MID + POST);
  const h = v.turned ? 16 : 0;
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      {h > 0 && (
        <path
          d={`M${ax} ${ay}L${bx} ${by}L${bx} ${by - h}L${ax} ${ay - h}Z`}
          fill="var(--z-ink)"
          fillOpacity={0.35}
          stroke="var(--z-ink)"
          strokeWidth={4}
        />
      )}
      <line x1={ax} y1={ay - h} x2={bx} y2={by - h} stroke="var(--z-ink)" strokeWidth={11} />
      <line x1={ax} y1={ay - h} x2={bx} y2={by - h} stroke="var(--z-paper)" strokeWidth={4} />
      <circle cx={ax} cy={ay - h} r={9} fill="var(--z-ink)" />
      <circle cx={bx} cy={by - h} r={9} fill="var(--z-ink)" />
    </g>
  );
}

function Runner({ p, seat, v }: { p: Player; seat: number; v: FieldView }) {
  const [x, y] = v.at(p.x, p.y);
  const [fx, fy] = v.at(p.x + way(seat), p.y);
  const face = (Math.atan2(fy - y, fx - x) * 180) / Math.PI;
  // The racket sweeps across after a hit and settles back.
  const u = Math.min(1, p.hit / 24);
  const angle = u < 0.3 ? 110 - (190 * u) / 0.3 : -80 + (160 * (u - 0.3)) / 0.7;
  return (
    <g data-player={seat} data-x={p.x.toFixed(1)} data-y={p.y.toFixed(1)}>
      <circle cx={x} cy={y + 6} r={23} fill="var(--z-ink)" />
      <g transform={`translate(${x} ${y}) rotate(${face + angle})`}>
        <line
          x1={16}
          y1={0}
          x2={36}
          y2={0}
          stroke="var(--z-ink)"
          strokeWidth={8}
          strokeLinecap="round"
        />
        <ellipse
          cx={50}
          cy={0}
          rx={17}
          ry={14}
          fill="var(--z-paper)"
          stroke="var(--z-ink)"
          strokeWidth={5}
        />
        <path d="M40 0h20M50 -8v16" stroke="var(--z-faint)" strokeWidth={3} />
      </g>
      <circle cx={x} cy={y} r={21} fill={seatColor(seat)} stroke="var(--z-ink)" strokeWidth={5} />
      {seat ? (
        <rect x={x - 7} y={y - 7} width={14} height={14} rx={2} fill="var(--z-ink)" />
      ) : (
        <circle cx={x} cy={y} r={7.5} fill="var(--z-ink)" />
      )}
    </g>
  );
}

function Target({ at: [x, y], hard }: { at: [number, number]; hard: boolean }) {
  const d = 'M-26 0h14M12 0h14M0 -26v14M0 12v14';
  return (
    <g transform={`translate(${x} ${y})`} fill="none" strokeLinecap="round">
      <circle r={18} stroke="var(--z-ink)" strokeWidth={9} />
      <path d={d} stroke="var(--z-ink)" strokeWidth={9} />
      <circle r={18} stroke={hard ? 'var(--z-gold)' : 'var(--z-paper)'} strokeWidth={4} />
      <path d={d} stroke={hard ? 'var(--z-gold)' : 'var(--z-paper)'} strokeWidth={4} />
    </g>
  );
}

function aimOf(s: State, me: number | null): [number, number] | null {
  if (me === null || s.over) return null;
  if (s.phase === 'serve') return s.server === me ? serveTarget(s) : null;
  if (s.phase !== 'rally' || s.by === me || !s.good) return null;
  const y = arrival(s, me);
  return Math.abs(y - s.p[me].y) <= REACH ? target(s, me, y) : null;
}

export default function View({ me, result }: ViewProps<typeof game>) {
  const table = useTable();
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 800 });
  const s = run.state;
  const b = s.ball;
  const done = !!result || s.over;
  const paused = s.phase === 'pause' && !result;
  const games = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`;
  const shown = [0, 1].map((i) => (done && s.need ? s.games[i] : score(s, i)));
  const aim = run.hold ? null : aimOf(s, me);
  const call = !paused
    ? null
    : s.call === 'game'
      ? table.say(s.last, 'win the game', 'wins the game')
      : s.call === 'ace'
        ? 'Ace'
        : s.call === 'out'
          ? 'Out'
          : s.call === 'net'
            ? 'Into the net'
            : table.say(s.last, 'win the point', 'wins the point');

  const counted = s.need > 1 && !done;
  const note = (i: number) =>
    [counted && games(s.games[i]), !done && s.server === i && 'Serving']
      .filter(Boolean)
      .join(' · ');

  return (
    <Board accent="leaf" width={960}>
      <Seats
        label={!s.need ? 'Tiebreak to 7' : s.need === 1 ? 'One game' : `First to ${games(s.need)}`}
        scores={shown}
        notes={done ? undefined : [0, 1].map((i) => note(i) || '\u00a0')}
        turn={result ? undefined : []}
      />
      <Playfield
        width={W}
        height={H}
        label={`Tennis court. ${[0, 1]
          .map((i) => `${table.name(i)} ${s.need ? `${games(s.games[i])}, ` : ''}${score(s, i)}`)
          .join('. ')}`}
        flip={me === 1}
        onInput={run.input}
        hint={HINT}
        call={call}
        callSeat={s.last}
        overlay={(v) => {
          const k = rise(v);
          const [bx, by] = v.at(b.x, b.y);
          const toss = s.phase === 'serve' ? Math.abs(Math.sin((s.wait / SERVE_WAIT) * 9)) * 30 : 0;
          const z = Math.max(0, b.z) + toss;
          const [tx, ty] = v.at(b.x - b.vx * 0.07, b.y - b.vy * 0.07);
          const tz = Math.max(0, b.z - b.vz * 0.07);
          const things = s.p.map((p, i) => ({
            y: v.at(p.x, p.y)[1],
            el: <Runner key={i} p={p} seat={i} v={v} />,
          }));
          things.push({ y: v.turned ? v.at(NET, MID)[1] : -1, el: <Net key="net" v={v} /> });
          things.sort((m, n) => m.y - n.y);
          return (
            <g>
              <ellipse
                cx={bx}
                cy={by}
                rx={10}
                ry={7}
                fill="var(--z-ink)"
                opacity={Math.max(0.15, 0.4 - z / 500)}
              />
              {things.map((t) => t.el)}
              {s.phase === 'rally' && (
                <line
                  x1={tx}
                  y1={ty - tz * k}
                  x2={bx}
                  y2={by - z * k}
                  stroke={s.hard ? 'var(--z-ink)' : 'var(--z-paper)'}
                  strokeOpacity={s.hard ? 0.3 : 0.8}
                  strokeWidth={s.hard ? 16 : 12}
                  strokeLinecap="round"
                />
              )}
              <circle
                data-ball
                data-x={b.x.toFixed(1)}
                data-y={b.y.toFixed(1)}
                data-phase={s.phase}
                cx={bx}
                cy={by - z * k}
                r={10 + z * (v.turned ? 0.04 : 0.06)}
                fill="var(--z-gold)"
                stroke="var(--z-ink)"
                strokeWidth={4}
              />
            </g>
          );
        }}
      >
        <Court />
        {s.mark.age < 40 && (
          <circle
            cx={s.mark.x}
            cy={s.mark.y}
            r={10 + s.mark.age * 0.5}
            fill="none"
            stroke="var(--z-paper)"
            strokeWidth={5}
            opacity={1 - s.mark.age / 40}
          />
        )}
        {s.phase === 'rally' && !s.bounces && s.good && (
          <circle
            cx={s.spot[0]}
            cy={s.spot[1]}
            r={13}
            fill="none"
            stroke="var(--z-ink)"
            strokeOpacity={0.5}
            strokeWidth={4}
            strokeDasharray="7 6"
          />
        )}
        {aim && me !== null && (
          <Target at={aim} hard={s.phase === 'rally' && depth(me, s.p[me].x) < INSIDE} />
        )}
      </Playfield>
    </Board>
  );
}
