// Draws the lane, the pins, and the ball as seen from behind the bowler.
import type { ReactNode } from 'react';
import { clampTo } from 'zolvery';
import { BALL, GUTTER, gutterAt, HALF, HEAD, PIN, PIT, pathX, SPOTS, type Throw, up } from './lane';
import type { Camera, Seen, SeenPin } from './show';

const INK = 'var(--z-ink)';
const WOOD = '#f3d6a8';
const BOARD = '#e8c493';
const DARK = '#9a6a45';
const EDGE = '#c79a6b';
const CHANNEL = '#8d8a94';
const CHANNEL_DEEP = '#6f6c78';
const ROOM = '#3b3a45';
const BACK = '#26252d';
const RED = '#e2483d';

const WALL = HALF + GUTTER;
const PITCH = 2 * WALL + 16;
const MASK = HEAD - 40;
const TOP = 74;

const n1 = (v: number) => Math.round(v * 10) / 10;
type P3 = [number, number, number?];

function poly(c: Camera, pts: P3[]) {
  return pts
    .map(([x, y, z]) => {
      const [sx, sy] = c.at(x, y, z ?? 0);
      return `${n1(sx)},${n1(sy)}`;
    })
    .join(' ');
}

const floor = (c: Camera, x0: number, x1: number, y0: number, y1: number) =>
  poly(c, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);

const face = (c: Camera, x0: number, x1: number, y: number, z0: number, z1: number) =>
  poly(c, [
    [x0, y, z0],
    [x1, y, z0],
    [x1, y, z1],
    [x0, y, z1],
  ]);

const side = (c: Camera, x: number, y0: number, y1: number, z0: number, z1: number) =>
  poly(c, [
    [x, y0, z0],
    [x, y1, z0],
    [x, y1, z1],
    [x, y0, z1],
  ]);

const ARROWS = [-3, -2, -1, 0, 1, 2, 3];

/** The alley: this lane, its neighbors, and the wall behind the pins. */
export function Alley({ c }: { c: Camera }) {
  const near = c.near;
  const from = Math.max(0, near);
  const line = clampTo(c.w / 260, 1.5, 2.5);
  const out: ReactNode[] = [];
  const back = PIT + 30;
  const [, pitY] = c.at(0, back);
  const reach = Math.ceil(c.w / 2 / (PITCH * c.at(0, PIT)[2])) + 1;

  out.push(<rect key="bg" width={c.w} height={c.h} fill={ROOM} />);
  out.push(<rect key="back" y={0} width={c.w} height={pitY + 2} fill={BACK} />);
  const [, edgeY] = c.at(0, PIT);
  out.push(<rect key="floor" y={edgeY} width={c.w} height={c.h} fill={EDGE} />);

  for (let k = -reach; k <= reach; k++) {
    const o = k * PITCH;
    const main = k === 0;
    out.push(
      <g key={`l${k}`}>
        <polygon points={floor(c, o - WALL, o + WALL, from, PIT)} fill={CHANNEL} />
        {[-1, 1].map((d) => (
          <polygon
            key={d}
            points={floor(c, o + d * (HALF + 5), o + d * (HALF + 15), from, PIT)}
            fill={CHANNEL_DEEP}
          />
        ))}
        <polygon points={floor(c, o - HALF, o + HALF, from, PIT)} fill={WOOD} />
        {main &&
          [-4, -2, 0, 2, 4].map((b) => (
            <polygon
              key={b}
              points={floor(c, (b - 0.5) * 10.5, (b + 0.5) * 10.5, from, PIT)}
              fill={BOARD}
              opacity={0.55}
            />
          ))}
        <polygon points={floor(c, o - PITCH / 2, o + PITCH / 2, PIT, back)} fill={BACK} />
        {[-1, 1].map((d) => (
          <polyline
            key={d}
            points={poly(c, [
              [o + d * HALF, from],
              [o + d * HALF, PIT],
            ])}
            fill="none"
            stroke={INK}
            strokeWidth={main ? line : line * 0.6}
            opacity={main ? 1 : 0.5}
          />
        ))}
        {[-1, 1].map((d) => (
          <polyline
            key={d}
            points={poly(c, [
              [o + d * WALL, from],
              [o + d * WALL, PIT],
            ])}
            fill="none"
            stroke={INK}
            strokeWidth={main ? line : line * 0.6}
            opacity={main ? 1 : 0.5}
          />
        ))}
      </g>,
    );
  }

  // Arrows and dots on the lane.
  for (const a of ARROWS) {
    const x = a * 13;
    const y = 330 - Math.abs(a) * 30;
    if (y < from) continue;
    out.push(
      <polygon
        key={`a${a}`}
        points={poly(c, [
          [x, y + 60],
          [x + 3.2, y],
          [x - 3.2, y],
        ])}
        fill={DARK}
      />,
    );
  }
  for (const a of [-2, -1, 0, 1, 2]) {
    if (from > 120) break;
    const [x, y, s] = c.at(a * 13, 130);
    out.push(<ellipse key={`d${a}`} cx={x} cy={y} rx={1.8 * s} ry={0.8 * s} fill={DARK} />);
  }
  SPOTS.forEach(([px, py], i) => {
    const [x, y, s] = c.at(px, py);
    out.push(
      <ellipse key={`s${i}`} cx={x} cy={y} rx={2.4 * s} ry={1 * s} fill={DARK} opacity={0.6} />,
    );
  });

  if (near < 0) {
    out.push(<polygon key="ap" points={floor(c, -3000, 3000, near, 0)} fill="#e6c193" />);
    const [, fy] = c.at(0, 0);
    out.push(
      <line key="foul" x1={0} x2={c.w} y1={fy} y2={fy} stroke={RED} strokeWidth={line * 2} />,
    );
  }

  // Walls beside each pin deck, farthest first.
  const order = Array.from({ length: 2 * reach + 1 }, (_, i) => i - reach).sort(
    (a, b) => Math.abs(b) - Math.abs(a),
  );
  for (const k of order) {
    const o = k * PITCH;
    for (const d of [-1, 1]) {
      const x = o + d * WALL;
      if (x * d < 0) continue;
      out.push(
        <polygon
          key={`w${k}${d}`}
          points={side(c, x, MASK, back, 0, TOP)}
          fill="#55535f"
          stroke={INK}
          strokeWidth={line * 0.7}
          strokeLinejoin="round"
        />,
      );
    }
  }

  return <g>{out}</g>;
}

