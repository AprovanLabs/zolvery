// Players, the ball, and sketched lines.
import { seatColor } from 'zolvery';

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

type P = readonly [number, number];
const f = (p: P) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
export const line = (pts: readonly P[]) => `M${pts.map(f).join('L')}`;

/** A line ending in an arrowhead. */
export function arrow(pts: readonly P[], head = 15) {
  const [ax, ay] = pts[pts.length - 2];
  const [bx, by] = pts[pts.length - 1];
  const a = Math.atan2(by - ay, bx - ax);
  const h = (o: number) => f([bx - head * Math.cos(a + o), by - head * Math.sin(a + o)]);
  return `${line(pts)}M${h(0.55)}L${f([bx, by])}L${h(-0.55)}`;
}

/** A sketched line in a side's color, outlined in ink. */
export function Stroke({
  d,
  seat,
  wide = false,
  dashed = false,
  faint = false,
}: {
  d: string;
  seat: number;
  wide?: boolean;
  dashed?: boolean;
  faint?: boolean;
}) {
  const w = wide ? 7 : 4.5;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={faint ? 0.45 : 1}>
      {dashed ? (
        <>
          <path d={d} stroke={INK} strokeWidth={7} strokeDasharray="9 9" />
          <path d={d} stroke={seatColor(seat)} strokeWidth={3} strokeDasharray="9 9" />
        </>
      ) : (
        <>
          <path d={d} stroke={INK} strokeWidth={w + 5} />
          <path d={d} stroke={seatColor(seat)} strokeWidth={w} />
        </>
      )}
    </g>
  );
}
