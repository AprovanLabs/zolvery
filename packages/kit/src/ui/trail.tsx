// Routes drawn through the cells of a `Grid`. One unit is the distance between neighbors.
import type { ReactNode } from 'react';

/** A route through the middles of cells, drawn beneath what the cells hold. */
export interface Trail {
  /** The cells it passes through. On a board of squares each shares a row or column with the one before. */
  cells: readonly number[];
  /** Any CSS color. Defaults to the board's accent. */
  color?: string;
  /** Thickness as a share of a cell's width. Defaults to 0.3. */
  width?: number;
  /** Ends in an arrowhead. */
  arrow?: boolean;
  /** Keeps both ends this far, as a share of a cell, from the middles of the end cells. */
  inset?: number;
  /** Shifts the route to its right, as a share of a cell, so two can run side by side. */
  offset?: number;
  dashed?: boolean;
  /** A short label, such as a length, on the middle of the route. */
  label?: string | number;
}

/** A plain list of cells draws a faint route with a dot at each stop. */
export type Route = readonly number[] | Trail;

type Point = [number, number];

interface Leg {
  a: Point;
  d: Point;
  from: number;
  to: number;
}

interface Shape {
  trail: Trail;
  plain: boolean;
  thick: number;
  color: string;
  legs: Leg[];
  from: number;
  to: number;
  head: number;
}

interface Piece {
  shape: Shape;
  d: string;
  head?: string;
  dot?: [x: number, y: number, r: number][];
}

const isPlain = (r: Route): r is readonly number[] => Array.isArray(r);
const num = (n: number) => Math.round(n * 1000) / 1000;

function shapeOf(route: Route, points: Point[]): Shape | null {
  const plain = isPlain(route);
  const trail: Trail = plain ? { cells: route, color: 'var(--z-ink)', width: 0.11 } : route;
  const legs: Leg[] = [];
  let total = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const [dx, dy] = [points[k][0] - a[0], points[k][1] - a[1]];
    const len = Math.hypot(dx, dy);
    if (!len) continue;
    legs.push({ a, d: [dx / len, dy / len], from: total, to: total + len });
    total += len;
  }
  if (!legs.length) return null;
  const thick = trail.width ?? 0.3;
  const inset = trail.inset ?? 0;
  return {
    trail,
    plain,
    thick,
    color: trail.color ?? 'var(--z-accent)',
    legs,
    from: inset,
    to: total - inset,
    head: trail.arrow ? Math.max(0.18, thick * 2.4) : 0,
  };
}

const on = (s: Shape, l: Leg, t: number, across = 0): Point => {
  const o = (s.trail.offset ?? 0) + across;
  const u = t - l.from;
  return [l.a[0] + l.d[0] * u - l.d[1] * o, l.a[1] + l.d[1] * u + l.d[0] * o];
};
const legAt = (s: Shape, t: number) => s.legs.find((l) => t <= l.to) ?? s.legs[s.legs.length - 1];

/** The part of a route between two distances along it, moved by `shift`. */
function piece(s: Shape, lo: number, hi: number, shift: Point = [0, 0]): Piece {
  const xy = ([x, y]: Point) => `${num(x - shift[0])} ${num(y - shift[1])}`;
  const stop = s.to - s.head * 0.7;
  let d = '';
  for (const l of s.legs) {
    const a = Math.max(lo, s.from, l.from);
    const b = Math.min(hi, stop, l.to);
    if (b <= a) continue;
    if (!d) d = `M${xy(on(s, l, a))}`;
    d += `L${xy(on(s, l, b))}`;
  }
  const out: Piece = { shape: s, d };
  const base = s.to - s.head;
  const h0 = Math.max(lo, base);
  const h1 = Math.min(hi, s.to);
  if (s.head && h1 > h0) {
    const l = legAt(s, s.to);
    const w = (t: number) => (s.to - t) * 0.62;
    out.head = `M${xy(on(s, l, h1, w(h1)))}L${xy(on(s, l, h0, w(h0)))}L${xy(on(s, l, h0, -w(h0)))}L${xy(on(s, l, h1, -w(h1)))}z`;
  }
  return out;
}

/** Halfway along what shows, clear of the arrowhead. */
const middle = (s: Shape) => (s.from + s.to - s.head * 0.7) / 2;

function Stroke({ shape: s, d, head, dot }: Piece) {
  const { dashed, arrow } = s.trail;
  return (
    <g className={s.plain ? 'z-trail-faint' : undefined}>
      {d && (
        <path
          d={d}
          fill="none"
          stroke={s.color}
          strokeWidth={s.thick}
          strokeLinecap={dashed || arrow ? 'butt' : 'round'}
          strokeLinejoin="round"
          strokeDasharray={dashed ? `${s.thick * 1.6} ${s.thick * 1.2}` : undefined}
        />
      )}
      {head && (
        <path d={head} fill={s.color} stroke={s.color} strokeWidth={0.02} strokeLinejoin="round" />
      )}
      {dot?.map(([x, y, r], k) => (
        <circle key={k} cx={num(x)} cy={num(y)} r={r} fill={s.color} />
      ))}
    </g>
  );
}

