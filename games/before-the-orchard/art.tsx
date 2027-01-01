import { Figure, type FigureLayers } from 'zolvery';
import {
  BRIDGE,
  DROWNED,
  GRASS,
  g,
  type Happening,
  type Kind,
  ORCHARD,
  RIVER,
  ROAD,
  SIZE,
  STUMPS,
  WOODS,
} from './valley';

const C = 48;
const W = C * SIZE;
const x = (i: number) => g.col(i) * C;
const y = (i: number) => g.row(i) * C;

// Drawings on a 48 by 48 square.
const PINE = 'M24 5 35 20h-5l9 13H10l9-13h-5z';
const TRUNK = 'M21 33h6v9h-6z';
const CROWN = 'M24 7a14 14 0 1 0 .01 0z';
const STEM = 'M21.5 33h5v10h-5z';
const FRUIT = 'M18 15a3 3 0 1 0 .01 0zM29 19a3 3 0 1 0 .01 0zM20 26a3 3 0 1 0 .01 0z';
const STUMP = 'M13 24v11c0 3-2 4-4 5 6 2 24 2 30 0-2-1-4-2-4-5V24z';
const RINGS = 'M13 24a11 5 0 1 0 22 0a11 5 0 1 0-22 0z';
const SNAG = 'M24 37V12M24 27l-8-8M24 22l8-8';
const RIPPLE = 'M12 39c4 3 8 3 12 0s8-3 12 0';

const ICONS: Record<Kind, { layers: FigureLayers; color: string }> = {
  woods: { layers: [`w${TRUNK}`, `b${PINE}`], color: 'var(--o-pine)' },
  orchard: { layers: [`w${STEM}`, `b${CROWN}`, `p${FRUIT}`], color: 'var(--o-crop)' },
  cutters: {
    layers: ['wM8 37 29 11l5 4-21 26z', 'bM22 9l8-5 4 6c6 1 10 6 10 14-7 2-14-1-16-7z'],
    color: 'var(--o-stone)',
  },
  road: {
    layers: ['bM17 5h14l11 38H6z', 'sM24 10v5M24 21v6M24 33v6'],
    color: 'var(--o-road)',
  },
  river: {
    layers: [
      'bM4 22c5-8 10-8 14 0s9 8 13 0c4-7 9-7 13 0v18H4z',
      'fM10 32c3-3 6-3 9 0s6 3 9 0 6-3 9 0',
    ],
    color: 'var(--o-water)',
  },
};

export const EventIcon = ({ kind }: { kind: Kind }) => (
  <Figure layers={ICONS[kind].layers} color={ICONS[kind].color} className="o-icon" />
);

const wet = (v: number) => v === RIVER || v === DROWNED || v === BRIDGE;
const paved = (v: number) => v === ROAD || v === BRIDGE;

/** A path along the squares of a road or river that `on` accepts, running off the map at its ends. */
function course(cells: readonly number[], on: (i: number) => boolean): string {
  const mid = (i: number) => [x(i) + C / 2, y(i) + C / 2];
  // Ends leave the map across the two edges the whole course joins.
  const heading = (of: (i: number) => number) => {
    const [a, b] = [of(cells[0]), of(cells[cells.length - 1])];
    return a === 0 && b === SIZE - 1 ? 1 : b === 0 && a === SIZE - 1 ? -1 : 0;
  };
  const dy = cells.length ? heading((i) => g.row(i)) : 0;
  const dx = cells.length && !dy ? heading((i) => g.col(i)) : 0;
  const beyond = (i: number, j: number) => {
    const [a, b] = [mid(i), mid(j)];
    const way = i === cells[0] ? -C : C;
    if (dx || dy) return [a[0] + dx * way, a[1] + dy * way];
    const out = [a[0] + (a[0] - b[0]), a[1] + (a[1] - b[1])];
    return out[0] < 0 || out[1] < 0 || out[0] > W || out[1] > W ? out : a;
  };
  let d = '';
  cells.forEach((i, k) => {
    if (!on(i)) return;
    const [cx, cy] = mid(i);
    const prev = cells[k - 1];
    const next = cells[k + 1];
    const arm = (j: number | undefined, other: number | undefined) => {
      if (j === undefined) return other === undefined ? [cx, cy] : beyond(i, other);
      const [ox, oy] = mid(j);
      return [(cx + ox) / 2, (cy + oy) / 2];
    };
    const a = arm(prev, next);
    const b = arm(next, prev);
    d += `M${a[0]} ${a[1]}Q${cx} ${cy} ${b[0]} ${b[1]}`;
  });
  return d;
}

/** The border around a set of squares. */
function border(cells: readonly number[]): string {
  const set = new Set(cells);
  let d = '';
  for (const i of cells) {
    const [l, t] = [x(i), y(i)];
    if (!set.has(g.step(i, [-1, 0]))) d += `M${l} ${t}h${C}`;
    if (!set.has(g.step(i, [1, 0]))) d += `M${l} ${t + C}h${C}`;
    if (!set.has(g.step(i, [0, -1]))) d += `M${l} ${t}v${C}`;
    if (!set.has(g.step(i, [0, 1]))) d += `M${l + C} ${t}v${C}`;
  }
  return d;
}

