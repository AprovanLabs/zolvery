import { seatColor } from 'zolvery';
import { CX, ground, H, type Hedge, MID, W } from './arenas';
import { BUBBLE, BURST, GIANT, SEEKER, TRIO } from './play';

const HEDGE = '#b9d8a8';
const LEAF = '#86b47c';
const BRAMBLE = '#8a6f7d';
const THORN = '#5d4653';

const WING = 'M2 -3C8 -12 24 -13 23 -3C22 6 10 8 2 3Z';

/** A three-winged seed spinner around (0, 0), about 22 across each way at scale 1. */
export function Whirl({
  fill,
  turn = 0,
  scale = 1,
  line = 3,
}: {
  fill: string;
  turn?: number;
  scale?: number;
  line?: number;
}) {
  return (
    <g
      transform={`rotate(${turn}) scale(${scale})`}
      stroke="var(--z-ink)"
      strokeWidth={line / scale}
      strokeLinejoin="round"
    >
      {[0, 120, 240].map((a) => (
        <path key={a} d={WING} transform={`rotate(${a})`} fill={fill} />
      ))}
      <circle r={5} fill="var(--z-paper)" />
    </g>
  );
}

/** The sign of a power-up, drawn in a box about 40 across. */
export function Sign({ k }: { k: number }) {
  const ink = {
    stroke: 'var(--z-ink)',
    strokeWidth: 3.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  if (k === TRIO)
    return (
      <g {...ink} fill="var(--z-paper)">
        <circle cx={0} cy={-10} r={6.5} />
        <circle cx={-11} cy={8} r={6.5} />
        <circle cx={11} cy={8} r={6.5} />
      </g>
    );
  if (k === GIANT)
    return (
      <g {...ink}>
        <path d="M-14 4V14H-4M14 -4V-14H4M-14 14L-4 4M14 -14L4 -4" />
        <circle r={6} fill="var(--z-paper)" />
      </g>
    );
  if (k === SEEKER)
    return (
      <g {...ink}>
        <path d="M-15 13C-15 -6 -4 -11 8 -8" />
        <path d="M4 -16L15 -7L3 0Z" fill="var(--z-paper)" />
      </g>
    );
  if (k === BURST)
    return (
      <g {...ink}>
        <path
          d="M0 -17L5 -8L15 -10L10 -1L17 6L7 8L5 17L-2 10L-11 14L-10 4L-17 -3L-8 -6L-8 -15L-3 -9Z"
          fill="var(--z-paper)"
          transform="scale(0.95)"
        />
      </g>
    );
  if (k === BUBBLE)
    return (
      <g {...ink}>
        <circle r={14} fill="var(--z-paper)" />
        <path d="M-8 -1A8 8 0 0 1 -1 -8" />
      </g>
    );
  return null;
}

/** A scalloped outline for a round bush. */
function lobes(x: number, y: number, r: number) {
  const at = (k: number) => {
    const a = (k / 7) * Math.PI * 2;
    return `${(x + Math.cos(a) * r * 0.86).toFixed(1)} ${(y + Math.sin(a) * r * 0.86).toFixed(1)}`;
  };
  const bow = (r * 0.46).toFixed(1);
  let d = `M${at(0)}`;
  for (let k = 1; k <= 7; k++) d += `A${bow} ${bow} 0 0 1 ${at(k)}`;
  return `${d}Z`;
}

const BLOSSOMS = [
  [-0.38, -0.3],
  [0.42, -0.05],
  [-0.1, 0.42],
];

function HedgeMark({ h }: { h: Hedge }) {
  const len = h.bx - h.ax + (h.by - h.ay);
  if (len === 0)
    return (
      <g data-hedge>
        <path
          d={lobes(h.ax, h.ay, h.r)}
          fill={HEDGE}
          stroke="var(--z-ink)"
          strokeWidth={4.5}
          strokeLinejoin="round"
        />
        {BLOSSOMS.map(([u, v]) => (
          <g key={u} transform={`translate(${h.ax + u * h.r} ${h.ay + v * h.r})`}>
            <circle r={h.r * 0.2} fill={LEAF} />
            <circle r={h.r * 0.1} fill="#fff6e0" />
          </g>
        ))}
      </g>
    );
  const n = Math.max(1, Math.round(len / 30));
  const flat = h.ay === h.by;
  return (
    <g data-hedge>
      <rect
        x={h.ax - h.r}
        y={h.ay - h.r}
        width={h.bx - h.ax + h.r * 2}
        height={h.by - h.ay + h.r * 2}
        rx={h.r}
        fill={HEDGE}
        stroke="var(--z-ink)"
        strokeWidth={4.5}
      />
      {Array.from({ length: n + 1 }, (_, k) => {
        const u = k / n;
        const off = k % 2 ? 4 : -4;
        return (
          <circle
            key={k}
            cx={h.ax + (h.bx - h.ax) * u + (flat ? 0 : off)}
            cy={h.ay + (h.by - h.ay) * u + (flat ? off : 0)}
            r={5}
            fill={LEAF}
          />
        );
      })}
    </g>
  );
}

const TUFTS = [
  [90, 80],
  [250, 300],
  [420, 560],
  [610, 70],
  [760, 420],
  [900, 520],
  [880, 120],
  [130, 500],
  [560, 420],
  [380, 180],
];

export function Lawn({ map }: { map: number }) {
  return (
    <g data-arena={ground(map).id}>
      <rect width={W} height={H} rx={40} fill="var(--z-paper)" />
      <circle cx={CX} cy={MID} r={70} fill="none" stroke="var(--z-soft)" strokeWidth={8} />
      <path
        d={TUFTS.map(([x, y]) => `M${x - 10} ${y - 8}l6 10l4 -14l4 14l6 -10`).join('')}
        fill="none"
        stroke="var(--z-used)"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {ground(map).hedges.map((h) => (
        <HedgeMark key={`${h.ax},${h.ay}`} h={h} />
      ))}
    </g>
  );
}

export const Edge = () => (
  <rect width={W} height={H} rx={40} fill="none" stroke="var(--z-ink)" strokeWidth={7} />
);

/** The brambles that creep in from every edge late in a round. */
export function Brambles({ x, y }: { x: number; y: number }) {
  if (x <= 0) return null;
  const teeth: string[] = [];
  const along = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
    const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 26));
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const m = (i + 0.5) / n;
      teeth.push(`${ax + (bx - ax) * u} ${ay + (by - ay) * u}`);
      teeth.push(`${ax + (bx - ax) * m + nx * 12} ${ay + (by - ay) * m + ny * 12}`);
    }
  };
  along(x, y, W - x, y, 0, 1);
  along(W - x, y, W - x, H - y, -1, 0);
  along(W - x, H - y, x, H - y, 0, -1);
  along(x, H - y, x, y, 1, 0);
  const outer = `M40 0H${W - 40}A40 40 0 0 1 ${W} 40V${H - 40}A40 40 0 0 1 ${W - 40} ${H}H40A40 40 0 0 1 0 ${H - 40}V40A40 40 0 0 1 40 0Z`;
  return (
    <g data-brambles>
      <path
        d={`${outer}M${teeth.join('L')}Z`}
        fillRule="evenodd"
        fill={BRAMBLE}
        fillOpacity={0.55}
        stroke={THORN}
        strokeWidth={4}
        strokeLinejoin="round"
      />
    </g>
  );
}

/** Petals flung out where a player was bonked, `k` running from 0 to 1. */
export function Puff({ x, y, seat, k }: { x: number; y: number; seat: number; k: number }) {
  const out = 18 + 46 * (1 - (1 - k) * (1 - k));
  const size = 11 * (1 - k * 0.8);
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      {k < 0.5 && (
        <circle r={20 + k * 70} fill="none" stroke="var(--z-ink)" strokeWidth={6 * (1 - k * 2)} />
      )}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <ellipse
          key={i}
          cx={out * (i % 2 ? 0.75 : 1)}
          rx={size}
          ry={size * 0.6}
          transform={`rotate(${i * 45 + k * 40})`}
          fill={i % 2 ? 'var(--z-paper)' : seatColor(seat)}
          stroke="var(--z-ink)"
          strokeWidth={3}
        />
      ))}
    </g>
  );
}
