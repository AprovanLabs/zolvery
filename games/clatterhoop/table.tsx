// The alley seen flat from above, in the same units as the rules.
import type { Point } from 'zolvery';
import { FLOOR, FLOOR_HOLE, FOOT, GUTTER, LIP, R, RAIL, RINGS, type Ring, START, W } from './alley';

const MID = W / 2;
/** Near end of the lane. */
const EDGE = START + 30;
const TOP = -16;
const RIM = 16;

const pt = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const flat = (ps: readonly Point[], close = true) => `M${ps.map(pt).join('L')}${close ? 'Z' : ''}`;
/** A path with its corners rounded off. */
function smooth(s: readonly Point[], close = false) {
  const n = s.length;
  const half = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (close) {
    let d = `M${pt(half(s[n - 1], s[0]))}`;
    for (let i = 0; i < n; i++) d += `Q${pt(s[i])} ${pt(half(s[i], s[(i + 1) % n]))}`;
    return `${d}Z`;
  }
  let d = `M${pt(s[0])}`;
  for (let i = 1; i < n - 1; i++) d += `Q${pt(s[i])} ${pt(half(s[i], s[i + 1]))}`;
  return `${d}L${pt(s[n - 1])}`;
}

export const VIEW = {
  x: -RIM - 4,
  y: TOP - RIM - 4,
  w: W + 2 * RIM + 8,
  h: EDGE - TOP + 2 * RIM + 8,
};

const INK = 'var(--z-ink)';
const WOOD = '#f6e0bd';
const GRAIN = '#b98550';
const DARK = '#d9a877';
const PIT = '#4a4a52';

/** The area inside a ring. */
function inside(i: number): Point[] {
  const g = RINGS[i];
  if (g.closed || i === RINGS.length - 1) return g.rim;
  const inner = RINGS[i - 1];
  const a = g.rim[g.rim.length - 1];
  const b = g.rim[0];
  const from = inner.rim.findIndex((p) => p[0] === a[0] && p[1] === a[1]);
  const to = inner.rim.findIndex((p) => p[0] === b[0] && p[1] === b[1]);
  return [...g.rim, ...inner.rim.slice(to, from + 1).reverse()];
}
const FILLS = RINGS.map((_, i) => smooth(inside(i), true));
const RIMS = RINGS.map((g) => smooth(g.rim, g.closed));

const FLOOR_FILL = flat([[0, TOP], [W, TOP], ...GUTTER.slice().reverse()]);

const tone = (g: Ring) =>
  g.points === 100
    ? 'var(--z-gold)'
    : g.points === 50
      ? 'var(--z-accent)'
      : g.points === 40
        ? 'color-mix(in srgb, var(--z-accent) 62%, white)'
        : g.points === 30
          ? 'color-mix(in srgb, var(--z-accent) 30%, white)'
          : 'var(--z-paper)';

/** Where each ring's number sits. */
function labelAt(g: Ring): Point {
  if (g.points === 100) return [g.at[0], g.at[1] - g.r - 20];
  if (g.closed) return [g.at[0], g.at[1] - 9];
  return [g.at[0], g.at[1] + g.r - (g.points === 20 ? 47 : 51)];
}

function Hole({ at, r = 11 }: { at: Point; r?: number }) {
  return <circle cx={at[0]} cy={at[1]} r={r} fill={INK} />;
}

function Label({ at, n, size }: { at: Point; n: number; size: number }) {
  return (
    <text
      className="hoop-number"
      x={at[0]}
      y={at[1]}
      fontSize={size}
      textAnchor="middle"
      dominantBaseline="central"
    >
      {n}
    </text>
  );
}

function Rim({ d }: { d: string }) {
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} stroke={INK} strokeWidth={9} />
      <path d={d} stroke="var(--z-paper)" strokeWidth={3.5} />
    </g>
  );
}

const LANE = W - 2 * RAIL;
const HUMP = 40;
const SHELL = flat([
  [-RIM, TOP - RIM],
  [W + RIM, TOP - RIM],
  [W + RIM, LIP + RIM],
  [W - RAIL + RIM, LIP + RIM],
  [W - RAIL + RIM, EDGE + RIM],
  [RAIL - RIM, EDGE + RIM],
  [RAIL - RIM, LIP + RIM],
  [-RIM, LIP + RIM],
]);

function Cabinet() {
  return (
    <g strokeLinejoin="round">
      <path d={SHELL} fill="var(--z-deep)" stroke={INK} strokeWidth={4} />
      <rect
        x={0}
        y={FOOT - 52}
        width={W}
        height={LIP - FOOT + 52}
        fill={PIT}
        stroke={INK}
        strokeWidth={3}
      />
      <rect x={RAIL} y={LIP} width={LANE} height={EDGE - LIP} fill={WOOD} />
      <path
        d={[1, 2, 3, 4, 5].map((i) => `M${RAIL + (LANE / 6) * i} ${LIP + HUMP}V${EDGE}`).join('')}
        stroke={GRAIN}
        strokeOpacity={0.3}
        strokeWidth={2}
      />
      <rect x={RAIL} y={LIP} width={LANE} height={HUMP} fill={DARK} stroke={INK} strokeWidth={3} />
      <path
        d={[13, 26].map((d) => `M${RAIL + 8} ${LIP + d}H${W - RAIL - 8}`).join('')}
        stroke={WOOD}
        strokeOpacity={0.6}
        strokeWidth={2.5}
      />
      <path
        d={[-56, 0, 56].map((i) => `M${MID + i - 10} 612l10 -14l10 14`).join('')}
        fill="none"
        stroke={DARK}
        strokeWidth={5}
        strokeLinecap="round"
      />
      <rect
        x={RAIL}
        y={LIP}
        width={LANE}
        height={EDGE - LIP}
        fill="none"
        stroke={INK}
        strokeWidth={3}
      />
    </g>
  );
}

