import {
  Board,
  defineGame,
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
import { faceOf, H, HALF, LENGTH, R, RATE, start, step, THICK, W } from './court';

export const game = defineGame({
  name: 'Paddle Rally',
  description: 'Keep the ball in play and send it past the other paddle.',
  seats: 2,
  settings: {
    goal: {
      type: 'choice',
      label: 'First to',
      default: '7',
      options: [
        { value: '3', label: '3 points' },
        { value: '7', label: '7 points' },
        { value: '11', label: '11 points' },
      ],
    },
  },
  setup: ({ settings, random }) => start(Number(settings.goal) || 7, random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LENGTH,
    tick: (s, inputs: (PadInput | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength }) => choose(s, seat, strength),
  },
  end: (s) => (s.over ? { winners: leaders(s.scores) } : null),
});

const GLIDE: Glide = { paths: ['ball.x', 'ball.y', 'pads.*'], jump: 150 };
const HINT = {
  touch: 'Drag anywhere on the court to move your paddle.',
  keys: 'Move your mouse or use the arrow keys. Hit with the edge to angle the ball.',
};

export default function View({ me, result }: ViewProps<typeof game>) {
  const table = useTable();
  const run = useRealtime<typeof game>({ glide: GLIDE, holdMs: 700 });
  const s = run.state;
  const b = s.ball;
  const scoring = s.wait > 0 && s.last >= 0 && !result;
  const trail = Math.hypot(b.vx, b.vy) > 0;
  return (
    <Board accent="stone" width={960}>
      <Seats
        label={`First to ${s.goal}`}
        scores={s.scores}
        turn={result ? undefined : scoring ? [s.last] : []}
      />
      <Playfield
        width={W}
        height={H}
        label={`Court. ${table.name(0)} ${s.scores[0]}, ${table.name(1)} ${s.scores[1]}`}
        flip={me === 1}
        background="var(--z-paper)"
        onInput={run.input}
        hint={HINT}
        call={scoring ? table.say(s.last, 'score', 'scores') : null}
        callSeat={s.last}
        under={(v) =>
          [0, 1].map((i) => {
            const [x, y] = v.at(i ? W * 0.72 : W * 0.28, H / 2);
            return (
              <text
                key={i}
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="central"
                fill="var(--z-rule)"
                style={{ font: '800 150px var(--z-display)' }}
                opacity={scoring || run.hold ? 0 : 0.8}
              >
                {s.scores[i]}
              </text>
            );
          })
        }
      >
        <line
          x1={W / 2}
          y1={14}
          x2={W / 2}
          y2={H - 14}
          stroke="var(--z-faint)"
          strokeWidth={5}
          strokeDasharray="14 18"
          strokeLinecap="round"
        />
        {s.pads.map((y, i) => (
          <rect
            key={i}
            data-paddle={i}
            x={i ? faceOf(i) : faceOf(i) - THICK}
            y={y - HALF}
            width={THICK}
            height={HALF * 2}
            rx={THICK / 2}
            fill={seatColor(i)}
            stroke="var(--z-ink)"
            strokeWidth={4}
          />
        ))}
        {trail && (
          <line
            x1={b.x - b.vx * 0.07}
            y1={b.y - b.vy * 0.07}
            x2={b.x}
            y2={b.y}
            stroke="var(--z-ink)"
            strokeOpacity={0.12}
            strokeWidth={R * 1.6}
            strokeLinecap="round"
          />
        )}
        {!s.over && (
          <circle
            data-ball
            cx={b.x}
            cy={b.y}
            r={R}
            fill="var(--z-ink)"
            opacity={s.wait > 0 ? 0.35 + 0.65 * (1 - Math.min(1, s.wait / 50)) : 1}
          />
        )}
      </Playfield>
    </Board>
  );
}
