// Draws the terrain of an `ArenaMap` inside a `Playfield`.
import { memo, useId } from 'react';
import type { ArenaKind, ArenaMap, ArenaPiece } from '../play/arenamap';

/** Fill and detail colors for each kind of terrain. */
export type ArenaPaints = Partial<Record<ArenaKind, readonly [fill: string, detail: string]>>;

const PAINTS: Record<ArenaKind, readonly [string, string]> = {
  hedge: ['#b9dcb2', '#86bb85'],
  water: ['#cfe5f1', '#86b2cc'],
  wall: ['#a9a9b2', '#7d7d88'],
  rock: ['#c4c1bc', '#96928b'],
  tree: ['#86bf8c', '#548f5e'],
  mud: ['#eadccb', '#c4a988'],
  track: ['#fbf1cf', '#d9b85a'],
  spring: ['#e3f5ea', '#3fae74'],
};

const lengthOf = (p: ArenaPiece) => Math.hypot(p.bx - p.ax, p.by - p.ay);
const turnOf = (p: ArenaPiece) => (Math.atan2(p.by - p.ay, p.bx - p.ax) * 180) / Math.PI;
const frameOf = (p: ArenaPiece) => `translate(${p.ax} ${p.ay}) rotate(${turnOf(p)})`;
const n1 = (v: number) => Math.round(v * 10) / 10;

/** The outline of a piece, grown by `more`. */
function Capsule({
  p,
  more = 0,
  ...rest
}: {
  p: ArenaPiece;
  more?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  strokeOpacity?: number;
}) {
  const r = p.r + more;
  const len = lengthOf(p);
  if (len === 0) return <circle cx={p.ax} cy={p.ay} r={r} {...rest} />;
  return (
    <rect
      transform={frameOf(p)}
      x={-r}
      y={-r}
      width={len + r * 2}
      height={r * 2}
      rx={r}
      {...rest}
    />
  );
}

/** The body of an obstacle. Trees get a leafy edge. */
function Body({ p, more, fill }: { p: ArenaPiece; more: number; fill: string }) {
  if (p.kind !== 'tree' || lengthOf(p) > 0) return <Capsule p={p} more={more} fill={fill} />;
  const n = 7;
  const at = (i: number) => {
    const a = (i / n) * Math.PI * 2 + p.ax;
    return `${n1(p.ax + Math.cos(a) * (p.r * 0.8 + more))} ${n1(p.ay + Math.sin(a) * (p.r * 0.8 + more))}`;
  };
  const s = n1(p.r * 0.4 + more);
  let d = `M${at(0)}`;
  for (let i = 1; i <= n; i++) d += `A${s} ${s} 0 0 1 ${at(i)}`;
  return <path d={`${d}Z`} fill={fill} />;
}

/** Points spaced along the spine of a piece. */
function along(p: ArenaPiece, every: number, inset = 0) {
  const len = Math.max(0, lengthOf(p) - inset * 2);
  const n = Math.max(0, Math.round(len / every));
  return Array.from({ length: n + 1 }, (_, i) =>
    n === 0 ? lengthOf(p) / 2 : inset + (len * i) / n,
  );
}

/** A steady scatter of points inside a piece, in its own frame. */
function specks(p: ArenaPiece, every: number, seed: number) {
  const len = lengthOf(p);
  const out: [number, number][] = [];
  const cols = Math.max(1, Math.round((len + p.r) / every));
  const rows = Math.max(1, Math.round((p.r * 1.3) / every));
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const h = Math.sin((i + 1) * 12.9898 + (j + 1) * 78.233 + seed) * 43758.5453;
      const f = h - Math.floor(h);
      const x = -p.r * 0.5 + ((len + p.r) * (i + 0.3 + f * 0.4)) / cols;
      const y =
        rows === 1
          ? (f - 0.5) * p.r * 0.5
          : -p.r * 0.6 + (p.r * 1.2 * (j + 0.5 + (i % 2) * 0.3 - 0.15)) / rows;
      const cx = Math.max(0, Math.min(len, x));
      if (Math.hypot(x - cx, y) < p.r * 0.78) out.push([n1(x), n1(y)]);
    }
  return out;
}

