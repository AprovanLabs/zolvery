import type { CSSProperties } from 'react';
import { seatColor } from 'zolvery';

const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;

/** A wooden block. Each side carries its own mark, and commanders carry a star. */
export function Block({
  id,
  seat,
  boss,
  ghost,
  slow,
}: {
  id: number;
  seat: number;
  boss: boolean;
  ghost?: boolean;
  slow?: boolean;
}) {
  return (
    <svg
      className={ghost ? 'lo-block lo-ghost' : 'lo-block'}
      data-piece={ghost ? undefined : `b${id}`}
      viewBox="0 0 48 48"
      style={tint(seat)}
      aria-hidden="true"
    >
      {boss ? (
        <>
          <rect className="lo-side" x="8" y="9" width="32" height="35" rx="6" />
          <rect className="lo-face" x="8" y="4" width="32" height="34" rx="6" />
          <path
            className="lo-mark"
            d="M24 11l3.1 6.6 7.2.9-5.3 5 1.4 7.1L24 27.1l-6.4 3.5 1.4-7.1-5.3-5 7.2-.9z"
          />
        </>
      ) : (
        <>
          <rect className="lo-side" x="5" y="14" width="38" height="28" rx="5" />
          <rect className="lo-face" x="5" y="9" width="38" height="27" rx="5" />
          {seat === 0 ? (
            <circle className="lo-mark" cx="24" cy="22.5" r="6" />
          ) : (
            <path className="lo-mark" d="M24 15l8 13H16z" />
          )}
        </>
      )}
      {slow && (
        <g className="lo-slow">
          <circle cx="40" cy="10" r="8" />
          <path d="M40 6v4.5l3 2" />
        </g>
      )}
    </svg>
  );
}

export function Woods() {
  return (
    <svg className="lo-ground lo-woods" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M15 8l9 15h-4l6 11H4l6-11H6z" />
      <path d="M33 14l9 15h-4l6 11H22l6-11h-4z" />
    </svg>
  );
}

export function Hill() {
  return (
    <svg className="lo-ground lo-hill" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M3 39C9 22 15 12 24 12s15 10 21 27z" />
      <path className="lo-ridge" d="M14 39c3-8 6-13 10-13s7 5 10 13" />
    </svg>
  );
}

/** A flag, filled in the color of whoever holds it. */
export function Banner({ seat }: { seat: number }) {
  return (
    <svg
      className="lo-banner"
      viewBox="0 0 48 48"
      style={seat >= 0 ? tint(seat) : undefined}
      aria-hidden="true"
    >
      <path d="M14 7v35" />
      <path className="lo-cloth" d="M14 9h24l-6 9 6 9H14z" />
    </svg>
  );
}