/** The panels over the pins, drawn in front of them. */
export function Mask({ c, accent }: { c: Camera; accent: string }) {
  const line = clampTo(c.w / 260, 1.5, 2.5);
  const [, maskY] = c.at(0, MASK, TOP);
  const reach = Math.ceil(c.w / 2 / (PITCH * c.at(0, MASK)[2])) + 1;
  const band = (o: number, z: number, rise: number, t: number) =>
    poly(c, [
      [o - PITCH / 2, MASK, z],
      [o, MASK, z + rise],
      [o + PITCH / 2, MASK, z],
      [o + PITCH / 2, MASK, z + t],
      [o, MASK, z + rise + t],
      [o - PITCH / 2, MASK, z + t],
    ]);
  return (
    <g>
      <rect width={c.w} height={Math.max(0, maskY)} fill="#f4efe6" />
      {Array.from({ length: 2 * reach + 1 }, (_, i) => i - reach).map((k) => {
        const o = k * PITCH;
        return (
          <g key={k}>
            <polygon points={band(o, TOP + 10, 16, 9)} fill={k === 0 ? accent : '#d9d3c8'} />
            <polygon points={band(o, TOP + 25, 16, 4)} fill={k === 0 ? ROOM : '#e6e1d8'} />
            <polygon
              points={face(c, o - PITCH / 2, o + PITCH / 2, MASK, TOP, TOP + 5)}
              fill={ROOM}
            />
            <polyline
              points={poly(c, [
                [o + PITCH / 2, MASK, TOP],
                [o + PITCH / 2, MASK, 2000],
              ])}
              stroke={INK}
              strokeWidth={line}
            />
          </g>
        );
      })}
      <line x1={0} x2={c.w} y1={maskY} y2={maskY} stroke={INK} strokeWidth={line} />
    </g>
  );
}

/** A pin standing on the origin, 38 tall. */
export const PIN_SHAPE =
  'M-3.2 0C-5 -4 -6.4 -8 -6.4 -12C-6.4 -17 -2.6 -21 -2.6 -26C-2.6 -29 -3.6 -30.5 -3.6 -33.5C-3.6 -36.5 -2 -38 0 -38C2 -38 3.6 -36.5 3.6 -33.5C3.6 -30.5 2.6 -29 2.6 -26C2.6 -21 6.4 -17 6.4 -12C6.4 -8 5 -4 3.2 0Z';

function PinBody({ stroke }: { stroke: number }) {
  return (
    <>
      <path d={PIN_SHAPE} fill="#fff" />
      <path
        d="M2 0C3.6 -5 4 -9 3.8 -13C3.6 -16 2.4 -19 1.6 -21C4 -18.5 6.4 -15.5 6.4 -12C6.4 -8 5 -4 3.2 0Z"
        fill="#dcdde4"
      />
      <path d="M-2.75 -27.6H2.75L2.65 -25.4H-2.65ZM-2.75 -24H2.75L3.3 -21.8H-3.3Z" fill={RED} />
      <path d={PIN_SHAPE} fill="none" stroke={INK} strokeWidth={stroke} strokeLinejoin="round" />
    </>
  );
}

