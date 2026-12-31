import type { Point } from 'zolvery';
import {
  BOARD_DOWN,
  BOARD_UP,
  BOARD_X,
  type Court,
  FLOOR,
  GUARD_R,
  H,
  HOOP_X,
  R,
  REACH,
  RIM,
  SPOTS,
  W,
  WORTH,
} from './hoop';

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';
export const ORANGE = '#ff9a62';

export function Basketball({ turn = 0, r = R }: { turn?: number; r?: number }) {
  const k = r / 15;
  return (
    <g transform={`rotate(${turn}) scale(${k})`}>
      <circle r={15} fill={ORANGE} />
      <path
        d="M-15 0H15M0 -15V15M-10 -11C-4 -5 -4 5 -10 11M10 -11C4 -5 4 5 10 11"
        fill="none"
        stroke={INK}
        strokeWidth={1.8}
      />
      <circle r={14} fill="none" stroke={INK} strokeWidth={3} />
    </g>
  );
}

/** A thick limb with an ink outline. */
function Limb({ d, w = 9, fill = PAPER }: { d: string; w?: number; fill?: string }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke={INK} strokeWidth={w + 6} />
      <path d={d} stroke={fill} strokeWidth={w} />
    </g>
  );
}

/** The shooter, whose hands hold the ball at (x, FLOOR - REACH). `since` is seconds after release. */
export function Shooter({ x, fill, since }: { x: number; fill: string; since: number }) {
  const shot = since >= 0;
  const hop = shot && since < 0.5 ? Math.sin((since / 0.5) * Math.PI) * 12 : 0;
  const bx = x - 20;
  const arm = shot
    ? `M${bx + 4} -62L${x - 4} -86L${x + 4} ${-REACH - 8}l8 4`
    : `M${bx + 4} -62L${x + 4} -74L${x - 2} ${-REACH + 12}`;
  return (
    <g transform={`translate(0 ${FLOOR - hop})`} strokeLinejoin="round">
      <Limb d={`M${bx - 7} -32V-6h8M${bx + 7} -32V-6h8`} w={8} />
      <rect x={bx - 15} y={-42} width={30} height={16} rx={4} fill={INK} />
      <path
        d={`M${bx - 15} -38V-64q0 -8 8 -8h14q8 0 8 8V-38Z`}
        fill={fill}
        stroke={INK}
        strokeWidth={3.5}
      />
      <circle cx={bx - 4} cy={-86} r={14} fill={PAPER} stroke={INK} strokeWidth={3.5} />
      <path d={`M${bx - 17} -91h26`} stroke={INK} strokeWidth={6} />
      <circle cx={bx + 3} cy={-83} r={2.4} fill={INK} />
      <Limb d={arm} w={7} />
    </g>
  );
}

/** A defender facing out, leaping with both hands up at `top`. */
function Guard({ x, top }: { x: number; top: number }) {
  const h = FLOOR - top;
  const lift = Math.max(0, Math.min(34, h - 165));
  const head = -h + 46;
  const chest = head + 17;
  const foot = -lift - 6;
  const hip = chest + (foot - chest) * 0.52;
  const knee = (hip + foot) / 2;
  const bend = lift > 0 ? 15 : 10;
  return (
    <g transform={`translate(${x} ${FLOOR})`} strokeLinejoin="round">
      {lift > 4 && (
        <path d="M-14 -8h28" stroke="var(--z-faint)" strokeWidth={6} strokeLinecap="round" />
      )}
      <Limb
        d={`M-8 ${hip}L${-bend} ${knee}L-9 ${foot}h-5M8 ${hip}L${bend} ${knee}L9 ${foot}h5`}
        w={8}
      />
      <Limb d={`M-12 ${chest + 8}L-21 ${head}L-8 ${-h + 6}`} w={8} />
      <Limb d={`M12 ${chest + 8}L21 ${head}L8 ${-h + 6}`} w={8} />
      <rect x={-16} y={hip - 8} width={32} height={17} rx={4} fill={INK} />
      <path
        d={`M-16 ${hip - 4}V${chest + 8}q0 -8 8 -8h16q8 0 8 8V${hip - 4}Z`}
        fill="var(--z-faint)"
        stroke={INK}
        strokeWidth={3.5}
      />
      <circle cy={head} r={13} fill={PAPER} stroke={INK} strokeWidth={3.5} />
      <circle cx={-5} cy={head + 2} r={2.3} fill={INK} />
      <circle cx={5} cy={head + 2} r={2.3} fill={INK} />
      <path
        d={`M-9 ${head - 6}l6 3M9 ${head - 6}l-6 3`}
        stroke={INK}
        strokeWidth={2.5}
        strokeLinecap="round"
      />
      <circle cx={-7} cy={-h + 1} r={GUARD_R - 5} fill={PAPER} stroke={INK} strokeWidth={3.5} />
      <circle cx={7} cy={-h + 1} r={GUARD_R - 5} fill={PAPER} stroke={INK} strokeWidth={3.5} />
    </g>
  );
}

