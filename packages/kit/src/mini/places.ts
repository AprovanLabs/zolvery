// Words for where something is and which way it goes.
import type { MiniIcon } from './types';

const ORD = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];
export const ord = (i: number) => ORD[i] ?? `number ${i + 1}`;

/** Where the cell at row `r` and column `c` lies on a grid. */
export function cellPlace(r: number, c: number, R: number, C: number): string[] {
  if (R === 1) return slotPlace(c, C);
  if (C === 1) return slotPlace(r, R, true);
  const edgeV = r === 0 || r === R - 1;
  const edgeH = c === 0 || c === C - 1;
  const v =
    r === 0
      ? 'top'
      : r === R - 1
        ? 'bottom'
        : Math.abs(r - (R - 1) / 2) < 0.6
          ? 'middle'
          : r < R / 2
            ? 'upper'
            : 'lower';
  const h =
    c === 0
      ? 'left'
      : c === C - 1
        ? 'right'
        : Math.abs(c - (C - 1) / 2) < 0.6
          ? 'center'
          : c < C / 2
            ? 'left'
            : 'right';
  const where =
    edgeV && edgeH
      ? `${v} ${h} corner`
      : v === 'middle' && h === 'center'
        ? 'center of the board'
        : R > 3 && edgeV
          ? `${v} edge, ${h}`
          : C > 3 && edgeH
            ? `${h} edge, ${v}`
            : `${v} ${h}`;
  return [`row ${r + 1} from top, column ${c + 1} from left`, where];
}

/** Where slot `i` of `n` lies in a row. */
export function slotPlace(i: number, n: number, down = false): string[] {
  if (n < 2) return [];
  const out = [`${ord(i)} from the ${down ? 'top' : 'left'} (${i + 1} of ${n})`];
  if (i === 0) out.push(down ? 'top, first' : 'leftmost, far left');
  else if (i === n - 1) out.push(down ? 'bottom, last' : 'rightmost, far right, last');
  else if (Math.abs(i - (n - 1) / 2) < 0.6) out.push('middle, center');
  else out.push(`${ord(n - 1 - i)} from the ${down ? 'bottom' : 'right'}`);
  return out;
}

type Point = readonly [x: number, y: number];

/** The region of a map that holds a point given as fractions across and down. */
export function areaPlace([x, y]: Point): string {
  const v = y < 1 / 3 ? 'top' : y > 2 / 3 ? 'bottom' : 'middle';
  const h = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : 'center';
  return v === 'middle' && h === 'center' ? 'center' : `${v} ${h}`;
}

/** Which way it is from one point to another. A grid's points are cells, a map's fractions. */
export function wayBetween(
  from: Point,
  to: Point,
  grid: boolean,
): { words: string; way: string; far: number; icon: MiniIcon } | undefined {
  const least = grid ? 0 : 0.05;
  const dx = Math.abs(to[0] - from[0]) > least ? to[0] - from[0] : 0;
  const dy = Math.abs(to[1] - from[1]) > least ? to[1] - from[1] : 0;
  const v: MiniIcon | '' = dy < 0 ? 'up' : dy > 0 ? 'down' : '';
  const h: MiniIcon | '' = dx < 0 ? 'left' : dx > 0 ? 'right' : '';
  if (!v && !h) return;
  const far = grid ? Math.max(Math.abs(dx), Math.abs(dy)) : 0;
  const way = v && h ? `${v} and ${h}, diagonally` : v || h;
  return {
    words: `moves ${way}${far ? `, ${far} ${far === 1 ? 'square' : 'squares'}` : ''}`,
    way,
    far,
    icon: Math.abs(dy) > Math.abs(dx) ? (v as MiniIcon) : (h as MiniIcon),
  };
}
