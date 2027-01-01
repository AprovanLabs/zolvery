import { CANVAS, type HillShape, type Kind, type Painted, type Painting, rise } from './valley';

const STONE = '#c9cfdc';
const LEAF = 'var(--z-leaf)';
const WOOD = 'var(--z-wood)';
const PAPER = 'var(--z-paper)';

/** Each landmark stands on the bottom edge of a 48 by 48 canvas. */
const ART: Record<Kind, { layers: string[]; color: string }> = {
  tower: {
    color: STONE,
    layers: [
      'bM14 46V14h20v32z',
      'bM11 16V3h7v5h3V3h6v5h3V3h7v13z',
      'kM20 46v-8a4 4 0 0 1 8 0v8z',
      'kM22 28v-5a2 2 0 0 1 4 0v5z',
    ],
  },
  windmill: {
    color: WOOD,
    layers: [
      'pM15 46l4-28h10l4 28z',
      'bM17 19l7-10 7 10z',
      'kM21 46v-7a3 3 0 0 1 6 0v7z',
      'sM24 20 10 6M24 20 38 6M24 20 10 34M24 20l14 14',
      'pM10 6l5-3 6 6-5 3zM38 6l3 5-6 6-3-5zM38 34l-5 3-6-6 5-3zM10 34l-3-5 6-6 3 5z',
      'kM24 17.5a2.5 2.5 0 1 0 .01 0z',
    ],
  },
  oak: {
    color: LEAF,
    layers: [
      'wM20 30h8v16h-8z',
      'bM24 3a12 12 0 0 1 11 8 11 11 0 0 1-5 22H18a11 11 0 0 1-5-22A12 12 0 0 1 24 3z',
      'fM24 33v-9m0 4-5-5m5 2 5-5',
    ],
  },
  pine: {
    color: LEAF,
    layers: ['wM21 36h6v10h-6z', 'bM24 2l10 14h-5l10 12h-6l9 11H6l9-11H9l10-12h-5z'],
  },
  cottage: {
    color: WOOD,
    layers: [
      'pM31 16V6h7v16z',
      'pM9 22h30v24H9z',
      'bM3 25 24 5l21 20z',
      'kM20 46V33h8v13z',
      'sM13 31h3M32 31h3',
    ],
  },
  lighthouse: {
    color: 'var(--z-ink)',
    layers: [
      'pM13 46l5-29h12l5 29z',
      'bM16.8 24h14.4l1.2 7H15.6zM14.6 37h18.8l1 6H13.6z',
      'pM18 17V10h12v7z',
      'bM16 10l8-8 8 8z',
      'sM14 17h20',
    ],
  },
  tent: {
    color: PAPER,
    layers: ['sM24 12V3M24 3l8 3-8 3', 'bM3 46 24 11l21 35z', 'kM17 46l7-17 7 17z'],
  },
  well: {
    color: STONE,
    layers: [
      'sM12 32V15M36 32V15M24 17v8',
      'wM21 25h6v5h-6z',
      'wM5 17 24 4l19 13z',
      'bM8 32h32v14H8z',
      'fM8 39h32M18 32v7M30 39v7',
    ],
  },
  obelisk: {
    color: STONE,
    layers: ['bM17 40l3-30 4-8 4 8 3 30z', 'bM12 40h24v6H12z', 'fM24 10v30'],
  },
};

const PAINT: Record<string, string> = { p: PAPER, w: WOOD, k: 'var(--z-ink)' };

/** A landmark whose foot is at (x, y). */
export function Landmark({
  kind,
  x,
  y,
  tall,
  at,
}: {
  kind: Kind;
  x: number;
  y: number;
  tall: number;
  at?: string;
}) {
  const k = tall / 44;
  const a = ART[kind];
  return (
    <g
      className="e-mark"
      data-kind={kind}
      data-at={at}
      transform={`translate(${x - 24 * k} ${y - 46 * k}) scale(${k})`}
      strokeWidth={Math.max(1.8, Math.min(4.2, 2.1 / k))}
    >
      {a.layers.map((l) => (
        <path
          key={l}
          d={l.slice(1)}
          fill={l[0] === 'b' ? a.color : (PAINT[l[0]] ?? 'none')}
          className={l[0] === 'f' ? 'e-faint' : undefined}
        />
      ))}
    </g>
  );
}

/** The outline of a hill seen from the side. */
function outline(shape: HillShape, x: number, y: number, wide: number, tall: number) {
  const n = shape === 'peak' ? 2 : 28;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * 2 - 1;
    d += `${i ? 'L' : 'M'}${(x + (u * wide) / 2).toFixed(1)} ${(y - rise(shape, u) * tall).toFixed(1)}`;
  }
  return d;
}

