import { type KeyboardEvent, memo, type PointerEvent, useEffect, useRef, useState } from 'react';
import { type LatLon, type MapChart, offChart, onChart } from '../play/geo';
import { cx } from './base';
import type { Tone } from './pieces';

export interface MapPin extends LatLon {
  /** Written beside the pin. */
  name?: string;
  /** `pin` stands on its point, `ring` is hollow, and `square` and `dot` sit on it. */
  shape?: 'dot' | 'ring' | 'square' | 'pin' | 'bullseye';
  tone?: Tone;
  /** Radius in chart units. Defaults to 9. */
  size?: number;
  /** A short mark inside the dot. */
  mark?: string | number;
  /** Quieter, for places that matter less. */
  faint?: boolean;
  /** Names the pin for styles, as `data-kind`. */
  kind?: string;
  className?: string;
}

export interface MapLine {
  path: readonly LatLon[];
  dashed?: boolean;
  className?: string;
}

/** One country or state drawn over the land, to color on its own. */
export interface MapArea {
  id: string;
  /** An SVG path in chart units. */
  d: string;
  tone?: Tone;
  /** Leaves the area empty inside a dashed outline. */
  empty?: boolean;
  /** Names the area for styles, as `data-kind`. */
  kind?: string;
}

type Spot = { x: number; y: number };
interface Box extends Spot {
  w: number;
  h: number;
}
/** The part in view: its top left corner in chart units and the zoom. */
interface Lens {
  x: number;
  y: number;
  z: number;
}

const FONT = 22;
const WHOLE: Lens = { x: 0, y: 0, z: 1 };

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Small marks along a line, so names keep off it. */
function along(line: Spot[]): Box[] {
  const out: Box[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const n = Math.min(200, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12));
    for (let k = 1; k < n; k++)
      out.push({
        x: a.x + ((b.x - a.x) * k) / n - 3,
        y: a.y + ((b.y - a.y) * k) / n - 3,
        w: 6,
        h: 6,
      });
  }
  return out;
}

/** Puts each name on the side of its pin with the most room. */
function place(
  pins: (Spot & { name: string; gap: number })[],
  lines: Box[],
  W: number,
  H: number,
  taken: Box[],
) {
  for (const p of pins) taken.push({ x: p.x - 12, y: p.y - 12, w: 24, h: 24 });
  return pins.map((p) => {
    const w = p.name.length * FONT * 0.58;
    const h = FONT;
    const g = p.gap;
    const spots: Box[] = [
      { x: p.x + g, y: p.y - h / 2, w, h },
      { x: p.x - g - w, y: p.y - h / 2, w, h },
      { x: p.x - w / 2, y: p.y - g - h, w, h },
      { x: p.x - w / 2, y: p.y + g, w, h },
      { x: p.x + 10, y: p.y - 12 - h, w, h },
      { x: p.x - 10 - w, y: p.y - 12 - h, w, h },
      { x: p.x + 10, y: p.y + 12, w, h },
      { x: p.x - 10 - w, y: p.y + 12, w, h },
      { x: p.x + 15, y: p.y - h, w, h },
      { x: p.x + 15, y: p.y, w, h },
      { x: p.x - 15 - w, y: p.y - h, w, h },
      { x: p.x - 15 - w, y: p.y, w, h },
      { x: p.x - w * 0.2, y: p.y - 15 - h, w, h },
      { x: p.x - w * 0.8, y: p.y - 15 - h, w, h },
      { x: p.x - w * 0.2, y: p.y + 15, w, h },
      { x: p.x - w * 0.8, y: p.y + 15, w, h },
      { x: p.x - w / 2, y: p.y - 32 - h, w, h },
      { x: p.x - w / 2, y: p.y + 32, w, h },
    ].map((b) => ({ ...b, x: Math.max(6, Math.min(W - 6 - w, b.x)) }));
    let pick = spots[0];
    let least = Number.POSITIVE_INFINITY;
    spots.forEach((b, k) => {
      let cost = k < 4 ? k : k < 16 ? 20 + k : 200 + k;
      if (b.y < 4 || b.y + h > H - 4) cost += 5000;
      for (const t of taken) cost += overlap(b, t) * 4;
      for (const t of lines) cost += overlap(b, t) / 2;
      if (cost < least) {
        least = cost;
        pick = b;
      }
    });
    taken.push(pick);
    return { x: pick.x + w / 2, y: pick.y + h * 0.82 };
  });
}

