// What holds up a live race played on a board of its own. `Playfield` draws
// the same over its field, and keeps that part to itself.
import type { ReactNode } from 'react';
import { Button, type RunHold, type Seat, type SeatInfo } from 'zolvery';

export function Hold({
  hold,
  me,
  seats,
  hint,
  start,
}: {
  hold: RunHold | null;
  me: Seat | null;
  seats: readonly SeatInfo[];
  hint: ReactNode;
  start: () => void;
}) {
  if (!hold) return null;
  if (hold.kind === 'count')
    return (
      <div className="z-arena-over" role="status">
        <b key={hold.count} className="z-arena-count">
          {hold.count}
        </b>
        <span className="z-arena-hint">{hint}</span>
      </div>
    );
  const who = hold.seats
    .filter((s) => s !== me)
    .map((s) => seats[s]?.name ?? 'a player')
    .join(' and ');
  return (
    <div className="z-arena-over" data-dim>
      <div className="z-arena-card" role="status">
        {hold.kind === 'start' ? (
          <>
            <p>{hint}</p>
            <Button primary onClick={start}>
              Start
            </Button>
          </>
        ) : (
          <p>{hold.kind === 'away' && who ? `Waiting for ${who}…` : 'Connecting…'}</p>
        )}
      </div>
    </div>
  );
}