export function Gym({ c, spot, pickable }: { c: Court; spot: number; pickable: boolean }) {
  const y = c.hoop;
  const pole = BOARD_X + 34;
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <rect width={W} height={H} fill={PAPER} />
      {/* Bleachers far behind. */}
      <path
        d={`M0 ${FLOOR}V${FLOOR - 150}H120V${FLOOR - 110}H240V${FLOOR - 70}H360V${FLOOR - 30}H${W}V${FLOOR}Z`}
        fill="var(--z-soft)"
      />
      <rect y={FLOOR} width={W} height={H - FLOOR} fill="var(--z-used)" />
      <path d={`M0 ${FLOOR}H${W}`} stroke={INK} strokeWidth={4} />

      {c.beam && (
        <g>
          <rect
            x={c.beam[0]}
            y={-10}
            width={c.beam[1] - c.beam[0]}
            height={c.beam[2] + 10}
            fill="var(--z-used)"
            stroke={INK}
            strokeWidth={4}
          />
          <path
            d={truss(c.beam[0], c.beam[1], c.beam[2])}
            fill="none"
            stroke="var(--z-faint)"
            strokeWidth={4}
          />
        </g>
      )}

      {/* Stand and backboard. */}
      <Limb d={`M${pole} ${FLOOR - 20}V${y - 70}H${BOARD_X + 8}`} w={8} fill="var(--z-faint)" />
      <path d={`M${pole - 16} ${FLOOR}v-60q0 -8 8 -8h16q8 0 8 8v60Z`} fill={INK} />
      <rect
        x={BOARD_X}
        y={y - BOARD_UP}
        width={12}
        height={BOARD_UP + BOARD_DOWN}
        rx={3}
        fill={PAPER}
        stroke={INK}
        strokeWidth={3.5}
      />
      <path
        d={`M${HOOP_X - RIM} ${y}q${RIM} -16 ${RIM * 2} 0`}
        fill="none"
        stroke={INK}
        strokeWidth={4}
      />

      {c.guard && <Guard x={c.guard[0]} top={c.guard[1]} />}

      {SPOTS.map((x, i) => {
        const on = i === spot;
        return (
          <g
            key={x}
            transform={`translate(${x - 12} ${FLOOR + 36})`}
            opacity={on || pickable ? 1 : 0.55}
          >
            <rect
              x={-30}
              y={-20}
              width={60}
              height={40}
              rx={12}
              fill={on ? 'var(--z-hold)' : PAPER}
              stroke={INK}
              strokeWidth={3.5}
            />
            <text className="hoops-mark" y={2} textAnchor="middle" dominantBaseline="central">
              {WORTH[i]}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function truss(l: number, r: number, b: number) {
  const n = Math.max(1, Math.round((r - l) / 50));
  const w = (r - l) / n;
  let d = `M${l} ${b - 40}H${r}M${l} ${b - 4}`;
  for (let i = 0; i < n; i++) d += `L${l + w * (i + 0.5)} ${b - 40}L${l + w * (i + 1)} ${b - 4}`;
  return d;
}

/** The spot whose mark is at `p`, or -1. */
export function spotUnder(p: Point) {
  if (p[1] < FLOOR - 6) return -1;
  return SPOTS.findIndex((x) => Math.abs(p[0] - (x - 12)) < 48);
}

/** Rim and net, drawn over the ball. `since` is seconds after a basket, `shake` after a hit. */
export function Net({ y, since, shake }: { y: number; since: number; shake: number }) {
  let len = 52;
  let pinch = 0;
  let sway = 0;
  if (since >= 0 && since < 1.2) {
    const fade = Math.exp(-since * 4.5);
    len += Math.sin(since * 16) * 12 * fade + 8 * fade;
    pinch = Math.sin(since * 16 + 1) * 6 * fade;
    sway = Math.sin(since * 11) * 5 * fade;
  }
  const dip = shake >= 0 && shake < 0.4 ? Math.sin(shake * 40) * 3 * (1 - shake / 0.4) : 0;
  const top = y + dip;
  const half = 22 + pinch;
  const at = (k: number, f: number): string => {
    const w = RIM + (half - RIM) * f;
    return `${(HOOP_X + sway * f + w * k).toFixed(1)} ${(top + len * f).toFixed(1)}`;
  };
  let d = '';
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = -1 + (2 * i) / n;
    const b = a + 2 / n;
    const m = (a + b) / 2;
    d += `M${at(a, 0)}L${at(m, 0.5)}L${at(b, 0)}M${at(m, 0.5)}L${at(a, 1)}M${at(m, 0.5)}L${at(b, 1)}`;
  }
  d += `M${at(-1, 0)}L${at(-1, 1)}L${at(1, 1)}L${at(1, 0)}`;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke={INK} strokeWidth={2.6} />
      <path d={`M${HOOP_X + RIM} ${top}H${BOARD_X}`} stroke={INK} strokeWidth={7} />
      <path d={`M${HOOP_X - RIM} ${top}H${HOOP_X + RIM}`} stroke={INK} strokeWidth={11} />
      <path d={`M${HOOP_X - RIM} ${top}H${HOOP_X + RIM}`} stroke="var(--z-deep)" strokeWidth={5} />
    </g>
  );
}

export function Dots({ pts, faint }: { pts: Point[]; faint?: boolean }) {
  if (faint)
    return (
      <polyline
        points={pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}
        fill="none"
        stroke="var(--z-faint)"
        strokeWidth={3}
        strokeDasharray="2 10"
        strokeLinecap="round"
      />
    );
  return (
    <g>
      {pts.map((p, i) => {
        const k = i / pts.length;
        return (
          <circle key={i} cx={p[0]} cy={p[1]} r={6 - k * 3} fill={INK} opacity={1 - k * 0.65} />
        );
      })}
    </g>
  );
}
