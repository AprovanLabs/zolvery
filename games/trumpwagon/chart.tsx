import { type CSSProperties, useMemo, useRef } from 'react';
import {
  Figure,
  type FigureLayers,
  type Point,
  type Seat,
  SeatTag,
  type Suit,
  SuitMark,
  suitName,
  useBoardMotion,
  useSound,
} from 'zolvery';
import type { Land } from './map';
import { outlines, SPACING } from './regions';

// A covered wagon. The canopy carries the trump suit.
const WAGON: FigureLayers = [
  'pM7 27V17C7 8 13 4 24 4s17 4 17 13v10z',
  'sM41 31h5',
  'wM4 27h40l-3 9H7z',
  'pM13 35a5 5 0 1 0 .01 0z',
  'pM35 35a5 5 0 1 0 .01 0z',
  'kM13 39a1 1 0 1 0 .01 0z',
  'kM35 39a1 1 0 1 0 .01 0z',
];

export const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const path = (poly: Point[]) =>
  `M${poly.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;

function Wagon({ suit }: { suit: Suit }) {
  return (
    <span className="tw-wagon" data-piece="wagon">
      <Figure layers={WAGON} />
      <SuitMark suit={suit} />
    </span>
  );
}

export function Chart({
  land,
  route,
  owners,
  open,
  aim,
  onAim,
  onDrive,
  name,
}: {
  land: Land;
  route: readonly number[];
  /** Who claimed each region after the start. */
  owners: readonly Seat[];
  /** Regions the wagon can reach next. */
  open: readonly number[];
  aim: number | null;
  onAim: (i: number | null) => void;
  onDrive?: (i: number) => void;
  name: (seat: Seat) => string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const key = land.at.join(';');
  const { shapes, box } = useMemo(() => {
    const all = outlines(land.at);
    const xs = all.flat().map((p) => p[0]);
    const ys = all.flat().map((p) => p[1]);
    const x = Math.min(...xs) - 6;
    const y = Math.min(...ys) - 6;
    return {
      shapes: all.map(path),
      box: { x, y, w: Math.max(...xs) + 6 - x, h: Math.max(...ys) + 6 - y },
    };
  }, [key]);
  const here = route[route.length - 1];
  useSound(route.length, (was, now) => now > was && { sound: 'rollAlong', force: 0.7 });
  useBoardMotion(root, route.length > 1 ? [route.slice(-2)] : undefined);

  const { w: W, h: H } = box;
  const state = (i: number) =>
    i === here ? 'here' : route.includes(i) ? 'gone' : open.includes(i) ? 'open' : 'far';
  const owner = (i: number) => {
    const k = route.indexOf(i);
    return k > 0 ? owners[k] : undefined;
  };
  const line = route.map((i) => land.at[i].join(',')).join(' ');
  const [hx, hy] = land.at[here];

  return (
    <section
      ref={root}
      className="tw-chart z-grow"
      aria-label="Map"
      data-live={onDrive ? true : undefined}
      style={
        {
          aspectRatio: `${W} / ${H}`,
          '--tw-ratio': (W / H).toFixed(3),
          '--tw-unit': `${(SPACING / W) * 100}cqi`,
        } as CSSProperties
      }
    >
      <svg viewBox={`${box.x} ${box.y} ${W} ${H}`} aria-hidden="true">
        <g className="tw-coast">
          {shapes.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
        {shapes.map((d, i) => {
          const st = state(i);
          const live = !!onDrive && st === 'open';
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: the button over it serves keyboards
            <path
              key={i}
              className="tw-land"
              d={d}
              data-state={st}
              data-aim={aim === i || undefined}
              onClick={live ? () => onDrive(i) : undefined}
              onPointerEnter={live ? (e) => e.pointerType === 'mouse' && onAim(i) : undefined}
              onPointerLeave={live ? () => onAim(null) : undefined}
            />
          );
        })}
        <g className="tw-rims">
          {open.map((i) => (
            <path key={i} d={shapes[i]} data-aim={aim === i || undefined} />
          ))}
        </g>
        {route.length > 1 && <polyline className="tw-trail" points={line} />}
        {aim !== null && open.includes(aim) && (
          <line className="tw-way" x1={hx} y1={hy} x2={land.at[aim][0]} y2={land.at[aim][1]} />
        )}
      </svg>
      {land.at.map(([x, y], i) => {
        const st = state(i);
        const o = owner(i);
        const suit = land.suits[i];
        const worth = land.points[i];
        const style: CSSProperties = {
          left: `${((x - box.x) / W) * 100}%`,
          top: `${((y - box.y) / H) * 100}%`,
          width: `${((SPACING * 0.86) / W) * 100}%`,
        };
        const what = `${cap(suitName(suit))}, ${pts(worth)}`;
        const label =
          st === 'here'
            ? `Wagon on ${suitName(suit)}${o === undefined ? '' : `, claimed by ${name(o)}`}`
            : st === 'gone'
              ? o === undefined
                ? 'Start'
                : `${what}, claimed by ${name(o)}`
              : st === 'open'
                ? `${what}, in reach`
                : what;
        const inside =
          st === 'here' ? (
            <Wagon suit={suit} />
          ) : st === 'gone' ? (
            o === undefined ? (
              <span className="tw-start" />
            ) : (
              <SeatTag seat={o} />
            )
          ) : (
            <span className="tw-lot">
              <SuitMark suit={suit} />
              <b>{worth}</b>
            </span>
          );
        return onDrive && st === 'open' ? (
          <button
            key={i}
            type="button"
            className="tw-spot"
            data-place={i}
            data-state={st}
            data-aim={aim === i || undefined}
            style={style}
            aria-label={`Drive to ${suitName(suit)} for ${pts(worth)}`}
            onClick={() => onDrive(i)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && onAim(i)}
            onPointerLeave={() => onAim(null)}
            onFocus={(e) => e.currentTarget.matches(':focus-visible') && onAim(i)}
            onBlur={() => onAim(null)}
          >
            {inside}
          </button>
        ) : (
          <span
            key={i}
            className="tw-spot"
            role="img"
            aria-label={label}
            data-place={i}
            data-state={st}
            style={style}
          >
            {inside}
          </span>
        );
      })}
    </section>
  );
}
