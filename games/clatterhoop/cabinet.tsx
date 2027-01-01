// The cabinet as the player sees it, looking up the lane.
import type { Point } from 'zolvery';
import { FLOOR, FLOOR_HOLE, FOOT, GUTTER, LIP, R, RAIL, RINGS, type Ring, START, W } from './alley';

const MID = W / 2;
const BOARD = 0.86;
const LANE = 0.95;
const BASE = FOOT * BOARD;
const RAMP = BASE + 18;
/** Near end of the lane. */
const EDGE = START + 30;

/** How wide things look at depth `y`. */
const scaleAt = (y: number) =>
  y <= FOOT ? 0.9 + (0.06 * y) / FOOT : 0.96 + (0.24 * Math.max(0, y - LIP)) / (EDGE - LIP);

/** Where a point of the alley shows on screen. */
function see(x: number, y: number): Point {
  const sx = MID + (x - MID) * scaleAt(y);
  if (y <= FOOT) return [sx, y * BOARD];
  if (y <= LIP) return [sx, BASE + ((y - FOOT) / (LIP - FOOT)) * (RAMP - BASE)];
  return [sx, RAMP + (y - LIP) * LANE];
}

const pt = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const flat = (ps: readonly Point[], close = true) => `M${ps.map(pt).join('L')}${close ? 'Z' : ''}`;
const path = (ps: readonly Point[], close = false) =>
  flat(
    ps.map(([x, y]) => see(x, y)),
    close,
  );
/** A path with its corners rounded off. */
function smooth(ps: readonly Point[], close = false) {
  const s = ps.map(([x, y]) => see(x, y));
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

const BOTTOM = see(0, EDGE)[1];
export const VIEW = { x: -14, y: -44, w: W + 28, h: BOTTOM + 24 + 44 };

const INK = 'var(--z-ink)';
const WOOD = '#f3dcb8';
const GRAIN = '#e2c49a';
const DARK = '#cf9c68';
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

const floor: Point[] = [[0, 0], [W, 0], ...GUTTER.slice().reverse()];
const FLOOR_FILL = path(floor, true);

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
  if (g.points === 100) return [g.at[0], g.at[1] - g.r - 17];
  if (g.closed) return [g.at[0], g.at[1] - 9];
  return [g.at[0], g.at[1] + g.r - (g.points === 20 ? 47 : 51)];
}

function Hole({ at, r = 11 }: { at: Point; r?: number }) {
  const [x, y] = see(at[0], at[1]);
  return <ellipse cx={x} cy={y} rx={r * scaleAt(at[1])} ry={r * BOARD * 0.9} fill={INK} />;
}

function Label({ at, n, size }: { at: Point; n: number; size: number }) {
  const [x, y] = see(at[0], at[1]);
  return (
    <text
      className="hoop-number"
      x={x}
      y={y}
      fontSize={size}
      textAnchor="middle"
      dominantBaseline="central"
    >
      {n}
    </text>
  );
}

/** A rim with some thickness. */
function Rim({ d }: { d: string }) {
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} transform="translate(0 5)" stroke={INK} strokeWidth={9} />
      <path d={d} stroke={INK} strokeWidth={9} />
      <path d={d} stroke="var(--z-paper)" strokeWidth={3.5} />
    </g>
  );
}

const side = (x: number, out: number, y: number, dy = 0): Point => {
  const [sx, sy] = see(x, y);
  return [sx + out * scaleAt(y), sy + dy];
};

const [tx, ty] = side(W, 16, 0, -22);
const [bx, by] = side(W - RAIL, 14, EDGE, 16);
// The body widens on the right to hold the return chute.
const SHELL = `M${W - tx} ${ty + 24}Q${W - tx} ${ty - 14} ${MID} ${ty - 16}Q${tx} ${ty - 14} ${tx} ${ty + 24}L${(
  [
    side(W, 16, FOOT, 6),
    side(W - RAIL, 52, LIP + 40),
    side(W - RAIL, 46, EDGE, 16),
    [W - bx, by],
    side(RAIL, -14, LIP + 30),
    side(0, -16, FOOT, 6),
  ] as Point[]
)
  .map(pt)
  .join('L')}Z`;

const WELL = path(
  [
    [0, FOOT - 52],
    [W, FOOT - 52],
    [W, FOOT],
    [W - RAIL, LIP],
    [RAIL, LIP],
    [0, FOOT],
  ],
  true,
);
const strip = (a: number, b: number) =>
  path(
    [
      [RAIL, a],
      [W - RAIL, a],
      [W - RAIL, b],
      [RAIL, b],
    ],
    true,
  );
const DECK = strip(LIP, EDGE);
const HUMP = strip(LIP, LIP + 40);

