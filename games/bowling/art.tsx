// Draws the lane, the pins, and the ball seen from above.
import { Choice, seatColor } from 'zolvery';
import {
  BALL,
  carry,
  GUTTER,
  gutterAt,
  HALF,
  HEAD,
  PIN,
  PIT,
  pathX,
  SPOTS,
  type Throw,
} from './lane';
import type { Seen, SeenPin } from './show';
import { along, FOUL, HOOKS, LENGTH, MID, onTable, WALL } from './swing';

const INK = 'var(--z-ink)';
const FRAME = '#8a5a3c';
const WOOD = '#f6e0bd';
const DECK = '#f1d3a4';
const LINE = '#6b4228';
const CHANNEL = '#5a3824';
const RED = '#e2483d';

export const EDGE = 9;
/** Share of the way to the head pin that the guide covers. */
const SIGHT = 0.85;

const n1 = (v: number) => Math.round(v * 10) / 10;

export function Lane({ live }: { live: boolean }) {
  const end = along(PIT);
  const deck = along(HEAD - 40);
  return (
    <g>
      <rect
        x={-EDGE + 1}
        y={-EDGE + 1}
        width={LENGTH + 2 * EDGE - 2}
        height={2 * WALL + 2 * EDGE - 2}
        rx={10}
        fill={FRAME}
        stroke={INK}
        strokeWidth={2}
      />
      <rect x={0} y={0} width={LENGTH} height={2 * WALL} fill={CHANNEL} />
      <rect x={0} y={GUTTER} width={end} height={2 * HALF} fill={WOOD} />
      <rect x={deck} y={GUTTER} width={end - deck} height={2 * HALF} fill={DECK} />
      <rect x={end} y={0} width={LENGTH - end} height={2 * WALL} fill="#3d271b" />
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <line
          key={i}
          x1={0}
          x2={end}
          y1={GUTTER + i * 15}
          y2={GUTTER + i * 15}
          stroke="#b98550"
          strokeOpacity={0.3}
          strokeWidth={1}
        />
      ))}
      {[-3, -2, -1, 0, 1, 2, 3].map((i) => {
        const x = along(420 - Math.abs(i) * 45);
        const y = MID + i * 12.5;
        return (
          <path
            key={i}
            d={`M${x + 9} ${y}L${x - 5} ${y - 3.2}V${y + 3.2}Z`}
            fill={LINE}
            opacity={0.4}
          />
        );
      })}
      {SPOTS.map(([x, y], i) => (
        <circle key={i} cx={along(y)} cy={MID + x} r={2.6} fill={LINE} opacity={0.3} />
      ))}
      <line x1={FOUL} x2={FOUL} y1={GUTTER} y2={GUTTER + 2 * HALF} stroke={RED} strokeWidth={2.5} />
      {live && (
        <line
          x1={FOUL}
          x2={FOUL}
          y1={GUTTER + 6}
          y2={GUTTER + 2 * HALF - 6}
          stroke="var(--z-paper)"
          strokeWidth={1.4}
          strokeDasharray="2 6"
          strokeLinecap="round"
        />
      )}
      <path
        d={`M0 ${GUTTER}H${end}V${GUTTER + 2 * HALF}H0`}
        fill="none"
        stroke={INK}
        strokeWidth={1.6}
      />
      <rect x={0} y={0} width={LENGTH} height={2 * WALL} fill="none" stroke={INK} strokeWidth={2} />
    </g>
  );
}

export function BallArt({ seat, turned = 0 }: { seat: number; turned?: number }) {
  return (
    <g transform={`rotate(${turned})`}>
      <circle r={BALL - 0.9} fill={seatColor(seat)} stroke={INK} strokeWidth={1.8} />
      <circle cx={-3.2} cy={-3.6} r={1.7} fill={INK} />
      <circle cx={1.8} cy={-4.8} r={1.7} fill={INK} />
      <circle cx={0.6} cy={1.4} r={2.2} fill={INK} />
    </g>
  );
}

export function RollingBall({ b, seat, spin }: { b: Seen; seat: number; spin: number }) {
  if (b.sunk >= 1) return null;
  const [x, y] = onTable(b.x, b.y);
  return (
    <g transform={`translate(${n1(x)} ${n1(y)}) scale(${1 - b.sunk * 0.5})`} opacity={1 - b.sunk}>
      <BallArt seat={seat} turned={spin} />
    </g>
  );
}

/** A pin lying on its side, its head toward +x. */
const LYING =
  'M-12 -3C-10 -5 -7 -6.2 -3 -6.2C2 -6.2 4 -2.6 7 -2.6C9 -2.6 10 -3.6 12.5 -3.6C15 -3.6 16.5 -2 16.5 0C16.5 2 15 3.6 12.5 3.6C10 3.6 9 2.6 7 2.6C4 2.6 2 6.2 -3 6.2C-7 6.2 -10 5 -12 3Z';

