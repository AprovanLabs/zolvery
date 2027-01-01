// Draws the lawn, the board, and the bags seen from above.
import { type ReactNode, useEffect, useState } from 'react';
import { type Point, SideMark, seatColor } from 'zolvery';
import { along, BREADTH, DRIFT, HAND_AT, LENGTH, onTable } from './aim';
import { arcOf, HOLE, L, landing, MOUTH, markOf, R, type Style, type Throw, W } from './board';

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';
const C = {
  grass: '#cfe6b4',
  stripe: '#c3dea5',
  wood: '#f6e0bd',
  grain: '#b98550',
  paint: '#c98f55',
};
export const EDGE = 4;

const n1 = (v: number) => Math.round(v * 10) / 10;
const xy = (p: Point) => `${n1(p[0])} ${n1(p[1])}`;

/** Where a bag off the board is drawn, kept on the grass in view. */
export function lie([x, y]: Point): Point {
  const [a, b] = onTable([x, y < 0 ? Math.max(-62, y) : y]);
  return [
    Math.max(HAND_AT[0] + 70, Math.min(LENGTH - R - 6, a)),
    Math.max(R + 6, Math.min(BREADTH - R - 6, b)),
  ];
}

export function Lawn() {
  const [x0, y0] = onTable([0, L]);
  const [hx, hy] = onTable(HOLE);
  const chevron = (y: number, k: number) => {
    const x = along(y);
    return `M${x} ${y0}L${x + 70} ${hy}L${x} ${y0 + W}H${x - k}L${x + 70 - k} ${hy}L${x - k} ${y0}Z`;
  };
  return (
    <g>
      <rect x={0} y={0} width={LENGTH} height={BREADTH} fill={C.grass} />
      {[0, 2, 4, 6, 8].map((i) => (
        <rect
          key={i}
          x={(i * LENGTH) / 9}
          y={0}
          width={LENGTH / 9}
          height={BREADTH}
          fill={C.stripe}
        />
      ))}
      <line
        x1={HAND_AT[0] + 50}
        x2={HAND_AT[0] + 50}
        y1={y0 - 20}
        y2={y0 + W + 20}
        stroke={PAPER}
        strokeWidth={6}
        strokeLinecap="round"
      />
      <rect x={x0} y={y0} width={L} height={W} rx={8} fill={C.wood} />
      <path
        d={[52, 104, 156, 208].map((y) => `M${x0} ${y0 + y}H${x0 + L}`).join('')}
        stroke={C.grain}
        strokeOpacity={0.3}
        strokeWidth={2.5}
      />
      <path d={chevron(330, 46) + chevron(400, 16)} fill={C.paint} opacity={0.6} />
      <circle
        cx={hx}
        cy={hy}
        r={MOUTH + 22}
        fill="none"
        stroke={C.paint}
        strokeWidth={9}
        opacity={0.6}
      />
      <circle cx={hx} cy={hy} r={MOUTH} fill={INK} />
      <rect x={x0} y={y0} width={L} height={W} rx={8} fill="none" stroke={INK} strokeWidth={5} />
    </g>
  );
}

/** The outline of a plump square bag. */
function face(r: number) {
  const a = r * 0.9;
  const c = r * 0.5;
  const o = r * 1.04;
  return `M${-c} ${-a}Q0 ${-o} ${c} ${-a}Q${a} ${-a} ${a} ${-c}Q${o} 0 ${a} ${c}Q${a} ${a} ${c} ${a}Q0 ${o} ${-c} ${a}Q${-a} ${a} ${-a} ${c}Q${-o} 0 ${-a} ${-c}Q${-a} ${-a} ${-c} ${-a}Z`;
}

/** A plump square bag centered on the origin, `r` from middle to side. */
export function BagFace({
  seat,
  r = R,
  turn = 0,
  label,
}: {
  seat: number;
  r?: number;
  turn?: number;
  label?: string;
}) {
  const s = r * 0.6;
  return (
    <g strokeLinejoin="round">
      <g transform={`rotate(${n1(turn)})`}>
        <path d={face(r)} fill={seatColor(seat)} stroke={INK} strokeWidth={r * 0.15} />
        {r > 12 && (
          <rect
            x={-s}
            y={-s}
            width={s * 2}
            height={s * 2}
            rx={r * 0.3}
            fill="none"
            stroke={INK}
            strokeOpacity={0.3}
            strokeWidth={r * 0.07}
            strokeDasharray={`${r * 0.14} ${r * 0.14}`}
          />
        )}
      </g>
      {label ? (
        <text className="corn-worth" textAnchor="middle" dominantBaseline="central">
          {label}
        </text>
      ) : (
        <SideMark side={seat ? 1 : 0} x={0} y={0} r={r * 0.27} />
      )}
    </g>
  );
}

