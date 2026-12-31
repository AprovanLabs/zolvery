import { useData } from 'zolvery';
import type { City } from './trip';

const W = 600;
const H = 440;
const FONT = 22;

type Chart = {
  west: number;
  north: number;
  kx: number;
  ky: number;
  land: string;
  lakes: string;
  lines: string;
};

export interface Pin {
  city: City;
  kind: 'start' | 'end' | 'stop' | 'best' | 'other';
  n?: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Puts each name on the side of its pin with the most room. */
type Spot = { x: number; y: number };

/** Small marks along a line, so names keep off it. */
function along(line: Spot[]): Box[] {
  const out: Box[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12);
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

function place(pins: (Spot & { name: string })[], lines: Box[]) {
  const taken: Box[] = pins.map((p) => ({ x: p.x - 12, y: p.y - 12, w: 24, h: 24 }));
  return pins.map((p) => {
    const w = p.name.length * FONT * 0.56;
    const h = FONT;
    const spots: Box[] = [
      { x: p.x + 15, y: p.y - h / 2, w, h },
      { x: p.x - 15 - w, y: p.y - h / 2, w, h },
      { x: p.x - w / 2, y: p.y - 15 - h, w, h },
      { x: p.x - w / 2, y: p.y + 15, w, h },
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

export function TripMap({
  region,
  label,
  pins,
  route,
  ideal,
}: {
  region: string;
  label: string;
  pins: Pin[];
  route: City[];
  ideal?: City[];
}) {
  const m = useData<Chart>(`maps/${region}`);
  if (!m)
    return (
      <div className="c-map z-grow">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} aria-busy="true" />
      </div>
    );
  const at = (c: City) => ({ x: (c.lon - m.west) * m.kx, y: (m.north - c.lat) * m.ky });
  const line = (cs: City[]) =>
    cs
      .map((c) => {
        const p = at(c);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');
  const placed = pins.map((p) => ({ ...p, ...at(p.city), name: p.city.name }));
  const names = place(placed, [...along(route.map(at)), ...along((ideal ?? []).map(at))]);
  return (
    <div className="c-map z-grow">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <path className="c-land" d={m.land} fillRule="evenodd" />
        {m.lines && <path className="c-lines" d={m.lines} />}
        {m.lakes && <path className="c-lake" d={m.lakes} />}
        {route.length > 1 && <polyline className="c-route" points={line(route)} />}
        {ideal && <polyline className="c-ideal" points={line(ideal)} />}
        {placed
          .map((p, i) => ({ ...p, i }))
          .reverse()
          .map((p) => (
            <g
              key={p.i}
              className="c-pin"
              data-kind={p.kind}
              transform={`translate(${p.x} ${p.y})`}
            >
              {p.kind === 'end' ? (
                <rect x={-9} y={-9} width={18} height={18} rx={3} />
              ) : (
                <circle r={p.kind === 'stop' ? 12 : p.kind === 'start' ? 10 : 7} />
              )}
              {p.kind === 'start' && <circle className="c-core" r={4} />}
              {p.n && <text y={5.5}>{p.n}</text>}
            </g>
          ))}
        {placed.map((p, i) => (
          <text key={i} className="c-name" data-kind={p.kind} x={names[i].x} y={names[i].y}>
            {p.name}
          </text>
        ))}
      </svg>
    </div>
  );
}
