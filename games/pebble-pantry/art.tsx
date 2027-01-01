import type { CSSProperties } from 'react';
import { seatColor } from 'zolvery';

export const NAMES = [
  { one: 'circle', many: 'circles' },
  { one: 'triangle', many: 'triangles' },
  { one: 'diamond', many: 'diamonds' },
];

export const count = (shape: number, n: number) =>
  `${n} ${n === 1 ? NAMES[shape].one : NAMES[shape].many}`;

export const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;

const OUTLINES = [
  'M24 6c10.5 0 18 7.6 18 18.2C42 34.6 34.4 42 23.8 42 13.4 42 6 34.4 6 24.2 6 13.8 13.6 6 24 6z',
  'M20.4 8.6c1.6-2.8 5.6-2.8 7.2 0l15 26.2c1.6 2.8-.4 6.2-3.6 6.2H9c-3.2 0-5.2-3.4-3.6-6.2z',
  'M21 5.6a4.2 4.2 0 0 1 6 0l15.4 15.4a4.2 4.2 0 0 1 0 6L27 42.4a4.2 4.2 0 0 1-6 0L5.6 27a4.2 4.2 0 0 1 0-6z',
];
const SHINES = ['M14 20c1.4-3.6 4.4-6 8-6.6', 'M17.5 30l4.5-8', 'M17 23l6-6'];

/** One pebble. `piece` lets the kit move it. */
export function Pebble({ shape, piece }: { shape: number; piece?: boolean }) {
  return (
    <svg
      className="pp-pebble"
      data-shape={shape}
      data-piece={piece ? `p${shape}` : undefined}
      viewBox="0 0 48 48"
      aria-hidden="true"
    >
      <path className="pp-body" d={OUTLINES[shape]} />
      <path className="pp-shine" d={SHINES[shape]} />
    </svg>
  );
}
