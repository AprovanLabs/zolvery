import type { ReactNode } from 'react';
import { type Seat, seatColor } from 'zolvery';

const SHELLS: { fill: string; mark: ReactNode }[] = [
  // Swirl
  {
    fill: 'var(--z-wood)',
    mark: <path d="M23 22.5a2.5 2.5 0 1 1-3-3 6 6 0 1 1-5 7.5 10 10 0 0 1 9-12" />,
  },
  // Dot
  {
    fill: 'var(--z-paper)',
    mark: (
      <g className="sf-ink">
        <circle cx="22" cy="14" r="3.4" />
        <circle cx="14.5" cy="23" r="3.4" />
        <circle cx="29.5" cy="23" r="3.4" />
        <circle cx="22" cy="31" r="3.4" />
      </g>
    ),
  },
  // Stripe
  {
    fill: 'var(--z-ink)',
    mark: <path className="sf-pale" d="M12 17h20M8.5 23.5h27M11.5 30h21" />,
  },
  // Zigzag
  {
    fill: 'var(--z-used)',
    mark: <path d="M11 19l5.5-5 5.5 5 5.5-5 5.5 5M9 28l6.5-5.5 6.5 5.5 6.5-5.5L35 28" />,
  },
];

function Shell({ snail }: { snail: number }) {
  const { fill, mark } = SHELLS[snail];
  return (
    <g className="sf-shell">
      <circle cx="22" cy="23" r="16" style={{ fill }} />
      {mark}
    </g>
  );
}

/** Just the shell, to name a snail in little room. */
export function Emblem({ snail }: { snail: number }) {
  return (
    <svg className="sf-art sf-emblem" viewBox="4 5 36 36" aria-hidden="true">
      <Shell snail={snail} />
    </svg>
  );
}

/** A snail facing right. Its body takes the colors of whoever forecast it. */
export function Snail({ snail, backers = [] }: { snail: number; backers?: readonly Seat[] }) {
  const body = backers.length ? seatColor(backers[0]) : 'var(--z-paper)';
  return (
    <svg className="sf-art sf-snail" viewBox="0 0 60 46" aria-hidden="true">
      <path d="M47 26l-1-11M53 27l3-10" />
      <circle className="sf-ink" cx="46" cy="14" r="3" />
      <circle className="sf-ink" cx="56" cy="16" r="3" />
      <path
        d="M3 43c0-5 5-7 12-7h26c3 0 3-3 3-7a7 7 0 0 1 14 0v6c0 5-4 8-10 8z"
        style={{ fill: body }}
      />
      {backers.length > 1 && (
        <path d="M3 43c0-5 5-7 12-7h15v7z" style={{ fill: seatColor(backers[1]) }} />
      )}
      <circle className="sf-ink" cx="52" cy="29" r="1.6" />
      <path className="sf-thin" d="M50 34.5q2.5 2 5 0" />
      <Shell snail={snail} />
    </svg>
  );
}
