// Where cards lie in a trick for five to eight seats.

/** The most seats a trick arranges. Larger tables lay cards out in a row. */
export const RING_MOST = 8;

/** Seats in the far and the near row. */
const ROWS: Record<number, [number, number]> = { 5: [2, 3], 6: [3, 3], 7: [4, 3], 8: [4, 4] };

export interface RingPlace {
  /** The grid row: 1 is the far one, 2 the near one. */
  row: number;
  /** The grid column, from 1. Each place spans two. */
  col: number;
  /** The way cards arrive from. */
  from: 'n' | 's' | 'e' | 'w';
}

/** Places for `count` seats, from the viewer clockwise, or undefined for other counts. */
export function ring(count: number): RingPlace[] | undefined {
  const rows = ROWS[count];
  if (!rows) return;
  const [far, near] = rows;
  const across = Math.max(far, near);
  const at = (row: number, i: number, from: RingPlace['from']): RingPlace => ({
    row,
    col: 1 + across - rows[row - 1] + i * 2,
    from,
  });
  const home = Math.floor((near - 1) / 2);
  const places = [at(2, home, 's')];
  for (let i = home - 1; i >= 0; i--) places.push(at(2, i, 'w'));
  for (let i = 0; i < far; i++) places.push(at(1, i, 'n'));
  for (let i = near - 1; i > home; i--) places.push(at(2, i, 'e'));
  return places;
}