/** Pins are drawn a little larger than life so they read from afar. */
const PIN_SIZE = 1.12;

export function Pin({ c, p }: { c: Camera; p: SeenPin }) {
  const px = p.age < 0 ? p.x : clampTo(p.x, -WALL + 14, WALL - 14);
  const [x, y, s] = c.at(px, p.y, -4 * p.low - 30 * p.sunk);
  const k = s * PIN_SIZE;
  const stroke = clampTo(1.6 / k, 0.7, 1.8);
  const fade = p.sunk > 0 ? 1 - p.sunk : 1;
  if (p.age < 0) {
    return (
      <g transform={`translate(${n1(x)} ${n1(y)}) scale(${k.toFixed(3)})`}>
        <ellipse rx={6} ry={2.2} fill={INK} opacity={0.18} />
        <g transform={p.rock ? `rotate(${n1(p.rock)})` : undefined}>
          <PinBody stroke={stroke} />
        </g>
      </g>
    );
  }
  const hard = clampTo(p.hard / 1000, 0.2, 1);
  const fall = clampTo(p.age / (0.16 - hard * 0.08), 0, 1);
  const dir = Math.abs(p.dx) > 0.12 ? Math.sign(p.dx) : p.i % 2 ? 1 : -1;
  // How much of the fall goes across the picture.
  const across = clampTo(Math.abs(p.dx) * 1.3 + 0.25, 0.3, 1);
  const rest = dir * (p.dy > 0 ? 20 + 70 * across : 160 - 70 * across);
  const air = 0.2 + hard * 0.35;
  const u = clampTo(p.age / air, 0, 1);
  const hop = 4 * u * (1 - u) * (5 + hard * 26);
  const turns = hard > 0.8 ? 360 : 0;
  const spin = rest * fall + dir * turns * u;
  const squash = 1 - (1 - across) * 0.45 * fall;
  const lift = 6 + 10 * (1 - fall) + hop;
  return (
    <g transform={`translate(${n1(x)} ${n1(y)}) scale(${k.toFixed(3)})`} opacity={fade}>
      <ellipse rx={12} ry={3.5} fill={INK} opacity={0.16 * (1 - p.sunk)} />
      <g
        transform={`translate(0 ${n1(-lift)}) rotate(${n1(spin)}) scale(1 ${squash.toFixed(2)}) translate(0 16)`}
      >
        <PinBody stroke={stroke} />
      </g>
    </g>
  );
}

export function BallArt({
  c,
  b,
  color,
  hook = 0,
  held = false,
}: {
  c: Camera;
  b: Seen;
  color: string;
  hook?: number;
  held?: boolean;
}) {
  if (b.sunk >= 1) return null;
  const [x, y, s] = c.at(b.x, b.y, -5 * b.low - 24 * b.sunk);
  const r = BALL * s * 1.05;
  const stroke = clampTo(r / 9, 1.5, 3);
  // Finger holes roll up over the ball and drift with the hook.
  const u = (((b.y / 90 + 0.55) % 1) + 1) % 1;
  const a = (u - 0.5) * Math.PI;
  const holes = [{ dy: -Math.sin(a) * 0.75, dx: (hook / 100) * Math.sin(a) * 0.5, q: Math.cos(a) }];
  return (
    <g data-ball="" transform={`translate(${n1(x)} ${n1(y)})`} opacity={1 - b.sunk}>
      <ellipse rx={r * 0.95} ry={r * 0.3} fill={INK} opacity={0.25} />
      <g transform={`translate(0 ${n1(-r)})`}>
        {held && <circle r={r + 7} fill="none" stroke="var(--z-hold)" strokeWidth={4} />}
        <circle r={r} fill={color} />
        <path
          d={`M${r * 0.2} ${r * 0.98}A${r} ${r} 0 0 0 ${r * 0.9} ${-r * 0.44}A${r * 1.15} ${r * 1.15} 0 0 1 ${r * 0.2} ${r * 0.98}Z`}
          fill={INK}
          opacity={0.16}
        />
        <ellipse
          cx={-r * 0.42}
          cy={-r * 0.45}
          rx={r * 0.24}
          ry={r * 0.14}
          transform={`rotate(-40 ${-r * 0.42} ${-r * 0.45})`}
          fill="#fff"
          opacity={0.75}
        />
        {holes.map((h, i) =>
          h.q > 0.25 ? (
            <g
              key={i}
              transform={`translate(${n1(h.dx * r)} ${n1(h.dy * r)}) scale(1 ${h.q.toFixed(2)}) rotate(${-35 - hook * 0.3})`}
              fill={INK}
            >
              <circle cx={-r * 0.16} cy={-r * 0.14} r={r * 0.11} />
              <circle cx={r * 0.16} cy={-r * 0.14} r={r * 0.11} />
              <circle cy={r * 0.22} r={r * 0.14} />
            </g>
          ) : null,
        )}
        <circle r={r} fill="none" stroke={INK} strokeWidth={stroke} />
      </g>
    </g>
  );
}

