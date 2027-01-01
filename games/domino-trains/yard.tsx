import { type CSSProperties, cloneElement, type ReactElement } from 'react';
import {
  DOMINO_FACES,
  type Domino,
  DominoFace,
  dominoId,
  Figure,
  SeatTag,
  seatColor,
} from 'zolvery';
import { endOf, hubTile, type Train } from './rules';

/** A small engine for the shared train. */
const ENGINE = [
  'bM8 14h14v10h16a4 4 0 0 1 4 4v8H8z',
  'kM29 14h7v10h-7z',
  'pM12 18h6v6h-6z',
  'sM5 14h20',
  'kM10 38a5 5 0 1 0 10 0a5 5 0 1 0-10 0z',
  'kM28 38a5 5 0 1 0 10 0a5 5 0 1 0-10 0z',
];
const SHUT = ['sM16 22v-6a8 8 0 0 1 16 0v6', 'bM11 22h26v18H11z', 'kM22 28h4v7h-4z'];
const AJAR = ['sM16 22v-8a8 8 0 0 1 15.5-3', 'bM11 22h26v18H11z', 'kM22 28h4v7h-4z'];

/** One domino lying across, drawn with the kit's own face. */
function Across({ tile, last }: { tile: Domino; last: boolean }) {
  return (
    <svg
      className="z-dom-laid dt-tile"
      data-last={last || undefined}
      viewBox="0 0 80 44"
      aria-hidden="true"
    >
      <g className="z-dom-body">
        <rect className="z-dom-side" x={1.5} y={5.5} width={77} height={37} rx={7} />
        <rect className="z-dom-face" x={1.5} y={1.5} width={77} height={37} rx={7} />
        <g transform="translate(0 40) rotate(-90)">
          {cloneElement(
            DOMINO_FACES.draw(tile) as ReactElement<object>,
            {
              width: 40,
              height: 80,
            } as object,
          )}
        </g>
      </g>
    </svg>
  );
}

export interface Lane {
  train: number;
  /** A word beside the mark, such as "Yours". */
  word?: string;
  /** Whether this player may build here. */
  usable: boolean;
  target: boolean;
  label: string;
}

export function Yard({
  hub,
  trains,
  lanes,
  last,
  round,
  onPick,
}: {
  hub: number;
  trains: Train[];
  lanes: Lane[];
  last?: Domino;
  round: number;
  onPick: (train: number) => void;
}) {
  const shared = trains.length - 1;
  const aiming = lanes.some((l) => l.target);
  return (
    <div
      className="dt-yard"
      data-many={lanes.length > 5 || undefined}
      data-few={lanes.length < 4 || undefined}
    >
      <div className="dt-hub">
        <DominoFace
          small
          key={round}
          tile={hubTile(hub)}
          label={`Hub, double ${hub}`}
          className="z-appear"
        />
      </div>
      <ul className="dt-lanes" aria-label="Trains">
        {lanes.map((l) => {
          const t = trains[l.train];
          const end = endOf({ hub, trains }, l.train);
          const common = l.train === shared;
          return (
            <li
              key={l.train}
              className="dt-lane"
              data-train={l.train}
              data-drop={l.train}
              data-target={l.target || undefined}
              data-shut={!l.usable || undefined}
              data-aside={(aiming && !l.target) || undefined}
              style={common ? undefined : ({ '--dt-seat': seatColor(l.train) } as CSSProperties)}
            >
              {/* biome-ignore lint/a11y/noStaticElementInteractions: a button while it can be chosen */}
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is always set */}
              <div
                className="dt-row"
                role={l.target ? 'button' : 'img'}
                tabIndex={l.target ? 0 : undefined}
                aria-label={l.label}
                onClick={l.target ? () => onPick(l.train) : undefined}
                onKeyDown={
                  l.target
                    ? (e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        onPick(l.train);
                      }
                    : undefined
                }
              >
                <span className="dt-who">
                  {common ? (
                    <Figure layers={ENGINE} color="var(--z-paper)" size={26} still />
                  ) : (
                    <SeatTag seat={l.train} />
                  )}
                </span>
                <span className="dt-track">
                  {t.tiles
                    .slice(-8)
                    .reverse()
                    .map((d) => (
                      <Across
                        key={`${round}.${dominoId(d)}`}
                        tile={d}
                        last={dominoId(d) === last}
                      />
                    ))}
                </span>
                {!common && t.open ? (
                  <span className="dt-word dt-open z-appear">
                    <Figure layers={AJAR} color="var(--z-good)" size={16} still />
                    Open
                  </span>
                ) : (
                  l.word && <span className="dt-word">{l.word}</span>
                )}
                {!l.usable && (
                  <Figure
                    layers={SHUT}
                    color="var(--z-faint)"
                    size={16}
                    still
                    className="dt-shut"
                  />
                )}
                <span key={end} className="dt-end z-bump">
                  {end}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
