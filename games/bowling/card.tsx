import type { CSSProperties } from 'react';
import { SeatTag, seatColor } from 'zolvery';
import { type Frame, frames, nextBall, total } from './score';

const said = (m: string) => (m === 'X' ? 'strike' : m === '/' ? 'spare' : m === '–' ? 'miss' : m);

function Box({ f, i, last, now }: { f: Frame; i: number; last: boolean; now: boolean }) {
  // A strike sits in the second box, as on a paper card.
  const marks = !last && f.marks[0] === 'X' ? ['', 'X'] : f.marks;
  const boxes = last ? 3 : 2;
  const label = `Frame ${i + 1}${f.marks.length ? `: ${f.marks.map(said).join(', ')}` : ''}${f.total !== null ? `, total ${f.total}` : ''}`;
  return (
    <li
      className="bowl-frame"
      data-now={now || undefined}
      data-last={last || undefined}
      aria-label={label}
    >
      <small aria-hidden="true">{i + 1}</small>
      <span className="bowl-marks" aria-hidden="true">
        {Array.from({ length: boxes }, (_, k) => {
          const m = marks[k] ?? '';
          return (
            <i key={k} data-mark={m === 'X' ? 'x' : m === '/' ? 's' : undefined}>
              {m}
            </i>
          );
        })}
      </span>
      <b aria-hidden="true">{f.total ?? ''}</b>
    </li>
  );
}

/** One player's frames, or several players' one under another. */
export function Card({
  rolls,
  count,
  seats,
  turn,
  frame,
  tagged,
  totals,
}: {
  rolls: number[][];
  count: number;
  seats: number[];
  /** The seat bowling now. */
  turn?: number;
  /** The frame to mark in place of the next one. */
  frame?: number;
  tagged?: boolean;
  totals?: boolean;
}) {
  return (
    <div
      className="bowl-card"
      data-long={count > 5 || undefined}
      style={{ '--n': count - 1 } as CSSProperties}
    >
      {seats.map((seat) => {
        const now = seat === turn ? (frame ?? nextBall(rolls[seat], count)?.frame) : undefined;
        return (
          <div
            key={seat}
            className="bowl-row"
            style={{ '--seat': seatColor(seat) } as CSSProperties}
          >
            {tagged && (
              <span className="bowl-who">
                <SeatTag seat={seat} />
              </span>
            )}
            <ol aria-label="Scorecard">
              {frames(rolls[seat], count).map((f, i) => (
                <Box key={i} f={f} i={i} last={i === count - 1} now={i === now} />
              ))}
            </ol>
            {totals && (
              <span
                className="bowl-total"
                role="img"
                aria-label={`Total ${total(rolls[seat], count)}`}
              >
                {total(rolls[seat], count)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