export function Pin({ p }: { p: SeenPin }) {
  const [x, y] = onTable(
    p.age < 0 ? p.x + p.rock * 0.25 : Math.max(12 - WALL, Math.min(WALL - 12, p.x)),
    p.y,
  );
  const r = PIN + 1.5;
  if (p.age < 0.03)
    return (
      <g transform={`translate(${n1(x)} ${n1(y)})`} data-pin={p.i}>
        <circle r={r} fill="#fff" stroke={INK} strokeWidth={1.7} />
        <circle r={r * 0.52} fill="none" stroke={RED} strokeWidth={2} />
      </g>
    );
  const fall = Math.min(1, p.age / 0.12);
  const spin = (p.i % 2 ? 1 : -1) * Math.min(p.age, 0.8) * Math.min(260, p.hard * 0.5);
  const deg = (Math.atan2(p.dx, p.dy) * 180) / Math.PI + spin;
  return (
    <g
      transform={`translate(${n1(x)} ${n1(y)}) rotate(${n1(deg)}) translate(-2 0) scale(${(0.5 + 0.5 * fall) * 0.85} 0.9)`}
      opacity={1 - p.sunk}
    >
      <path d={LYING} fill="#fff" />
      <path d="M5.4 -2.9H7.6V2.9H5.4Z" fill={RED} />
      <path d={LYING} fill="none" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
    </g>
  );
}

/** A burst where the ball meets the pins, `age` seconds on. */
export function Burst({ x, y, age, big }: { x: number; y: number; age: number; big: boolean }) {
  const u = age / 0.25;
  if (u < 0 || u >= 1) return null;
  const [cx, cy] = onTable(x, y);
  const r0 = 14 + 18 * u;
  const r1 = r0 + (big ? 12 : 7) * (1 - u);
  let d = '';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    d += `M${n1(cx + Math.cos(a) * r0)} ${n1(cy + Math.sin(a) * r0)}L${n1(cx + Math.cos(a) * r1)} ${n1(cy + Math.sin(a) * r1)}`;
  }
  return (
    <g fill="none" strokeLinecap="round" opacity={1 - u * u}>
      <path d={d} stroke={INK} strokeWidth={5} />
      <path d={d} stroke="var(--z-hold)" strokeWidth={2.6} />
    </g>
  );
}

const trace = (t: Throw, from: number, to: number, n = 16) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const y = from + ((to - from) * i) / n;
    const [a, b] = onTable(pathX(t, y), y);
    return `${i ? 'L' : 'M'}${n1(a)} ${n1(b)}`;
  }).join('');

/** The start of the ball's path. It turns green at the pace that carries pins best. */
export function Guide({ t, held }: { t: Throw; held: boolean }) {
  const g = gutterAt(t);
  const reach = HEAD * SIGHT;
  const early = g >= 0 && g < reach;
  const d = trace(t, 60, early ? g : reach);
  const tone = early
    ? 'var(--z-bad)'
    : !held
      ? 'var(--z-paper)'
      : carry(t.power) > 0.8
        ? 'var(--z-good)'
        : 'var(--z-hold)';
  const [, y] = onTable(t.at / 10, 0);
  return (
    <g
      data-guide=""
      data-at={t.at}
      data-aim={t.to}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} stroke={INK} strokeOpacity={0.6} strokeWidth={5} />
      <path d={d} stroke={tone} strokeWidth={2.8} strokeDasharray="4 6" />
      {!held &&
        [1, -1].map((k) => {
          const tip = y + k * BALL * 1.9;
          const root = y + k * BALL * 1.5;
          return (
            <path
              key={k}
              d={`M${FOUL - 4.5} ${root}L${FOUL} ${tip}L${FOUL + 4.5} ${root}`}
              stroke={INK}
              strokeWidth={2.2}
            />
          );
        })}
    </g>
  );
}

/** Where the player's last ball at a full rack went. */
export function Trail({ t }: { t: Throw }) {
  const g = gutterAt(t);
  return (
    <path
      d={trace(t, 0, g >= 0 && g < HEAD ? g : HEAD, 24)}
      fill="none"
      stroke={LINE}
      strokeOpacity={0.3}
      strokeWidth={2}
      strokeDasharray="1 5"
      strokeLinecap="round"
    />
  );
}

const NAMES = ['Hook left', 'No hook', 'Hook right'];

function HookIcon({ k }: { k: number }) {
  const d = k ? `M${-k * 2} 9C${-k * 8} 3 ${-k * 7} -6 ${k * 6} -6` : 'M0 9V-8';
  const head = k ? `M${k * 1.5} -10.5L${k * 6} -6L${k * 1.5} -1.5` : 'M-5 -3L0 -8L5 -3';
  return (
    <svg className="bowl-hook-icon" viewBox="-12 -12 24 24" role="img" aria-label={NAMES[k + 1]}>
      <path d={d + head} />
    </svg>
  );
}

export function HookPick({
  hook,
  live,
  onHook,
}: {
  hook: number;
  live: boolean;
  onHook: (h: number) => void;
}) {
  return (
    <Choice<number>
      label="Hook"
      disabled={!live}
      value={hook}
      onChange={onHook}
      options={HOOKS.map((h, i) => ({ value: h, label: <HookIcon k={i - 1} /> }))}
    />
  );
}