function Detail({ p, ink, u }: { p: ArenaPiece; ink: string; u: number }) {
  const len = lengthOf(p);
  const r = p.r;
  const seed = (p.ax * 7 + p.ay * 13) % 97;
  let d = '';
  let dots: [number, number, number][] = [];
  let width = 4 * u;
  if (p.kind === 'hedge') {
    dots = along(p, 30 * u).map((x, i) => [x, (i % 2 ? 0.27 : -0.27) * r, r * 0.33]);
  } else if (p.kind === 'wall') {
    // Joints between blocks.
    width = 3.5 * u;
    const xs = along(p, 44 * u, 10 * u);
    if (len > 30 * u) {
      d = `M${n1(-r * 0.4)} 0H${n1(len + r * 0.4)}`;
      xs.forEach((x, i) => {
        d += `M${n1(x)} 0V${n1((i % 2 ? 1 : -1) * r * 0.8)}`;
      });
    } else d = `M${n1(-r * 0.6)} 0H${n1(r * 0.6)}M0 ${n1(-r * 0.6)}V${n1(r * 0.6)}`;
  } else if (p.kind === 'rock') {
    width = 4 * u;
    for (const x of along(p, Math.max(r * 1.3, 40 * u))) {
      const k = r * 0.62;
      d += `M${n1(x - k * 0.9)} ${n1(-k * 0.2)}L${n1(x - k * 0.3)} ${n1(-k * 0.85)}L${n1(x + k * 0.6)} ${n1(-k * 0.6)}`;
      d += `M${n1(x + k * 0.1)} ${n1(k * 0.1)}L${n1(x + k * 0.5)} ${n1(k * 0.55)}L${n1(x + k * 0.35)} ${n1(k * 1.05)}`;
    }
  } else if (p.kind === 'tree') {
    width = 4 * u;
    for (const x of along(p, Math.max(r * 1.2, 40 * u))) {
      // A few leafy arcs around the crown.
      for (let i = 0; i < 4; i++) {
        const a = seed + (i * Math.PI) / 2;
        const k = r * 0.4;
        const cx = x + Math.cos(a) * k;
        const cy = Math.sin(a) * k;
        const s = r * 0.22;
        d += `M${n1(cx + Math.cos(a - 1.3) * s)} ${n1(cy + Math.sin(a - 1.3) * s)}A${n1(s)} ${n1(s)} 0 0 1 ${n1(cx + Math.cos(a + 1.3) * s)} ${n1(cy + Math.sin(a + 1.3) * s)}`;
      }
    }
  } else if (p.kind === 'water') {
    // Ripples lie level however the water runs.
    const w = 8 * u;
    const t = (turnOf(p) * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    let ripples = '';
    for (const [x, y] of specks(p, 48 * u, seed)) {
      const fx = p.ax + x * c - y * s;
      const fy = p.ay + x * s + y * c;
      ripples += `M${n1(fx - w * 1.4)} ${n1(fy)}q${n1(w * 0.7)} ${n1(-w * 0.8)} ${n1(w * 1.4)} 0t${n1(w * 1.4)} 0`;
    }
    return <path d={ripples} fill="none" stroke={ink} strokeWidth={4 * u} strokeLinecap="round" />;
  } else if (p.kind === 'mud') {
    dots = specks(p, 26 * u, seed).map(([x, y], i) => [x, y, (i % 3 ? 4 : 7) * u]);
  } else if (p.kind === 'track') {
    // Chevrons pointing both ways along the track.
    width = 5 * u;
    const k = r * 0.45;
    const xs = along(p, 40 * u);
    xs.forEach((x, i) => {
      const f = i < xs.length / 2 ? -1 : 1;
      d += `M${n1(x - f * k * 0.5)} ${n1(-k)}L${n1(x + f * k * 0.5)} 0L${n1(x - f * k * 0.5)} ${n1(k)}`;
    });
  }
  return (
    <g transform={frameOf(p)}>
      {d && (
        <path
          d={d}
          fill="none"
          stroke={ink}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {dots.map(([x, y, s], i) => (
        <circle key={i} cx={n1(x)} cy={n1(y)} r={n1(s)} fill={ink} />
      ))}
    </g>
  );
}

/** Gaps between two stretches of water in line, where a bridge belongs. */
function bridgesOf(m: ArenaMap) {
  const water = m.solids.filter((p) => p.kind === 'water' && lengthOf(p) > 0);
  const out: { x: number; y: number; turn: number; span: number; wide: number }[] = [];
  water.forEach((p, i) => {
    const lp = lengthOf(p);
    const ux = (p.bx - p.ax) / lp;
    const uy = (p.by - p.ay) / lp;
    for (let j = i + 1; j < water.length; j++) {
      const q = water[j];
      const lq = lengthOf(q);
      if (Math.abs(ux * (q.bx - q.ax) + uy * (q.by - q.ay)) / lq < 0.99) continue;
      if (Math.abs((q.ax - p.ax) * uy - (q.ay - p.ay) * ux) > 4) continue;
      const s0 = (q.ax - p.ax) * ux + (q.ay - p.ay) * uy;
      const s1 = (q.bx - p.ax) * ux + (q.by - p.ay) * uy;
      const [a, b] = Math.min(s0, s1) > lp ? [lp, Math.min(s0, s1)] : [Math.max(s0, s1), 0];
      const gap = b - a - p.r - q.r;
      if (gap <= 0 || gap > m.radius * 12) continue;
      const mid = (a + b) / 2;
      const x = p.ax + ux * mid;
      const y = p.ay + uy * mid;
      if (m.room(x, y) < m.radius * 2) continue;
      out.push({ x, y, turn: turnOf(p), span: gap, wide: p.r * 2 + m.radius * 1.6 });
    }
  });
  return out;
}

function Spring({ p, fill, ink, u }: { p: ArenaPiece; fill: string; ink: string; u: number }) {
  const k = p.r / 30;
  return (
    <g transform={`translate(${(p.ax + p.bx) / 2} ${(p.ay + p.by) / 2})`}>
      <circle r={p.r} fill={fill} stroke={ink} strokeWidth={4 * u} strokeDasharray="10 7" />
      <path
        transform={`scale(${k})`}
        d="M5 -18L-11 3H-1L-5 18L11 -4H1Z"
        fill={ink}
        stroke={ink}
        strokeWidth={3}
        strokeLinejoin="round"
      />
    </g>
  );
}

interface TerrainProps {
  map: ArenaMap;
  /** Draws only the ground or only the obstacles, to put markings between them. */
  layer?: 'ground' | 'solids';
  /** Rounds the corners terrain is clipped to. */
  corner?: number;
  paints?: ArenaPaints;
}

const Drawn = memo(function Drawn({ map, layer, corner = 0, paints }: TerrainProps) {
  const clip = `t${useId().replace(/\W/g, '')}`;
  const u = map.radius / 20;
  const paint = (k: ArenaKind) => paints?.[k] ?? PAINTS[k];
  const kinds = [...new Set(map.solids.map((p) => p.kind))];
  return (
    <g data-terrain={map.style} pointerEvents="none">
      <clipPath id={clip}>
        <rect width={map.width} height={map.height} rx={corner} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {layer !== 'solids' &&
          bridgesOf(map).map((b, i) => {
            // Planks run across the way over.
            const half = b.span / 2 - 4 * u;
            const planks = Math.max(3, Math.round(b.wide / (16 * u)));
            let d = '';
            for (let k = 1; k < planks; k++)
              d += `M${n1(-half)} ${n1(-b.wide / 2 + (b.wide * k) / planks)}H${n1(half)}`;
            return (
              <g key={i} transform={`translate(${n1(b.x)} ${n1(b.y)}) rotate(${b.turn})`}>
                <rect
                  x={-half - 24 * u}
                  y={-b.wide / 2}
                  width={half * 2 + 48 * u}
                  height={b.wide}
                  fill="#f1e6d6"
                  stroke="#c9ae8c"
                  strokeWidth={3 * u}
                />
                <path d={d} stroke="#dcc8ad" strokeWidth={3 * u} />
              </g>
            );
          })}
        {layer !== 'solids' &&
          map.grounds.map((p, i) => {
            const [fill, ink] = paint(p.kind);
            return (
              <g key={i} data-ground={p.kind}>
                {p.kind === 'spring' ? (
                  <Spring p={p} fill={fill} ink={ink} u={u} />
                ) : (
                  <>
                    <Capsule
                      p={p}
                      fill={fill}
                      stroke={ink}
                      strokeWidth={2.5 * u}
                      strokeOpacity={0.6}
                    />
                    <Detail p={p} ink={ink} u={u} />
                  </>
                )}
              </g>
            );
          })}
        {layer !== 'ground' &&
          kinds.map((kind) => {
            const list = map.solids.filter((p) => p.kind === kind);
            const [fill, ink] = paint(kind);
            // Tall terrain wears a heavier outline than terrain throws pass over.
            const tall = map.tall(list[0]);
            const edge = (tall ? 3.5 : 2.2) * u;
            return (
              <g key={kind} data-solid={kind} data-tall={tall || undefined}>
                {list.map((p, i) => (
                  <Body key={i} p={p} more={edge} fill={tall ? 'var(--z-ink)' : 'var(--z-muted)'} />
                ))}
                {list.map((p, i) => (
                  <Body key={i} p={p} more={-edge} fill={fill} />
                ))}
                {list.map((p, i) => (
                  <Detail key={i} p={p} ink={ink} u={u} />
                ))}
              </g>
            );
          })}
      </g>
    </g>
  );
});

/** The terrain of an `ArenaMap`, clipped to its field. Goes inside the field, under the runners. */
export function ArenaTerrain({ map, layer, corner, paints }: TerrainProps) {
  return <Drawn map={map} layer={layer} corner={corner} paints={paints} />;
}
