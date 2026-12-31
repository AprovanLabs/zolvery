// Players, the ball, and play diagrams.
import { seatColor } from 'zolvery';
import { LINEUP, MID, PLAYS, WIDE } from './plays';

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';

/** A thick limb with an ink outline. */
function Limb({ d, w = 4, fill = PAPER }: { d: string; w?: number; fill?: string }) {
  return (
    <g fill="none">
      <path d={d} stroke={INK} strokeWidth={w + 5} />
      <path d={d} stroke={fill} strokeWidth={w} />
    </g>
  );
}

export type Pose = 'stand' | 'cheer' | 'down';

/**
 * A small player in a helmet, facing right with feet at y = 12.
 * `stride` swings the legs between -1 and 1.
 */
export function Player({
  seat,
  stride = 0,
  pose = 'stand',
}: {
  seat: number;
  stride?: number;
  pose?: Pose;
}) {
  const color = seatColor(seat);
  // The second side wears white helmets, so the teams differ in more than color.
  const away = seat % 2 === 1;
  const swing = (stride * 4.5).toFixed(1);
  const back = (-stride * 4.5).toFixed(1);
  const cheer = pose === 'cheer';
  const down = pose === 'down';
  return (
    <g
      transform={down ? 'translate(2 4) rotate(80) translate(0 14)' : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={`M-4.5 3l${swing} 7h2.5M4.5 3l${back} 7h2.5`}
        fill="none"
        stroke={INK}
        strokeWidth={5}
      />
      {cheer ? (
        <Limb d="M-9 -9L-17 -20M9 -9L17 -20" />
      ) : (
        <Limb
          d={`M-9 -9l${(-4 - stride * 2.5).toFixed(1)} 8M9 -9l${(4 - stride * 2.5).toFixed(1)} 8`}
        />
      )}
      <rect x={-10.5} y={-2} width={21} height={8} rx={3} fill={INK} />
      <path d="M-11.5 1V-9q0-6 6-6h11q6 0 6 6V1Z" fill={color} stroke={INK} strokeWidth={2.8} />
      {/* Helmet, then the face inside it. */}
      <path
        d="M-14.5 -22a15.5 15.5 0 0 1 31 0v3q0 9-9 9h-13q-9 0-9-9Z"
        fill={away ? PAPER : color}
        stroke={INK}
        strokeWidth={2.8}
      />
      <path d="M-9.5 -29.5q9-8 20-1" fill="none" stroke={away ? color : PAPER} strokeWidth={3.6} />
      <path
        d="M-3 -26h12q5.5 0 5.5 5.5V-18q0 7-7 7H0q-7 0-7-7v-4q0-4 4-4Z"
        fill={PAPER}
        stroke={INK}
        strokeWidth={2.4}
      />
      {down ? (
        <path d="M-2 -22l4 4m0-4l-4 4M6.5 -22l4 4m0-4l-4 4" stroke={INK} strokeWidth={1.8} />
      ) : cheer ? (
        <path d="M-2.5 -20q2.5-4 5 0M6 -20q2.5-4 5 0" fill="none" stroke={INK} strokeWidth={2} />
      ) : (
        <path d="M0.5 -21.5v1.8M8.5 -21.5v1.8" stroke={INK} strokeWidth={3.6} />
      )}
      <path
        d={down ? 'M2 -14.5h5' : cheer ? 'M1.5 -16q3 4 6 0Z' : 'M2.5 -15.5q2 2 4 0'}
        fill={cheer ? INK : 'none'}
        stroke={INK}
        strokeWidth={1.7}
      />
    </g>
  );
}

export function Football({
  x,
  y,
  angle,
  size = 1,
}: {
  x: number;
  y: number;
  angle: number;
  size?: number;
}) {
  return (
    <g
      transform={`translate(${x} ${y}) rotate(${angle}) scale(${size})`}
      stroke={INK}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M-12 0C-7 -10 7 -10 12 0C7 10 -7 10 -12 0Z" fill="var(--z-wood)" strokeWidth={2.6} />
      <path d="M-4 0h8M-2 -2.4v4.8M2 -2.4v4.8" strokeWidth={1.8} />
    </g>
  );
}

/** A small drawing of a play, running up the card. */
export function Diagram({ play, mirror }: { play: number; mirror: number }) {
  const p = PLAYS[play];
  const at = ([dx, y]: readonly [number, number]) =>
    `${(mirror ? WIDE - y : y).toFixed(1)} ${(22 - Math.min(dx, 22) * 0.95).toFixed(1)}`;
  return (
    <svg className="fb-diagram" viewBox="-1 -2 38 32" aria-hidden="true">
      <path d="M0 22H36" stroke="var(--z-used)" strokeWidth={1.4} strokeLinecap="round" />
      {p.routes.map((route, k) => {
        if (!route.length) return null;
        const pts = [LINEUP[k + 1], ...route];
        const [ax, ay] = at(pts[pts.length - 2])
          .split(' ')
          .map(Number);
        const [bx, by] = at(pts[pts.length - 1])
          .split(' ')
          .map(Number);
        const a = Math.atan2(by - ay, bx - ax);
        const head = (o: number) =>
          `${(bx - 3.2 * Math.cos(a + o)).toFixed(1)} ${(by - 3.2 * Math.sin(a + o)).toFixed(1)}`;
        return (
          <path
            key={k}
            d={`M${pts.map(at).join('L')}M${head(0.6)}L${bx} ${by}L${head(-0.6)}`}
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={p.kind === 'run' ? 2.6 : 1.7}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        );
      })}
      {LINEUP.map((s, i) => {
        const [x, y] = at(s).split(' ');
        return <circle key={i} cx={x} cy={y} r={1.7} fill="var(--z-ink)" />;
      })}
    </svg>
  );
}

const LOOK_SPOTS = [
  [
    [16, 4],
    [20, 4],
    [6, 6],
    [30, 6],
    [12, 8],
    [24, 8],
    [18, 12],
  ],
  [
    [16, 4],
    [20, 4],
    [6, 7],
    [30, 7],
    [12, 7],
    [24, 5],
    [18, 17],
  ],
  [
    [16, 4],
    [20, 4],
    [6, 13],
    [30, 13],
    [12, 14],
    [24, 11],
    [18, 20],
  ],
];

export function LookDiagram({ look }: { look: number }) {
  return (
    <svg className="fb-diagram" viewBox="-1 -2 38 32" aria-hidden="true">
      <path d="M0 25H36" stroke="var(--z-used)" strokeWidth={1.4} strokeLinecap="round" />
      <circle cx={MID} cy={28.5} r={1.7} fill="var(--z-ink)" />
      {LOOK_SPOTS[look].map(([x, d]) => (
        <path
          key={`${x}-${d}`}
          d={`M${x - 1.8} ${23.2 - d}l3.6 3.6m0 -3.6l-3.6 3.6`}
          stroke="var(--z-ink)"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
