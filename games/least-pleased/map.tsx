import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Point, seatColor } from 'zolvery';
import { type Side, soften } from './look';
import { mirrorMap, regionMap } from './regions';

const num = (v: number) => Math.round(v * 100) / 100;
const path = (line: readonly Point[]) => line.map((p) => `${num(p[0])} ${num(p[1])}`).join('L');

const WAYS: Record<string, Point> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export interface Spot {
  label: string;
  content: ReactNode;
  open?: boolean;
  home?: boolean;
}

export function IslandMap({
  points,
  way,
  own,
  spot,
  first,
  who = 0,
  seats,
  onPick,
}: {
  points: Point[];
  way: number;
  own: readonly number[];
  spot: (i: number) => Spot;
  first: number;
  /** Whose color tints the free land in reach. */
  who?: number;
  seats: readonly number[];
  onPick?: (i: number) => void;
}) {
  const id = `${way}:${points.join(';')}`;
  const { map, drawn } = useMemo(() => {
    const map = mirrorMap(regionMap(points), way);
    return { map, drawn: soften(map) };
  }, [id]);
  const [l, t, w, h] = drawn.box;
  const [focus, setFocus] = useState(first);
  const box = useRef<HTMLDivElement>(null);

  const steer = (e: KeyboardEvent, i: number) => {
    const way = WAYS[e.key];
    if (!way) return;
    e.preventDefault();
    const [x, y] = map.regions[i].center;
    let to = -1;
    let low = Infinity;
    map.regions.forEach(({ center: [cx, cy] }, j) => {
      const along = (cx - x) * way[0] + (cy - y) * way[1];
      const aside = Math.abs((cx - x) * way[1] + (cy - y) * way[0]);
      if (along <= 1 || aside > along * 1.6) return;
      const cost = along + aside * 2;
      if (cost < low) [to, low] = [j, cost];
    });
    if (to >= 0) box.current?.querySelector<HTMLElement>(`[data-parcel="${to}"]`)?.focus();
  };

  const inner = drawn.sides.filter((s) => s.b >= 0);
  const lines = (list: Side[]) => list.map((s) => `M${path(s.line)}`).join('');
  const spots = map.regions.map((_, i) => spot(i));
  const tint = (k: number, share: number) =>
    `color-mix(in srgb, ${seatColor(seats[k])} ${share}%, var(--z-paper))`;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={box}
      className="lp-map z-grow"
      role="group"
      aria-label="Island"
      style={{ aspectRatio: `${w} / ${h}`, '--lp-ratio': num(w / h) } as CSSProperties}
    >
      <svg viewBox={drawn.box.join(' ')} aria-hidden="true">
        <path className="lp-shore" d={lines(drawn.sides.filter((s) => s.b < 0))} />
        {drawn.shapes.map((d, i) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: the button over it serves keyboards
          <path
            key={i}
            d={`M${path(d)}Z`}
            className="lp-land"
            data-live={onPick ? true : undefined}
            style={{
              fill: own[i] >= 0 ? tint(own[i], 62) : spots[i].open ? tint(who, 20) : undefined,
            }}
            onClick={onPick && (() => onPick(i))}
          />
        ))}
        <path className="lp-seam" d={lines(inner.filter((s) => own[s.a] === own[s.b]))} />
        <path
          className="lp-edge"
          d={lines(drawn.sides.filter((s) => s.b < 0 || own[s.a] !== own[s.b]))}
        />
      </svg>
      {map.regions.map(({ center: [x, y], room }, i) => {
        const s = spots[i];
        const size = Math.min(room, drawn.room * 1.25) * 2.05;
        const props = {
          className: 'lp-spot',
          'aria-label': s.label,
          'data-parcel': i,
          'data-open': s.open || undefined,
          'data-home': s.home || undefined,
          'data-own': own[i] >= 0 ? own[i] : undefined,
          style: {
            left: `${((x - l) / w) * 100}%`,
            top: `${((y - t) / h) * 100}%`,
            width: `${(size / w) * 100}%`,
          },
        };
        return onPick ? (
          <button
            key={i}
            type="button"
            {...props}
            tabIndex={i === focus ? 0 : -1}
            onFocus={() => setFocus(i)}
            onKeyDown={(e) => steer(e, i)}
            onClick={() => onPick(i)}
          >
            {s.content}
          </button>
        ) : (
          <span key={i} role="img" {...props}>
            {s.content}
          </span>
        );
      })}
    </div>
  );
}
