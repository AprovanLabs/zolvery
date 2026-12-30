// Lays out and paints the hex boards that `Grid` draws. One unit is the distance between neighbors.
import { type CSSProperties, memo, type ReactNode } from 'react';
import type { Seat } from '../api';
import { HEX_DIRS, type HexShape } from '../play/hex';
import { seatColor, vars } from './base';

const ROW = Math.sqrt(3) / 2;
const f = (n: number) => Math.round(n * 1000) / 1000;

export interface HexLayout {
  width: number;
  height: number;
  x: number[];
  y: number[];
  /** Cells in reading order as drawn. */
  order: number[];
  /** Neighbor pairs and triangles of three mutual neighbors. */
  edges: [number, number][];
  faces: [number, number, number][];
}

const cache = new WeakMap<HexShape, Map<string, HexLayout>>();

/** Where each cell sits once the board is turned `turn` sixths clockwise. */
export function hexLayout(h: HexShape, turn: number, margin: number): HexLayout {
  const sixths = ((Math.round(turn) % 6) + 6) % 6;
  const key = `${sixths}:${margin}`;
  const known = cache.get(h) ?? new Map<string, HexLayout>();
  cache.set(h, known);
  const hit = known.get(key);
  if (hit) return hit;

  const x: number[] = [];
  const y: number[] = [];
  for (const i of h.cells) {
    let r = h.row(i);
    let c = h.col(i);
    for (let k = 0; k < sixths; k++) [r, c] = [r + c, -r];
    x.push(c + r / 2);
    y.push(r * ROW);
  }
  const left = Math.min(x[0] ?? 0, ...x) - margin;
  const top = Math.min(y[0] ?? 0, ...y) - margin;
  for (const i of h.cells) {
    x[i] -= left;
    y[i] -= top;
  }
  const edges: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (const i of h.cells)
    for (let d = 0; d < 3; d++) {
      const j = h.step(i, HEX_DIRS[d]);
      if (j < 0) continue;
      edges.push([i, j]);
      const k = h.step(i, HEX_DIRS[d + 1]);
      if (d < 2 && k >= 0) faces.push([i, j, k]);
    }
  const layout = {
    width: Math.max(margin, ...x) + margin,
    height: Math.max(margin, ...y) + margin,
    x,
    y,
    order: h.cells.slice().sort((a, b) => f(y[a]) - f(y[b]) || x[a] - x[b]),
    edges,
    faces,
  };
  known.set(key, layout);
  return layout;
}

/** The cell an arrow key reaches from `i`, or -1. */
export function hexToward(
  l: HexLayout,
  i: number,
  [down, right]: readonly [number, number],
  ok: (j: number) => boolean,
) {
  let best = -1;
  let least = Infinity;
  for (let j = 0; j < l.x.length; j++) {
    if (j === i || !ok(j)) continue;
    const dx = l.x[j] - l.x[i];
    const dy = l.y[j] - l.y[i];
    const along = dx * right + dy * down;
    const across = Math.abs(dx * down - dy * right);
    if (along < 0.1 || across > along * 1.2) continue;
    // Of two equally near cells, take the one nearer the middle.
    const drift = Math.hypot(l.x[j] - l.width / 2, l.y[j] - l.height / 2) * 0.001;
    const cost = along + across + drift;
    if (cost < least) {
      least = cost;
      best = j;
    }
  }
  return best;
}

/** The nearest cell within `reach` of a point, or -1. */
export function hexNear(
  l: HexLayout,
  x: number,
  y: number,
  reach: number,
  ok: (j: number) => boolean,
) {
  let best = -1;
  let least = reach;
  for (let j = 0; j < l.x.length; j++) {
    const d = Math.hypot(l.x[j] - x, l.y[j] - y);
    if (d < least && ok(j)) {
      least = d;
      best = j;
    }
  }
  return best;
}

export const hexPlace = (l: HexLayout, i: number): CSSProperties => ({
  left: `${f(((l.x[i] - 0.5) / l.width) * 100)}%`,
  top: `${f(((l.y[i] - 0.5) / l.height) * 100)}%`,
});

interface Face {
  tone?: string;
  seat?: Seat;
  last?: boolean;
  selected?: boolean;
  hidden?: boolean;
  empty?: boolean;
  disabled?: boolean;
}

const at = (l: HexLayout, i: number) => `${f(l.x[i])} ${f(l.y[i])}`;

/** A path over the given cells and whatever joins them. */
function blob(l: HexLayout, has: (i: number) => boolean) {
  let d = '';
  for (let i = 0; i < l.x.length; i++) if (has(i)) d += `M${at(l, i)}h0`;
  for (const [a, b] of l.edges) if (has(a) && has(b)) d += `M${at(l, a)}L${at(l, b)}`;
  for (const [a, b, c] of l.faces)
    if (has(a) && has(b) && has(c)) d += `M${at(l, a)}L${at(l, b)}L${at(l, c)}z`;
  return d;
}