const Ground = memo(function Ground({ chart }: { chart: MapChart }) {
  return (
    <>
      <path className="z-map-land" d={chart.land} fillRule="evenodd" />
      {chart.rivers && <path className="z-map-rivers" d={chart.rivers} />}
      {chart.lines && <path className="z-map-borders" d={chart.lines} />}
      {chart.lakes && <path className="z-map-lake" d={chart.lakes} />}
    </>
  );
});

function Shape({ pin }: { pin: MapPin }) {
  const r = pin.size ?? 9;
  switch (pin.shape) {
    case 'square':
      return <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={3} />;
    case 'pin':
      return (
        <>
          <path d="M0 0C-6-10-15-19-15-29a15 15 0 0 1 30 0C15-19 6-10 0 0z" />
          <circle className="z-map-core" cy={-29} r={5.5} />
        </>
      );
    case 'bullseye':
      return (
        <>
          <circle r={r} />
          <circle className="z-map-core" r={r * 0.4} />
        </>
      );
    default:
      return <circle r={r} />;
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function hold(l: Lens, W: number, H: number, most: number): Lens {
  const z = clamp(l.z, 1, most);
  return { z, x: clamp(l.x, 0, W - W / z), y: clamp(l.y, 0, H - H / z) };
}

/** Zooms to `z`, keeping the chart point under screen point `at` still. */
function zoomAt(l: Lens, z: number, at: Spot, W: number, H: number, most: number): Lens {
  const next = clamp(z, 1, most);
  return hold(
    { z: next, x: l.x + at.x / l.z - at.x / next, y: l.y + at.y / l.z - at.y / next },
    W,
    H,
    most,
  );
}

function framing(points: Spot[], W: number, H: number, most: number): Lens {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const z = clamp(Math.min(W / ((x1 - x0) * 2.6 + 80), H / ((y1 - y0) * 2.6 + 80)), 1, most);
  if (z < 1.3) return WHOLE;
  return hold({ z, x: (x0 + x1) / 2 - W / z / 2, y: (y0 + y1) / 2 - H / z / 2 }, W, H, most);
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * A flat map with pins, lines, and `areas` such as countries. The first pin lies on top and places its
 * name first. `zoom` lets players zoom in that many times with buttons, a
 * pinch, or the wheel, and drag to look around. `onPick` hears the place
 * tapped, and arrow keys move `cursor`. `frame` zooms to show those places.
 * A new `scene` starts over from the whole map. While `chart` is
 * null it holds its place at `size`.
 */
export function RegionMap({
  chart,
  label,
  areas,
  pins = [],
  lines = [],
  zoom = 1,
  onPick,
  cursor,
  frame,
  scene = '',
  size = [600, 440],
  className,
}: {
  chart: MapChart | null;
  label: string;
  areas?: readonly MapArea[];
  pins?: readonly MapPin[];
  lines?: readonly MapLine[];
  zoom?: number;
  onPick?: (at: LatLon) => void;
  cursor?: LatLon | null;
  frame?: readonly LatLon[];
  scene?: string | number;
  size?: [width: number, height: number];
  className?: string;
}) {
  const W = chart?.width ?? size[0];
  const H = chart?.height ?? size[1];
  const svg = useRef<SVGSVGElement>(null);
  const [moved, setMoved] = useState<{ of: string; lens: Lens } | null>(null);
  const touches = useRef(new Map<number, Spot>());
  const gesture = useRef<{ from: Spot; lens: Lens; gap: number; mid: Spot; drag: boolean } | null>(
    null,
  );

  const most = Math.max(1, zoom);
  const of = `${scene}:${frame?.map((p) => `${p.lat},${p.lon}`).join(' ') ?? ''}`;
  const lens =
    moved && moved.of === of
      ? moved.lens
      : chart && frame?.length && most > 1
        ? framing(
            frame.map((p) => onChart(chart, p)),
            W,
            H,
            Math.min(most, 2.2),
          )
        : WHOLE;
  const now = useRef(lens);
  now.current = lens;
  const look = (l: Lens) => {
    now.current = l;
    setMoved({ of, lens: l });
  };
  const latest = useRef(look);
  latest.current = look;

  const screen = (e: { clientX: number; clientY: number }): Spot => {
    const b = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * W, y: ((e.clientY - b.top) / b.height) * H };
  };

  const zooms = most > 1 && !!chart;
  useEffect(() => {
    const el = svg.current;
    if (!zooms || !el) return;
    const wheel = (e: WheelEvent) => {
      const l = now.current;
      if (e.deltaY > 0 && l.z <= 1 && !e.ctrlKey) return;
      e.preventDefault();
      const b = el.getBoundingClientRect();
      const at = {
        x: ((e.clientX - b.left) / b.width) * W,
        y: ((e.clientY - b.top) / b.height) * H,
      };
      const by = Math.exp(-clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.01 : 0.003));
      latest.current(zoomAt(l, l.z * by, at, W, H, most));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zooms, W, H, most]);

  const style = { aspectRatio: `${W} / ${H}` };
  if (!chart)
    return (
      <div className={cx('z-map z-grow', className)} style={style}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} aria-busy="true" />
      </div>
    );

  const view = (p: LatLon): Spot => {
    const c = onChart(chart, p);
    return { x: (c.x - lens.x) * lens.z, y: (c.y - lens.y) * lens.z };
  };
  const pick = (c: Spot) => onPick?.(offChart(chart, clamp(c.x, 0, W), clamp(c.y, 0, H)));

  const begin = (drag: boolean) => {
    const [a, b] = [...touches.current.values()];
    gesture.current = a
      ? {
          from: a,
          lens: now.current,
          gap: b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 0,
          mid: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a,
          drag: drag || !!b,
        }
      : null;
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button > 0) return;
    if (e.isPrimary) touches.current.clear();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    touches.current.set(e.pointerId, screen(e));
    begin(false);
  };
  const drag = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g || !touches.current.has(e.pointerId)) return;
    const p = screen(e);
    touches.current.set(e.pointerId, p);
    const [a, b] = [...touches.current.values()];
    if (b && g.gap) {
      if (!zooms) return;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = clamp((g.lens.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.gap, 1, most);
      const cx0 = g.lens.x + g.mid.x / g.lens.z;
      const cy0 = g.lens.y + g.mid.y / g.lens.z;
      look(hold({ z, x: cx0 - mid.x / z, y: cy0 - mid.y / z }, W, H, most));
      return;
    }
    const dx = p.x - g.from.x;
    const dy = p.y - g.from.y;
    if (!g.drag && Math.hypot(dx, dy) > (g.lens.z > 1 ? 12 : 24)) g.drag = true;
    if (g.drag && g.lens.z > 1)
      look(
        hold({ z: g.lens.z, x: g.lens.x - dx / g.lens.z, y: g.lens.y - dy / g.lens.z }, W, H, most),
      );
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!touches.current.delete(e.pointerId)) return;
    if (g && !g.drag && e.type === 'pointerup') {
      const p = screen(e);
      pick({ x: g.lens.x + p.x / g.lens.z, y: g.lens.y + p.y / g.lens.z });
    }
    begin(true);
  };

  const center = (): Spot => {
    const c = cursor && view(cursor);
    return c && c.x >= 0 && c.x <= W && c.y >= 0 && c.y <= H ? c : { x: W / 2, y: H / 2 };
  };
  const step = (by: number) => look(zoomAt(lens, lens.z * by, center(), W, H, most));

  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const way = ARROWS[e.key];
    if (way && onPick) {
      e.preventDefault();
      if (!cursor) {
        pick({ x: lens.x + W / 2 / lens.z, y: lens.y + H / 2 / lens.z });
        return;
      }
      const d = (e.shiftKey ? 4 : 16) / lens.z;
      const c = onChart(chart, cursor);
      const to = { x: clamp(c.x + way[0] * d, 0, W), y: clamp(c.y + way[1] * d, 0, H) };
      pick(to);
      const m = 30 / lens.z;
      const x = clamp(lens.x, to.x - W / lens.z + m, to.x - m);
      const y = clamp(lens.y, to.y - H / lens.z + m, to.y - m);
      if (x !== lens.x || y !== lens.y) look(hold({ ...lens, x, y }, W, H, most));
    } else if (zooms && (e.key === '+' || e.key === '=' || e.key === '-')) {
      e.preventDefault();
      step(e.key === '-' ? 1 / 1.6 : 1.6);
    }
  };

  const drawn = lines.map((l) => ({ ...l, spots: l.path.map(view) }));
  const placed = pins.map((p, i) => ({ p, i, ...view(p) }));
  const named = placed.filter(
    (q) => q.p.name && q.x >= -5 && q.x <= W + 5 && q.y >= -5 && q.y <= H + 5,
  );
  const names = place(
    named.map((q) => ({
      x: q.x,
      y: q.y,
      name: q.p.name!,
      gap: Math.max(15, (q.p.size ?? 0) + 7),
    })),
    drawn.flatMap((l) => along(l.spots)),
    W,
    H,
    // Names keep clear of the zoom buttons.
    zooms ? [{ x: W - 80, y: H - 140, w: 80, h: 140 }] : [],
  );
  const live = zooms || !!onPick;

  return (
    <div
      className={cx('z-map z-grow', className)}
      style={style}
      data-zoom={zooms || undefined}
      data-near={lens.z > 1.01 || undefined}
      data-pick={onPick ? true : undefined}
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role={onPick ? 'application' : 'img'}
        aria-label={label}
        tabIndex={onPick ? 0 : undefined}
        onPointerDown={live ? down : undefined}
        onPointerMove={live ? drag : undefined}
        onPointerUp={live ? up : undefined}
        onPointerCancel={live ? up : undefined}
        onKeyDown={live ? key : undefined}
      >
        <g transform={zooms ? `scale(${lens.z}) translate(${-lens.x} ${-lens.y})` : undefined}>
          <Ground chart={chart} />
          {areas?.map((a) => (
            <path
              key={a.id}
              className="z-map-area"
              d={a.d}
              fillRule="evenodd"
              data-tone={a.tone}
              data-empty={a.empty || undefined}
              data-kind={a.kind}
            />
          ))}
        </g>
        {drawn.map(
          (l, i) =>
            l.spots.length > 1 && (
              <polyline
                key={i}
                className={cx('z-map-line', l.className)}
                data-dashed={l.dashed || undefined}
                points={l.spots.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              />
            ),
        )}
        {placed
          .slice()
          .reverse()
          .map(({ p, i, x, y }) => (
            <g
              key={i}
              className={cx('z-map-pin', p.className)}
              data-kind={p.kind}
              data-shape={p.shape ?? 'dot'}
              data-tone={p.tone}
              data-faint={p.faint || undefined}
              transform={`translate(${x} ${y})`}
            >
              <Shape pin={p} />
              {p.mark !== undefined && <text y={5.5}>{p.mark}</text>}
            </g>
          ))}
        {named.map(({ p, i }, k) => (
          <text
            key={i}
            className="z-map-name"
            data-kind={p.kind}
            data-faint={p.faint || undefined}
            x={names[k].x}
            y={names[k].y}
          >
            {p.name}
          </text>
        ))}
      </svg>
      {zooms && (
        <div className="z-map-zoom">
          <button
            type="button"
            aria-label="Zoom in"
            disabled={lens.z >= most - 0.01}
            onClick={() => step(1.6)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M10 4v12M4 10h12" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={lens.z <= 1.01}
            onClick={() => step(1 / 1.6)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4 10h12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