const Tag = ({ shape: s, x, y }: { shape: Shape; x: number; y: number }) => (
  <b
    className="z-trail-tag"
    aria-hidden="true"
    style={{ left: `${num(x * 100)}%`, top: `${num(y * 100)}%`, borderColor: s.color }}
  >
    {s.trail.label}
  </b>
);

const dotSize = (k: number) => (k ? 0.12 : 0.18);

/** Routes over the ground of a board whose cells are clear. */
export function TrailLayer({
  routes,
  x,
  y,
  width,
  height,
}: {
  routes: readonly Route[];
  x: readonly number[];
  y: readonly number[];
  width: number;
  height: number;
}) {
  const pieces: Piece[] = [];
  for (const r of routes) {
    const points = (isPlain(r) ? r : r.cells)
      .filter((i) => i >= 0 && i < x.length)
      .map((i): Point => [x[i], y[i]]);
    const s = shapeOf(r, points);
    if (!s) continue;
    const p = piece(s, 0, s.to);
    if (s.plain) p.dot = points.slice(0, -1).map(([a, b], k) => [a, b, dotSize(k)]);
    pieces.push(p);
  }
  return (
    <>
      <svg
        className="z-trail-layer"
        viewBox={`0 0 ${num(width)} ${num(height)}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {pieces.map((p, k) => (
          <Stroke key={k} {...p} />
        ))}
      </svg>
      {pieces.map(({ shape: s }, k) => {
        if (s.trail.label === undefined) return null;
        const t = middle(s);
        const [a, b] = on(s, legAt(s, t), t);
        return <Tag key={k} shape={s} x={a / width} y={b / height} />;
      })}
    </>
  );
}

/**
 * Splits routes into what each cell of a square board draws, since the cells
 * are opaque. With gaps between cells the shares reach past their edges to join.
 */
export function trailShares(
  routes: readonly Route[],
  cols: number,
  size: number,
  flip = false,
  gapped = false,
): Map<number, ReactNode> {
  const shares = new Map<number, { pieces: Piece[]; tags: [Shape, Point][] }>();
  const share = (i: number) => {
    let s = shares.get(i);
    if (!s) {
      s = { pieces: [], tags: [] };
      shares.set(i, s);
    }
    return s;
  };
  const where = (i: number): Point => {
    const p = flip ? size - 1 - i : i;
    return [(p % cols) + 0.5, Math.floor(p / cols) + 0.5];
  };
  const reach = gapped ? 0.6 : 0.505;

  for (const route of routes) {
    const given = isPlain(route) ? route : route.cells;
    const cells: number[] = [];
    const stops: number[] = [];
    for (const c of given) {
      if (!(c >= 0 && c < size)) break;
      if (!cells.length) {
        cells.push(c);
        stops.push(0);
        continue;
      }
      let a = cells[cells.length - 1];
      if (a === c) continue;
      const by =
        Math.floor(a / cols) === Math.floor(c / cols)
          ? Math.sign(c - a)
          : a % cols === c % cols
            ? Math.sign(c - a) * cols
            : 0;
      if (!by) break;
      while (a !== c) {
        a += by;
        cells.push(a);
      }
      stops.push(cells.length - 1);
    }
    const points = cells.map(where);
    const s = shapeOf(route, points);
    if (!s) continue;
    const last = cells.length - 1;
    const t = middle(s);
    const tagged = s.trail.label === undefined ? -1 : Math.min(last, Math.floor(t + 0.5));
    cells.forEach((i, k) => {
      const corner: Point = [points[k][0] - 0.5, points[k][1] - 0.5];
      const p = piece(s, k ? k - reach : -Infinity, k < last ? k + reach : Infinity, corner);
      const stop = s.plain ? stops.indexOf(k) : -1;
      if (stop >= 0 && stop < stops.length - 1) p.dot = [[0.5, 0.5, dotSize(stop)]];
      if (p.d || p.head || p.dot) share(i).pieces.push(p);
      if (k === tagged) {
        const [x, y] = on(s, legAt(s, t), t);
        share(i).tags.push([s, [x - corner[0], y - corner[1]]]);
      }
    });
  }

  const drawn = new Map<number, ReactNode>();
  for (const [i, { pieces, tags }] of shares) {
    drawn.set(
      i,
      <>
        <svg className="z-trail" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          {pieces.map((p, k) => (
            <Stroke key={k} {...p} />
          ))}
        </svg>
        {tags.map(([s, [x, y]], k) => (
          <Tag key={k} shape={s} x={x} y={y} />
        ))}
      </>,
    );
  }
  return drawn;
}
