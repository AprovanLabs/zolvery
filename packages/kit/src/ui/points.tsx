import type { ReactNode } from 'react';
import type { HexLayout } from './hex';

/** A straight line between the centers of two cells. */
export type Link = readonly [from: number, to: number];

/** Joins each shown cell to the shown cells right of and below it. */
function lattice(rows: number, cols: number, shown: (i: number) => boolean): Link[] {
  const out: Link[] = [];
  for (let i = 0; i < rows * cols; i++) {
    if (!shown(i)) continue;
    if (i % cols < cols - 1 && shown(i + 1)) out.push([i, i + 1]);
    if (i + cols < rows * cols && shown(i + cols)) out.push([i, i + cols]);
  }
  return out;
}

/**
 * A board of points set wherever you choose, such as a race track. One unit
 * is the width of a cell, so keep neighbors about one unit apart.
 */
export interface Places {
  width: number;
  height: number;
  /** The middle of each cell, from the top left. */
  at: readonly (readonly [x: number, y: number])[];
  /**
   * Points that are no cells, which `trail` and `paths` may pass through to
   * follow a curve. They are numbered on from the last cell.
   */
  bends?: readonly (readonly [x: number, y: number])[];
}

const laid = new WeakMap<Places, HexLayout[]>();

/** Where the cells of a board of places sit, turned around with `flip`. */
export function placesLayout(p: Places, flip = false): HexLayout {
  const known = laid.get(p) ?? [];
  laid.set(p, known);
  const k = flip ? 1 : 0;
  if (known[k]) return known[k];
  const x = p.at.map(([a]) => (flip ? p.width - a : a));
  const y = p.at.map(([, b]) => (flip ? p.height - b : b));
  const order = x.map((_, i) => i).sort((a, b) => y[a] - y[b] || x[a] - x[b]);
  known[k] = { width: p.width, height: p.height, x, y, order, edges: [], faces: [] };
  return known[k];
}

/** The middles of the cells of a board of places, followed by its bends. */
export function placesRoute(p: Places, flip = false): { x: number[]; y: number[] } {
  const { x, y } = placesLayout(p, flip);
  const bends = p.bends ?? [];
  return {
    x: [...x, ...bends.map(([a]) => (flip ? p.width - a : a))],
    y: [...y, ...bends.map(([, b]) => (flip ? p.height - b : b))],
  };
}

/** The layer of lines under the cells of a board played on points. */
export function Points({
  points,
  rows,
  cols,
  flip,
  shown,
  plan,
  ground,
}: {
  points: true | readonly Link[];
  rows: number;
  cols: number;
  flip?: boolean;
  shown: (i: number) => boolean;
  /** Set on a board of places. */
  plan?: HexLayout | null;
  ground?: ReactNode;
}) {
  const at = (i: number) => {
    if (plan) return `${plan.x[i]} ${plan.y[i]}`;
    const p = flip ? rows * cols - 1 - i : i;
    return `${(p % cols) + 0.5} ${Math.floor(p / cols) + 0.5}`;
  };
  const links = points !== true ? points : plan ? [] : lattice(rows, cols, shown);
  return (
    <svg
      className="z-points"
      viewBox={plan ? `0 0 ${plan.width} ${plan.height}` : `0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={links.map(([a, b]) => `M${at(a)}L${at(b)}`).join('')} />
      {ground && (
        <g transform={turned(flip, plan?.width ?? cols, plan?.height ?? rows)}>{ground}</g>
      )}
    </svg>
  );
}

const turned = (flip: boolean | undefined, w: number, h: number) =>
  flip ? `rotate(180 ${w / 2} ${h / 2})` : undefined;

/** Drawing beneath the cells of a board of rows and columns, one unit per cell. */
export function Ground({
  rows,
  cols,
  flip,
  children,
}: {
  rows: number;
  cols: number;
  flip?: boolean;
  children: ReactNode;
}) {
  return (
    <svg
      className="z-backdrop"
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g transform={turned(flip, cols, rows)}>{children}</g>
    </svg>
  );
}
