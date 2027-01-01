import type { CSSProperties } from 'react';
import { seatColor } from 'zolvery';

export const FINDS = [
  { one: 'coffee', many: 'coffees' },
  { one: 'book', many: 'books' },
  { one: 'ice cream', many: 'ice creams' },
];

/** One solid silhouette per find on a 24-unit square. */
const MARKS = [
  // A cup on a saucer.
  'M3 8.5h14v5.5a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM17 10h1.6a3.2 3.2 0 0 1 0 6.4H16.4v-2.2h2.1a1 1 0 0 0 0-2H17zM1.5 20.4h17.5v2.2H1.5zM6.6 2.2c1.8 1.2 1.8 2.6.6 3.8-.5.5-.5.8-.3 1.2H9c-.1-.3.1-.5.5-1 1.4-1.6 1-3.2-1.2-4.4zM11.4 2.2c1.8 1.2 1.8 2.6.6 3.8-.5.5-.5.8-.3 1.2h2.1c-.1-.3.1-.5.5-1 1.4-1.6 1-3.2-1.2-4.4z',
  // An open book.
  'M11 5.6C8.6 3.8 5.2 3.4 1.5 4.2v14.6c3.7-.8 7.1-.4 9.5 1.6zM13 5.6c2.4-1.8 5.8-2.2 9.5-1.4v14.6c-3.7-.8-7.1-.4-9.5 1.6z',
  // A scoop on a cone, with a cherry.
  'M12 0.4a2.3 2.3 0 1 0 .01 0zM9.3 4.6a6 6 0 0 0-4.6 5.8h14.6a6 6 0 0 0-4.6-5.8 3.6 3.6 0 0 1-5.4 0zM4.6 11.8h14.8v2.6H4.6zM6.4 15.8h11.2L12 23.8z',
];

export function Mark({ kind }: { kind: number }) {
  return (
    <svg className="ll-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d={MARKS[kind]} fill="currentColor" />
    </svg>
  );
}

/** Each seat's walkers wear a hat of their own, so color is not the only difference. */
const HATS = [
  // A cap.
  'M14 16a10 9 0 0 1 20 0h8v3.5H14z',
  // A top hat.
  'M17 4h14v12h6v4H11v-4h6z',
  // A pointed hat.
  'M24 2l13 17H11z',
  // A bowler with a wide brim.
  'M16 15a8 8 0 0 1 16 0h8a2 2 0 0 1 0 4H8a2 2 0 0 1 0-4z',
];

export const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;

/** A stroller in its seat's color, with a pip for each stop it has left. */
export function Walker({
  seat,
  id,
  left = 1,
  most = 0,
  piece,
}: {
  seat: number;
  id: number;
  left?: number;
  most?: number;
  piece?: string;
}) {
  const gap = 10.5;
  const x0 = 24 - ((most - 1) * gap) / 2;
  return (
    <svg
      className="ll-walker"
      viewBox={most ? '0 0 48 58' : '4 0 40 48'}
      aria-hidden="true"
      data-piece={piece}
      data-side={piece ? `w${id}` : undefined}
      data-home={left === 0 || undefined}
      style={tint(seat)}
    >
      <g className="ll-body">
        <path d="M11 45c0-11 5-17 13-17s13 6 13 17z" />
        <circle cx="24" cy="21" r="9" />
        <path d={HATS[seat % HATS.length]} className="ll-hat" />
      </g>
      {most > 0 && (
        <rect
          className="ll-tray"
          x={x0 - 7}
          y="46.5"
          width={(most - 1) * gap + 14}
          height="13"
          rx="6.5"
        />
      )}
      {Array.from({ length: most }, (_, i) => (
        <circle
          key={i}
          className="ll-pip"
          data-on={i < left || undefined}
          cx={x0 + i * gap}
          cy="53"
          r="3.5"
        />
      ))}
    </svg>
  );
}

/** A chevron on the edge of a stop, pointing to the next. */
export function Onward({ way }: { way: 'right' | 'left' | 'down' }) {
  return (
    <svg className="ll-onward" data-way={way} viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 2.5 8 6l-4 3.5" />
    </svg>
  );
}