/** Each bag rests at its own angle. */
export const tilt = (i: number) => [-10, 16, 6, -18, 12, -6, 20, -14][i % 8];

/** Dots along a path on the table. */
function Dots({ pts, faint }: { pts: Point[]; faint?: boolean }) {
  if (!pts.length) return null;
  const d = pts.map((p) => `M${xy(p)}h0.01`).join('');
  return (
    <g fill="none" strokeLinecap="round" opacity={faint ? 0.45 : 1}>
      <path d={d} stroke={INK} strokeWidth={13} />
      <path d={d} stroke={PAPER} strokeWidth={8} />
    </g>
  );
}

/** A bag in the air. It grows a little with height `lift`, from 0 to 1. */
export function Aloft({
  at,
  seat,
  turn,
  lift,
  trail,
}: {
  at: Point;
  seat: number;
  turn: number;
  lift: number;
  trail: Point[];
}) {
  return (
    <g>
      <Dots pts={trail} faint />
      <g transform={`translate(${xy(at)}) scale(${1 + lift * 0.35})`}>
        <BagFace seat={seat} turn={turn} />
      </g>
    </g>
  );
}

/** Redraws `draw` every frame. */
export function Ticking({ draw }: { draw: () => ReactNode }) {
  const [, tick] = useState(0);
  useEffect(() => {
    let id = requestAnimationFrame(function step() {
      tick((n) => n + 1);
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return <>{draw()}</>;
}

/** Where the aim may wander, and where a throw let go now would go. */
export function Guide({
  at,
  t,
  style,
  seat,
  held,
}: {
  at: Point;
  t: Throw;
  style: Style;
  seat: number;
  held: boolean;
}) {
  const lob = style === 'lob';
  const end = markOf(t);
  const off = end[0] < 0 || end[0] > W || end[1] < 0 || end[1] > L;
  const mid = onTable(at);
  const b = onTable(end);
  const a = lob ? b : onTable(landing(t));
  const d = DRIFT[style];
  const zone = Array.from({ length: 28 }, (_, i) => {
    const k = (i / 28) * Math.PI * 2;
    return xy(onTable([at[0] + Math.cos(k) * d[0] * 0.9, at[1] + Math.sin(k) * d[1] * 0.9]));
  });
  const n = Math.round(8 * arcOf(t).time);
  const pts: Point[] = Array.from({ length: n - 1 }, (_, i) => {
    const k = (i + 1) / n;
    return [HAND_AT[0] + (a[0] - HAND_AT[0]) * k, HAND_AT[1] + (a[1] - HAND_AT[1]) * k];
  });
  const run = `M${xy(a)}L${xy(b)}`;
  const tone = !off ? seatColor(seat) : !lob && end[1] < 0 ? 'var(--z-hold)' : 'var(--z-bad)';
  return (
    <g
      className="corn-guide"
      data-x={Math.round(at[0])}
      data-y={Math.round(at[1])}
      opacity={held ? 1 : 0.8}
      strokeLinecap="round"
    >
      {held && <Dots pts={pts} />}
      <path
        d={`M${zone.join('L')}Z`}
        fill={PAPER}
        fillOpacity={0.3}
        stroke={INK}
        strokeOpacity={0.5}
        strokeWidth={3}
        strokeDasharray="6 8"
      />
      {!lob && (
        <>
          <path d={run} stroke={INK} strokeWidth={14} strokeOpacity={0.4} />
          <path d={run} stroke={PAPER} strokeWidth={5} strokeDasharray="2 12" />
        </>
      )}
      <path
        d={`M${xy([mid[0] - 8, mid[1]])}h16M${xy([mid[0], mid[1] - 8])}v16`}
        stroke={INK}
        strokeOpacity={0.5}
        strokeWidth={3}
      />
      <circle
        cx={b[0]}
        cy={b[1]}
        r={R * 0.85}
        fill={tone}
        fillOpacity={0.7}
        stroke={INK}
        strokeWidth={9}
      />
      <circle cx={b[0]} cy={b[1]} r={R * 0.85} fill="none" stroke={PAPER} strokeWidth={4} />
      <circle cx={b[0]} cy={b[1]} r={5} fill={PAPER} stroke={INK} strokeWidth={3} />
    </g>
  );
}