/** Where a throw first meets a pin or leaves the lane. */
export function meet(t: Throw, rack: number): { y: number; pin: number; gutter: boolean } {
  const g = gutterAt(t);
  if (g >= 0 && g < HEAD) return { y: g, pin: -1, gutter: true };
  const end = g >= 0 ? g : PIT;
  for (let y = HEAD - 20; y <= end; y += 2) {
    const x = pathX(t, y);
    for (let i = 0; i < 10; i++) {
      if (!up(rack, i)) continue;
      const dx = SPOTS[i][0] - x;
      const dy = SPOTS[i][1] - y;
      if (dx * dx + dy * dy < (BALL + PIN) ** 2) return { y, pin: i, gutter: false };
    }
  }
  return { y: Math.min(end, HEAD + 90), pin: -1, gutter: g >= 0 };
}

/** The way a throw will go, drawn on the lane. */
export function Guide({
  c,
  t,
  rack,
  faint,
}: {
  c: Camera;
  t: Throw;
  rack: number;
  faint?: boolean;
}) {
  const m = meet(t, rack);
  const pts: P3[] = [];
  for (let y = 0; y < m.y; y += 25) pts.push([pathX(t, y), y]);
  const ex = pathX(t, m.y);
  pts.push([ex, m.y]);
  const line = poly(c, pts);
  const [x, y, s] = c.at(ex, m.y);
  const tone = m.gutter ? 'var(--z-bad)' : 'var(--z-hold)';
  const w = clampTo(c.w / 130, 3, 4.5);
  return (
    <g opacity={faint ? 0.6 : 1} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <polyline points={line} stroke={INK} strokeWidth={w + 3} opacity={0.55} />
      <polyline
        points={line}
        stroke={tone}
        strokeWidth={w}
        strokeDasharray={`${w * 2.2} ${w * 2.4}`}
      />
      <ellipse
        cx={x}
        cy={y}
        rx={BALL * s}
        ry={BALL * s * 0.45}
        fill={tone}
        fillOpacity={0.5}
        stroke={INK}
        strokeWidth={2}
      />
    </g>
  );
}

/** A burst where the ball meets the pins, `age` seconds on. */
export function Burst({
  c,
  x,
  y,
  age,
  big,
}: {
  c: Camera;
  x: number;
  y: number;
  age: number;
  big: boolean;
}) {
  const u = age / 0.22;
  if (u < 0 || u >= 1) return null;
  const [sx, sy, s] = c.at(x, y, 14);
  const r0 = (16 + 26 * u) * s;
  const r1 = r0 + (big ? 12 : 7) * s * (1 - u);
  const rays = big ? 7 : 5;
  let d = '';
  for (let i = 0; i < rays; i++) {
    const a = Math.PI * (1.08 + (i / (rays - 1)) * 0.84);
    const ca = Math.cos(a);
    const sa = Math.sin(a) * 0.8;
    d += `M${n1(sx + ca * r0)} ${n1(sy + sa * r0)}L${n1(sx + ca * r1)} ${n1(sy + sa * r1)}`;
  }
  return (
    <path
      d={d}
      fill="none"
      stroke="var(--z-hold)"
      strokeWidth={4}
      strokeLinecap="round"
      opacity={1 - u * u}
    />
  );
}

/** The rack seen from above, as on the screen over a lane. */
export function Rack({ rack, size = 64 }: { rack: number; size?: number }) {
  return (
    <svg
      className="bowl-rack"
      viewBox="-60 -50 120 104"
      width={size}
      height={(size * 104) / 120}
      aria-hidden="true"
    >
      {SPOTS.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={40 - (y - HEAD)}
          r={10}
          fill={up(rack, i) ? '#fff' : 'none'}
          stroke={up(rack, i) ? INK : '#fff'}
          strokeOpacity={up(rack, i) ? 1 : 0.45}
          strokeWidth={up(rack, i) ? 4 : 3}
        />
      ))}
    </svg>
  );
}

/** A handle over the pins that marks where the throw is aimed. */
export function Handle({ c, t, held }: { c: Camera; t: Throw; held: boolean }) {
  const [x, y] = c.at(t.to / 10, HEAD, 60);
  return (
    <g transform={`translate(${n1(x)} ${n1(y)})`} strokeLinejoin="round" strokeLinecap="round">
      <path
        d="M-11 -16H11L0 -2Z"
        fill={held ? 'var(--z-hold)' : '#fff'}
        stroke={INK}
        strokeWidth={2.5}
      />
    </g>
  );
}
