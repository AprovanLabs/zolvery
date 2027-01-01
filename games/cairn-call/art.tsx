import { type ReactNode, useId } from 'react';
import { type Seat, seatColor } from 'zolvery';
import { STONE_H, STONE_W } from './layout';

// Each stone has its own outline and carving, so it reads in any color.
const KINDS: { fill: string; pale?: boolean; shape: string; mark: ReactNode }[] = [
  // Curl: a smooth oval.
  {
    fill: 'var(--z-wood)',
    shape: 'M30 1c18 0 28 3 28 10S48 21 30 21 2 18 2 11 12 1 30 1z',
    mark: (
      <path d="M29.5 11.2c1.6-1.4 4.2-.6 4.2 1.2 0 2.4-3 3.6-5.6 3.2-3.6-.5-5.4-3-4.8-5.6.8-3.4 5-4.8 8.6-4.2 3.6.6 6 3 6 6" />
    ),
  },
  // Pebble: a dome.
  {
    fill: 'var(--z-paper)',
    shape: 'M4 17C1 8 11 1 30 1s29 7 26 16c-1 3.5-6 4-26 4S5 20.5 4 17z',
    mark: (
      <g className="cc-ink">
        <circle cx="18" cy="12.5" r="3.1" />
        <circle cx="30" cy="12.5" r="3.1" />
        <circle cx="42" cy="12.5" r="3.1" />
      </g>
    ),
  },
  // Slate: a cut slab.
  {
    fill: 'var(--z-ink)',
    pale: true,
    shape: 'M9 1.5h40l9 6.5-2 12.5H5L2 9z',
    mark: <path d="M17 15l5-8M27.5 15l5-8M38 15l5-8" />,
  },
  // Flint: pointed ends.
  {
    fill: 'var(--z-accent)',
    shape: 'M2 11C9 4 18 1 30 1s21 3 28 10c-7 7-16 10-28 10S9 18 2 11z',
    mark: <path d="M17 14l6.5-6 6.5 6 6.5-6 6.5 6" />,
  },
];

/** A stone. It takes the colors of whoever called it. */
export function Stone({ stone, backers = [] }: { stone: number; backers?: readonly Seat[] }) {
  const id = `cc${useId().replace(/\W/g, '')}`;
  const { fill, pale, shape, mark } = KINDS[stone];
  return (
    <svg className="cc-stone" viewBox={`0 0 ${STONE_W} ${STONE_H}`} aria-hidden="true">
      <path d={shape} style={{ fill: backers.length ? seatColor(backers[0]) : fill }} />
      {backers.length > 1 && (
        <>
          <clipPath id={id}>
            <path d={shape} />
          </clipPath>
          <rect
            x="30"
            width="30"
            height={STONE_H}
            clipPath={`url(#${id})`}
            style={{ fill: seatColor(backers[1]) }}
          />
          <path d={shape} />
        </>
      )}
      <g className={pale && !backers.length ? 'cc-mark cc-pale' : 'cc-mark'}>{mark}</g>
    </svg>
  );
}