/** A hill. Given a `base`, its near side curves down that far, as on a map. */
export function Mound({
  kind,
  x,
  y,
  wide,
  tall,
  base = 0,
}: Painted<HillShape> & { base?: number }) {
  const d = outline(kind, x, y, wide, tall);
  const foot = base ? `Q${x} ${y + base * 2} ${x - wide / 2} ${y}z` : 'z';
  const w = wide / 2;
  return (
    <g className="e-hill" data-shape={kind}>
      <path className="e-hill-body" d={d + foot} />
      {kind === 'peak' && (
        <path
          className="e-snow"
          d={`M${x} ${y - tall}L${x + w * 0.34} ${y - tall * 0.66}l${-w * 0.12} ${tall * 0.08}l${-w * 0.11} ${-tall * 0.08}l${-w * 0.11} ${tall * 0.08}l${-w * 0.11} ${-tall * 0.08}l${-w * 0.11} ${tall * 0.08}l${-w * 0.12} ${-tall * 0.08}z`}
        />
      )}
      {kind === 'mesa' && (
        <path
          className="e-hill-line"
          d={`M${x - w * 0.5} ${y - tall * 0.62}h${w * 0.55}M${x + w * 0.05} ${y - tall * 0.34}h${w * 0.5}`}
        />
      )}
      {kind === 'round' && (
        <path
          className="e-hill-line"
          d={`M${x - w * 0.45} ${y - tall * 0.45}q${w * 0.2} ${-tall * 0.3} ${w * 0.5} ${-tall * 0.32}`}
        />
      )}
      <path className="e-hill-edge" d={base ? d + foot : d} />
    </g>
  );
}

const path = (flat: number[]) => {
  let d = '';
  for (let i = 0; i < flat.length; i += 2) d += `${i ? 'L' : 'M'}${flat[i]} ${flat[i + 1]}`;
  return `${d}z`;
};

export const NAMES: Record<Kind, string> = {
  tower: 'tower',
  windmill: 'windmill',
  oak: 'oak tree',
  pine: 'pine tree',
  cottage: 'cottage',
  lighthouse: 'lighthouse',
  tent: 'tent',
  well: 'well',
  obelisk: 'obelisk',
};
export const HILL_NAMES: Record<HillShape, string> = {
  round: 'round hill',
  peak: 'snowy peak',
  mesa: 'flat-topped hill',
};

function describe(p: Painting) {
  const near = Math.max(...p.marks.map((m) => m.y));
  const list = [...p.marks]
    .sort((a, b) => a.x - b.x)
    .map((m) => `${NAMES[m.kind]}${m.y === near ? ' (nearest)' : ''}`);
  const hills = [...p.hills].sort((a, b) => a.x - b.x).map((h) => HILL_NAMES[h.kind]);
  return `Painting. From left to right: ${list.join(', ') || 'open meadow'}.${
    hills.length ? ` Behind: ${hills.join(', ')}.` : ''
  }${p.lake.length ? ' A lake lies in view.' : ''}`;
}

export function Canvas({ painting }: { painting: Painting }) {
  const { w, h, horizon } = CANVAS;
  const things = [
    ...painting.hills.map((o, i) => ({ y: o.y, el: <Mound key={`h${i}`} {...o} /> })),
    ...painting.marks.map((o, i) => ({ y: o.y, el: <Landmark key={`m${i}`} {...o} /> })),
  ].sort((a, b) => a.y - b.y);
  let ripple = '';
  if (painting.lake.length) {
    let lo = Infinity;
    let hi = -Infinity;
    let top = Infinity;
    let low = 0;
    for (let i = 0; i < painting.lake.length; i += 2) {
      lo = Math.min(lo, painting.lake[i]);
      hi = Math.max(hi, painting.lake[i]);
      top = Math.min(top, painting.lake[i + 1]);
      low = Math.max(low, painting.lake[i + 1]);
    }
    const cx = (lo + hi) / 2;
    const cy = (top + low) / 2;
    const len = Math.min(14, (hi - lo) / 8);
    if (low - top > 8)
      ripple = `M${cx - len} ${cy}h${len * 1.4}M${cx + len * 0.8} ${cy + 3}h${len * 0.6}`;
  }
  return (
    <svg className="e-canvas" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={describe(painting)}>
      <rect className="e-sky" width={w} height={horizon} />
      <path className="e-cloud" d="M60 36h44a9 9 0 0 0-8-13 13 13 0 0 0-24-3 9 9 0 0 0-12 16z" />
      <path className="e-cloud" d="M296 26h34a7 7 0 0 0-6-10 10 10 0 0 0-19-2 7 7 0 0 0-9 12z" />
      <rect className="e-ground" y={horizon} width={w} height={h - horizon} />
      <path className="e-horizon" d={`M0 ${horizon}h${w}`} />
      <path
        className="e-grass"
        d="M40 190l3-6 3 6 3-5M330 196l3-6 3 6 3-5M150 204l3-6 3 6 3-5M250 140l2-4 2 4"
      />
      {painting.lake.length > 0 && <path className="e-lake" d={path(painting.lake)} />}
      {ripple && <path className="e-ripple" d={ripple} />}
      {things.map((t) => t.el)}
    </svg>
  );
}
