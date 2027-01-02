// Drawing pieces for real-time free-for-all games built on `freeForAll`.
import type { ReactNode } from 'react';
import type { Seat } from '../api';
import { seatColor } from './base';
import { EMBLEMS } from './named';
import { RunnerFigure, type RunnerFigureProps } from './sport';

/** The shape that stands for a seat, drawn in SVG around (x, y). */
export function SeatEmblem({
  seat,
  x,
  y,
  r = 10,
  fill = 'var(--z-paper)',
}: {
  seat: Seat;
  x: number;
  y: number;
  r?: number;
  fill?: string;
}) {
  const k = r / 8;
  return (
    <path
      d={EMBLEMS[seat % EMBLEMS.length]}
      transform={`translate(${x} ${y}) scale(${k}) translate(-12 -12)`}
      fill={fill}
      stroke="var(--z-ink)"
      strokeWidth={2.2}
      strokeLinejoin="round"
    />
  );
}

/** A `RunnerFigure` for games where everyone plays for themselves, marked with its seat's shape. */
export function FreeRunner(props: RunnerFigureProps) {
  const [x, y] = props.view.at(props.at.x, props.at.y);
  const r = props.r ?? 20;
  return (
    <g transform={props.transform}>
      <RunnerFigure {...props} transform={undefined} />
      <g opacity={props.dim ? 0.6 : undefined}>
        <circle cx={x} cy={y} r={r * 0.62} fill={seatColor(props.side)} />
        <SeatEmblem seat={props.side} x={x} y={y} r={r * 0.5} />
      </g>
    </g>
  );
}

/** A note for `Seats` led by the seat's shape, so players can match names to `FreeRunner`s. */
export function SeatKey({ seat, children }: { seat: Seat; children?: ReactNode }) {
  return (
    <span data-key={seat}>
      <svg
        width="1.5em"
        height="1.5em"
        viewBox="0 0 24 24"
        aria-hidden="true"
        style={{ verticalAlign: '-0.4em', marginRight: children ? '0.3em' : 0 }}
      >
        <SeatEmblem seat={seat} x={12} y={12} r={10} fill={seatColor(seat)} />
      </svg>
      {children}
    </span>
  );
}