function hexagon(l: HexLayout, i: number, scale: number) {
  const r = scale / Math.sqrt(3);
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k + Math.PI / 6;
    d += `${k ? 'L' : 'M'}${f(l.x[i] + r * Math.cos(a))} ${f(l.y[i] + r * Math.sin(a))}`;
  }
  return `${d}z`;
}

export const PEG_MARGIN = 0.72;
export const TILE_MARGIN = 0.68;
export const FRAME_MARGIN = 0.9;

const viewBox = (l: HexLayout) => `0 0 ${f(l.width)} ${f(l.height)}`;

/** The silhouette, zones, and lines of a peg board, redrawn only when they change. */
const PegGround = memo(function PegGround({ layout: l, map }: { layout: HexLayout; map: string }) {
  const owner = map.split(',');
  const shown = (i: number) => owner[i] !== 'x';
  const all = blob(l, shown);
  const seats = [...new Set(owner.filter((o) => o !== '' && o !== 'x'))];
  let lines = '';
  for (const [a, b] of l.edges) if (shown(a) && shown(b)) lines += `M${at(l, a)}L${at(l, b)}`;
  return (
    <>
      <path className="z-hex-edge" d={all} strokeWidth={1.3} transform="translate(0 0.12)" />
      <path className="z-hex-edge" d={all} strokeWidth={1.3} />
      <path className="z-hex-ground" d={all} strokeWidth={1.16} />
      {seats.map((s) => (
        <path
          key={s}
          className="z-hex-zone"
          style={vars({ '--z-c-own': seatColor(Number(s)) })}
          d={blob(l, (i) => owner[i] === s)}
          strokeWidth={0.96}
        />
      ))}
      <path className="z-hex-lines" d={lines} />
    </>
  );
});

/** Everything painted beneath the cells of a hex board. */
export function HexGround({
  layout: l,
  cells,
  look,
  dark,
  live,
}: {
  layout: HexLayout;
  cells: readonly Face[];
  look: string;
  dark?: (i: number) => boolean;
  live?: boolean;
}) {
  let body: ReactNode;
  if (look === 'pegs') {
    const map = cells.map((c) => (c.hidden ? 'x' : (c.seat ?? ''))).join(',');
    body = <PegGround layout={l} map={map} />;
  } else {
    const joined = look === 'plain' || look === 'checkered';
    const framed = look === 'framed';
    const scale = joined ? 1 : framed ? 0.86 : 0.9;
    const visible = l.order.filter((i) => !cells[i].hidden);
    const all = joined || framed ? visible.map((i) => hexagon(l, i, 1)).join('') : '';
    const lifted = (c: Face) => look === 'raised' && live && !c.disabled && !c.empty;
    const under =
      look === 'raised'
        ? visible
            .filter((i) => lifted(cells[i]))
            .map((i) => hexagon(l, i, scale))
            .join('')
        : '';
    const rim = framed ? 0.5 : 0.14;
    body = (
      <>
        {all && (
          <>
            <path className="z-hex-edge" d={all} strokeWidth={rim} transform="translate(0 0.1)" />
            <path className="z-hex-edge" d={all} strokeWidth={rim} />
          </>
        )}
        {framed && <path className="z-hex-frame" d={all} strokeWidth={0.36} />}
        {under && (
          <path className="z-hex-edge" d={under} strokeWidth={0.06} transform="translate(0 0.08)" />
        )}
        {visible.map((i) => {
          const c = cells[i];
          return (
            <path
              key={i}
              className="z-hex-face"
              d={hexagon(l, i, scale)}
              data-tone={c.tone}
              data-dark={dark?.(i) || undefined}
              data-own={c.seat === undefined ? undefined : true}
              data-last={c.last || undefined}
              data-selected={c.selected || undefined}
              data-empty={c.empty || undefined}
              data-off={(look === 'raised' && live && c.disabled) || undefined}
              style={c.seat === undefined ? undefined : vars({ '--z-c-own': seatColor(c.seat) })}
            />
          );
        })}
      </>
    );
  }
  return (
    <svg className="z-hex-back" viewBox={viewBox(l)} aria-hidden="true">
      {body}
    </svg>
  );
}

/** Routes drawn over the holes of a hex board and beneath its pieces. */
export function HexTrail({
  layout: l,
  trail,
}: {
  layout: HexLayout;
  trail: readonly (readonly number[])[];
}) {
  return (
    <svg className="z-hex-back z-hex-over" viewBox={viewBox(l)} aria-hidden="true">
      {trail.map((path, k) => {
        const p = path.filter((i) => i >= 0 && i < l.x.length);
        if (p.length < 2) return null;
        return (
          <g key={k} className="z-hex-trail">
            <path d={p.map((i, n) => `${n ? 'L' : 'M'}${at(l, i)}`).join('')} />
            {p.slice(0, -1).map((i, n) => (
              <circle key={n} cx={f(l.x[i])} cy={f(l.y[i])} r={n ? 0.12 : 0.18} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