function Cabinet() {
  return (
    <g strokeLinejoin="round">
      <path d={SHELL} fill="var(--z-deep)" stroke={INK} strokeWidth={4} />
      <path d={WELL} fill={PIT} stroke={INK} strokeWidth={3} />
      <path d={DECK} fill={WOOD} />
      {[1, 2, 3, 4, 5].map((i) => {
        const x = RAIL + ((W - 2 * RAIL) / 6) * i;
        return (
          <path
            key={i}
            d={path([
              [x, LIP + 40],
              [x, EDGE],
            ])}
            stroke={GRAIN}
            strokeWidth={2}
          />
        );
      })}
      <path d={HUMP} fill={DARK} stroke={INK} strokeWidth={3} />
      {[13, 26].map((d) => (
        <path
          key={d}
          d={path([
            [RAIL + 8, LIP + d],
            [W - RAIL - 8, LIP + d],
          ])}
          stroke={WOOD}
          strokeOpacity={0.6}
          strokeWidth={2.5}
        />
      ))}
      {[-56, 0, 56].map((i) => (
        <path
          key={i}
          d={path([
            [MID + i - 10, 612],
            [MID + i, 598],
            [MID + i + 10, 612],
          ])}
          fill="none"
          stroke={DARK}
          strokeWidth={5}
          strokeLinecap="round"
        />
      ))}
      <path d={DECK} fill="none" stroke={INK} strokeWidth={3} />
      <path
        d={path([
          [RAIL, LIP],
          [W - RAIL, LIP],
        ])}
        stroke={INK}
        strokeWidth={8}
        strokeLinecap="round"
      />
      <path
        d={path([
          [RAIL + 2, LIP],
          [W - RAIL - 2, LIP],
        ])}
        stroke="var(--z-paper)"
        strokeWidth={3}
        strokeLinecap="round"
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
        const hole: Point = [g.hole[0], g.hole[1] + (g.closed ? 4 : 2)];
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

// The return chute runs down the right of the lane.
const CHUTE: [Point, Point] = [side(W - RAIL, 27, LIP + 52), side(W - RAIL, 24, EDGE - 6)];

/** Balls still to come, waiting in the chute beside the lane. */
export function Tray({ left, color }: { left: number; color: string }) {
  const n = Math.min(8, left);
  const [[x0, y0], [x1, y1]] = CHUTE;
  const d = `M${x0} ${y0}L${x1} ${y1}`;
  return (
    <g strokeLinecap="round">
      <path d={d} stroke={INK} strokeWidth={32} />
      <path d={d} stroke={PIT} strokeWidth={25} />
      {Array.from({ length: n }, (_, i) => {
        const k = 1 - i / 7.4;
        return (
          <circle
            key={i}
            cx={x0 + (x1 - x0) * k}
            cy={y0 + (y1 - y0) * k}
            r={10}
            fill={color}
            stroke={INK}
            strokeWidth={3}
          />
        );
      })}
    </g>
  );
}

/** A ball at (x, y), `z` above the surface. `size` shrinks it into a hole. */
export function HoopBall({
  x,
  y,
  z = 0,
  color,
  size = 1,
}: {
  x: number;
  y: number;
  z?: number;
  color: string;
  size?: number;
}) {
  const [sx, sy] = see(x, y);
  const k = scaleAt(y) * (1.1 + (0.15 * Math.max(0, y - LIP)) / (START - LIP));
  const r = R * k * size * (1 + z / 220);
  const up = z * 1.2 * k;
  return (
    <g pointerEvents="none">
      <ellipse
        cx={sx + 2}
        cy={sy + R * k * 0.6}
        rx={R * k * size * (1 - z / 300)}
        ry={R * k * 0.45 * size}
        fill={INK}
        opacity={z > 0 ? 0.24 : 0.16}
      />
      <g transform={`translate(${sx.toFixed(1)} ${(sy - up).toFixed(1)})`}>
        <circle r={r} fill={color} stroke={INK} strokeWidth={3.2 * Math.max(0.5, size)} />
        <circle cx={-r * 0.34} cy={-r * 0.36} r={r * 0.24} fill="#fff" opacity={0.85} />
      </g>
    </g>
  );
}

/** A dotted guide up the lane. */
export function Guide({ lean, far }: { lean: number; far: number }) {
  const ps: Point[] = [];
  for (let d = 36; d <= far; d += 28) ps.push(see(MID + lean * d, START - d));
  return (
    <g pointerEvents="none">
      {ps.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={5.5 - (2.5 * i) / ps.length}
          fill="var(--z-paper)"
          stroke={INK}
          strokeWidth={2.5}
        />
      ))}
    </g>
  );
}

/** Where the last ball came down. */
export function Mark({ at }: { at: Point }) {
  const [x, y] = see(at[0], at[1]);
  return (
    <ellipse
      cx={x}
      cy={y}
      rx={10}
      ry={8.5}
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
  const x = 30;
  const hi = RAMP + 64;
  const h = BOTTOM - hi;
  return (
    <g pointerEvents="none">
      <rect x={x - 11} y={hi} width={22} height={h} rx={11} fill="var(--z-paper)" />
      <clipPath id="hoop-gauge">
        <rect x={x - 11} y={hi} width={22} height={h} rx={11} />
      </clipPath>
      <rect
        x={x - 11}
        y={BOTTOM - h * power}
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
          d={`M${x - 17} ${BOTTOM - h * last}h34`}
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
  const [x, y] = see(at[0], at[1]);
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