/** A square of ground, rounded at the corners it shares with no like square. */
function ground(land: readonly number[], i: number): string {
  const like = (dr: number, dc: number) => {
    const j = g.step(i, [dr, dc]);
    return j >= 0 && land[j] === land[i];
  };
  const [u, r, d, l] = [like(-1, 0), like(0, 1), like(1, 0), like(0, -1)];
  const k = (a: boolean, b: boolean) => (a || b ? 0 : 14);
  const [tl, tr, br, bl] = [k(u, l), k(u, r), k(d, r), k(d, l)];
  const [x0, y0, x1, y1] = [x(i), y(i), x(i) + C, y(i) + C];
  return `M${x0 + tl} ${y0}H${x1 - tr}Q${x1} ${y0} ${x1} ${y0 + tr}V${y1 - br}Q${x1} ${y1} ${x1 - br} ${y1}H${x0 + bl}Q${x0} ${y1} ${x0} ${y1 - bl}V${y0 + tl}Q${x0} ${y0} ${x0 + tl} ${y0}z`;
}

function Thing({ v }: { v: number }) {
  if (v === WOODS)
    return (
      <>
        <path d={TRUNK} className="o-wood" />
        <path d={PINE} className="o-pine" />
      </>
    );
  if (v === ORCHARD)
    return (
      <>
        <path d={STEM} className="o-wood" />
        <path d={CROWN} className="o-crop" />
        <path d={FRUIT} className="o-fruit" />
      </>
    );
  if (v === STUMPS)
    return (
      <>
        <path d={STUMP} className="o-wood" />
        <path d={RINGS} className="o-rings" />
        <path d="M21 24h6" className="o-line" />
      </>
    );
  if (v === DROWNED)
    return (
      <>
        <path d={SNAG} className="o-snag" />
        <path d={SNAG} className="o-snag-in" />
        <path d={RIPPLE} className="o-ripple" />
      </>
    );
  return null;
}

export function ValleyMap({
  events,
  land,
  outline,
  marks,
  fresh,
}: {
  events: readonly Happening[];
  land: readonly number[];
  /** Squares to outline. */
  outline: readonly number[] | null;
  /** Squares that differ from today. */
  marks: readonly number[];
  /** Squares that just changed. */
  fresh: readonly number[];
}) {
  const river = events.find((e) => e.kind === 'river')?.cells ?? [];
  const road = events.find((e) => e.kind === 'road')?.cells ?? [];
  const water = course(river, (i) => wet(land[i]));
  const way = course(road, (i) => paved(land[i]));
  const area = outline ? border(outline) : '';
  const inside = new Set(outline ?? []);
  const changed = new Set(fresh);
  let tufts = '';
  let grid = '';
  for (let k = 1; k < SIZE; k++) grid += `M${k * C} 0V${W}M0 ${k * C}H${W}`;
  for (const i of g.cells)
    if (land[i] === GRASS && (i * 7) % 3 === 0)
      tufts += `M${x(i) + 18} ${y(i) + 30}l-2-6m5 6v-8m3 8 2-6`;

  return (
    <svg className="o-map" viewBox={`0 0 ${W} ${W}`} aria-hidden="true">
      <rect width={W} height={W} className="o-grass" />
      {g.cells.map(
        (i) =>
          (land[i] === WOODS || land[i] === ORCHARD || land[i] === STUMPS) && (
            <path
              key={i}
              d={ground(land, i)}
              className={
                land[i] === WOODS ? 'o-floor' : land[i] === ORCHARD ? 'o-soil' : 'o-clearing'
              }
            />
          ),
      )}
      <path d={grid} className="o-grid" />
      <path d={tufts} className="o-tuft" />
      {water && (
        <>
          <path d={water} className="o-bank" />
          <path d={water} className="o-water" />
          <path d={water} className="o-flow" />
        </>
      )}
      {way && (
        <>
          <path d={way} className="o-kerb" />
          <path d={way} className="o-road" />
          <path d={way} className="o-dash" />
        </>
      )}
      {road.map(
        (i, k) =>
          land[i] === BRIDGE && (
            <g
              key={i}
              transform={`translate(${x(i) + 24} ${y(i) + 24}) rotate(${Math.abs((road[k + 1] ?? road[k - 1] ?? i + 1) - i) === 1 ? 0 : 90})`}
            >
              <rect x={-25} y={-14} width={50} height={28} rx={3} className="o-wood" />
              <path d="M-15-14v28M-5-14v28M5-14v28M15-14v28" className="o-line" />
            </g>
          ),
      )}
      {g.cells.map(
        (i) =>
          land[i] !== GRASS &&
          land[i] !== ROAD &&
          land[i] !== RIVER &&
          land[i] !== BRIDGE && (
            <g key={`${i}-${land[i]}`} transform={`translate(${x(i)} ${y(i)})`}>
              <g className={changed.has(i) ? 'o-thing z-appear' : 'o-thing'}>
                <Thing v={land[i]} />
              </g>
            </g>
          ),
      )}
      {outline && (
        <>
          <path
            d={g.cells
              .filter((i) => !inside.has(i))
              .map((i) => `M${x(i)} ${y(i)}h${C}v${C}h-${C}z`)
              .join('')}
            className="o-veil"
          />
          <path d={area} className="o-edge" />
          <path d={area} className="o-edge-in" />
        </>
      )}
      {marks.map((i) => (
        <g key={i} transform={`translate(${x(i)} ${y(i)})`}>
          <rect x={3} y={3} width={42} height={42} rx={8} className="o-miss-in" />
          <rect x={3} y={3} width={42} height={42} rx={8} className="o-miss" />
          <circle cx={38} cy={10} r={7} className="o-miss-dot" />
          <path d="m35.5 7.5 5 5m0-5-5 5" className="o-miss-x" />
        </g>
      ))}
    </svg>
  );
}