/** The alley, with ring `lit` picked out. */
export function Alley({ lit }: { lit: number | null }) {
  const order = RINGS.map((_, i) => i).reverse();
  return (
    <g>
      <Cabinet />
      <path
        d={FLOOR_FILL}
        fill={lit === -1 ? 'var(--z-tint)' : 'var(--z-soft)'}
        stroke={INK}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Label at={[78, FOOT - 62]} n={FLOOR} size={20} />
      <Label at={[W - 78, FOOT - 62]} n={FLOOR} size={20} />
      <Hole at={FLOOR_HOLE} r={12} />
      {order.map((i) => (
        <path key={i} d={FILLS[i]} fill={lit === i ? 'var(--z-good)' : tone(RINGS[i])} />
      ))}
      {order.map((i) => {
        const g = RINGS[i];
        const hole: Point = [g.hole[0], g.hole[1] + (g.closed ? 2 : 0)];
        return (
          <g key={i}>
            <Hole at={hole} r={g.closed ? 9 : 10} />
            <Label at={labelAt(g)} n={g.points} size={g.closed ? 19 : g.points === 20 ? 21 : 24} />
            <Rim d={RIMS[i]} />
          </g>
        );
      })}
    </g>
  );
}

/** Balls still to come, waiting in the chute beside the lane. */
export function Tray({ left, color }: { left: number; color: string }) {
  const n = Math.min(8, left);
  const x = W - 40;
  const y0 = LIP + 50;
  const y1 = EDGE - 4;
  const d = `M${x} ${y0}V${y1}`;
  return (
    <g strokeLinecap="round">
      <path d={d} stroke={INK} strokeWidth={34} />
      <path d={d} stroke={PIT} strokeWidth={27} />
      {Array.from({ length: n }, (_, i) => (
        <circle key={i} cx={x} cy={y1 - i * 28} r={11} fill={color} stroke={INK} strokeWidth={3} />
      ))}
    </g>
  );
}

/** A ball at (x, y). It grows a little `z` above the surface, and `size` shrinks it into a hole. */
export function HoopBall({
  x,
  y,
  z = 0,
  color,
  size = 1,
  trail,
}: {
  x: number;
  y: number;
  z?: number;
  color: string;
  size?: number;
  trail?: Point[];
}) {
  const r = R * 1.1 * size * (1 + Math.min(0.5, z / 160));
  return (
    <g pointerEvents="none">
      {trail?.map(([a, b], i) => (
        <circle
          key={i}
          cx={a}
          cy={b}
          r={6 - i}
          fill={color}
          stroke={INK}
          strokeWidth={2}
          opacity={0.8 - i * 0.15}
        />
      ))}
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={color}
        stroke={INK}
        strokeWidth={3.2 * Math.max(0.5, size)}
      />
      <circle
        cx={x}
        cy={y}
        r={r * 0.55}
        fill="none"
        stroke={INK}
        strokeOpacity={0.3}
        strokeWidth={2.2}
      />
    </g>
  );
}

/** A dotted guide up the lane. */
export function Guide({ lean, far }: { lean: number; far: number }) {
  const ps: Point[] = [];
  for (let d = 36; d <= far; d += 28) ps.push([MID + lean * d, START - d]);
  return (
    <g pointerEvents="none">
      {ps.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={5} fill="var(--z-paper)" stroke={INK} strokeWidth={2.5} />
      ))}
    </g>
  );
}

/** Where the last ball came down. */
export function Mark({ at }: { at: Point }) {
  return (
    <circle
      cx={at[0]}
      cy={at[1]}
      r={11}
      fill="none"
      stroke={INK}
      strokeOpacity={0.5}
      strokeWidth={2.5}
      strokeDasharray="4 4"
      pointerEvents="none"
    />
  );
}

/** The keyboard's power meter, left of the lane. */
export function Gauge({ power, last }: { power: number; last: number | null }) {
  const x = 40;
  const hi = LIP + 40;
  const h = EDGE - hi;
  return (
    <g pointerEvents="none">
      <rect x={x - 11} y={hi} width={22} height={h} rx={11} fill="var(--z-paper)" />
      <clipPath id="hoop-gauge">
        <rect x={x - 11} y={hi} width={22} height={h} rx={11} />
      </clipPath>
      <rect
        x={x - 11}
        y={EDGE - h * power}
        width={22}
        height={h * power}
        fill="var(--z-accent)"
        clipPath="url(#hoop-gauge)"
      />
      <rect
        x={x - 11}
        y={hi}
        width={22}
        height={h}
        rx={11}
        fill="none"
        stroke={INK}
        strokeWidth={3}
      />
      {last !== null && (
        <path
          d={`M${x - 17} ${EDGE - h * last}h34`}
          stroke={INK}
          strokeWidth={4}
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

/** Points just won, rising from the hole. */
export function Won({ at, points }: { at: Point; points: number }) {
  const [x, y] = at;
  return (
    <g
      transform={`translate(${Math.max(80, Math.min(W - 80, x))} ${Math.max(40, y - 34)})`}
      pointerEvents="none"
    >
      <text
        className="hoop-won"
        data-big={points >= 100 || undefined}
        textAnchor="middle"
        dominantBaseline="central"
      >
        +{points}
      </text>
    </g>
  );
}
