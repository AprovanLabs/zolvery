import { type Ref, useMemo } from 'react';
import {
  distanceToPath,
  Figure,
  type FigureLayers,
  type FigureName,
  inPolygon,
  type LatLon,
  type MapChart,
  type Point,
  RegionMap,
  whim,
} from 'zolvery';
import {
  apart,
  type Landscape,
  nearestSpot,
  outline,
  PLACES,
  type PlaceKind,
  RIVER_WIDTH,
  riverLine,
  SIZE,
  type Spot,
} from './landscape';

const STONE = '#c9cfdc';
const ROOF = '#b9c4d6';
const PAPER = 'var(--z-paper)';
const LEAF = 'var(--z-leaf)';

interface Art {
  name?: FigureName;
  layers?: FigureLayers;
  color?: string;
  /** Width in map units. */
  size?: number;
}

const ART: Partial<Record<PlaceKind, Art>> = {
  peak: { name: 'mountain', size: 92 },
  tower: {
    color: STONE,
    size: 76,
    layers: [
      'bM16 44l2-26h12l2 26z',
      'bM13 12h22v7H13z',
      'pM12 12L24 2l12 10z',
      'kM21 44v-6a3 3 0 0 1 6 0v6z',
      'sM24 25v4',
    ],
  },
  castle: {
    color: STONE,
    size: 88,
    layers: [
      'sM24 12V2',
      'pM24 3h8l-2 3 2 3h-8z',
      'bM14 42V22h5v4h3v-4h4v4h3v-4h5v20z',
      'bM18 24V14h12v10',
      'bM5 42V16h11v26zM32 42V16h11v26z',
      'pM4 16l6.5-9 6.5 9zM31 16l6.5-9 6.5 9z',
      'kM19.5 42v-7a4.5 4.5 0 0 1 9 0v7z',
      'sM10.5 23v4M37.5 23v4',
    ],
  },
  cottage: {
    color: ROOF,
    layers: ['wM31 8h6v12h-6z', 'pM10 24h28v18H10z', 'bM5 26L24 9l19 17z', 'wM20 42V31h8v11z'],
  },
  barn: {
    color: 'var(--z-wood)',
    size: 74,
    layers: [
      'bM7 42V20l7-10 10-4 10 4 7 10v22z',
      'pM16 42V26h16v16z',
      'fM16 26l16 16M32 26L16 42',
      'pM21 14h6v6h-6z',
    ],
  },
  windmill: {
    color: PAPER,
    size: 84,
    layers: [
      'bM16 45l3-24h10l3 24z',
      'wM17 22a7 7 0 0 1 14 0z',
      'kM21.5 45v-6a2.5 2.5 0 0 1 5 0v6z',
      'sM9 5l30 30M39 5L9 35',
      'pM9 5l4-4 9 9-4 4zM39 5l4 4-9 9-4-4zM39 35l-4 4-9-9 4-4zM9 35l-4-4 9-9 4 4z',
      'kM24 17.5a2.5 2.5 0 1 0 .01 0z',
    ],
  },
  cave: {
    color: STONE,
    size: 78,
    layers: [
      'bM3 41c0-10 3-18 9-23 5-6 11-9 17-7 8 3 15 14 16 30z',
      'kM14 41c0-10 4-17 10-17s10 7 10 17z',
      'fM11 22l5 2M33 19l-2 5',
    ],
  },
  ruins: {
    color: STONE,
    size: 78,
    layers: [
      'bM8 40V16h9v24zM31 40V26l4-4 2 3 3-3v18zM20 40v-8l3-2 4 3v7z',
      'bM5 16v-6h22l-3 6z',
      'fM12.5 20v16M35.5 30v6',
      'bM4 40h40v4H4z',
    ],
  },
  stones: {
    color: STONE,
    size: 80,
    layers: [
      'bM3 42c0-8 1-14 4-16 3 1 5 8 5 16zM36 42c0-8 2-15 5-16 3 2 4 8 4 16z',
      'bM14 43l1-25h7l1 25zM26 43l1-25h7l1 25z',
      'bM11 18l2-8h23l2 8z',
    ],
  },
  tent: {
    color: PAPER,
    layers: ['sM24 12l-4-6M24 12l4-6', 'bM4 41L24 11l20 30z', 'kM17 41l7-16 7 16z'],
  },
  lighthouse: {
    color: ROOF,
    size: 80,
    layers: [
      'sM12 11l-8-3M12 14l-8 3M36 11l8-3M36 14l8 3',
      'pM16 45l3-26h10l3 26z',
      'bM18.3 25h11.4l.8 7H17.5z',
      'gM19 19v-9h10v9z',
      'bM17 10l7-7 7 7z',
      'sM16 19h16',
      'kM21.5 45v-5a2.5 2.5 0 0 1 5 0v5z',
    ],
  },
  beach: {
    color: ROOF,
    size: 74,
    layers: [
      'sM24 22l-3 20',
      'bM4 23C5 12 14 6 25 6s19 8 19 18c-4-4-9-4-13 0-4-4-10-4-14 0-4-4-9-4-13-1z',
      'fM25 6c-5 4-7 10-8 17M25 6c4 4 6 10 6 17',
      'wM28 44l3-5h12l-3 5z',
    ],
  },
  boat: { name: 'boat', color: PAPER, size: 70 },
  fish: { name: 'fish', color: PAPER, size: 58 },
  islet: {
    size: 76,
    layers: [
      'sM22 42c2-10 3-18 2-26',
      'lM24 16c-4-8-12-9-18-3 6-1 12 0 18 3z',
      'lM24 16c4-8 12-9 18-3-6-1-12 0-18 3z',
      'lM24 16c-7 0-13 5-13 12 3-5 8-9 13-12z',
      'lM24 16c7 0 13 5 13 12-3-5-8-9-13-12z',
      'lM24 16c-2-6 1-11 6-13-2 4-3 8-6 13z',
    ],
  },
  meadow: { name: 'flower', color: PAPER, size: 46 },
};

const pathOf = (pts: readonly Point[], close = true) =>
  `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${close ? 'Z' : ''}`;

const toChart = ([x, y]: Point): LatLon => ({ lon: x, lat: SIZE - y });
const clamp = (v: number) => Math.max(0, Math.min(SIZE, Math.round(v)));

function Drawn({ art, x = 0, y = 0, size }: { art: Art; x?: number; y?: number; size?: number }) {
  const s = (size ?? art.size ?? 68) * 1.15;
  return (
    <svg x={x - s / 2} y={y - s / 2} width={s} height={s} overflow="visible" aria-hidden="true">
      <Figure name={art.name} layers={art.layers} color={art.color} />
    </svg>
  );
}

const TREE: Art = { name: 'tree', color: LEAF };
const angle = ([x, y]: Point) => (Math.atan2(y, x) * 180) / Math.PI;
const ripple = (x: number, y: number) => `M${x - 14} ${y}q7-6 14 0t14 0`;

function Landmark({ spot }: { spot: Spot }) {
  const { kind, at, way } = spot;
  const art = ART[kind];
  let body = art ? <Drawn art={art} /> : null;
  if (kind === 'woods')
    body = (
      <>
        <ellipse className="h-grove" rx="66" ry="52" cy="8" />
        <Drawn art={TREE} x={-8} y={-24} size={54} />
        <Drawn art={TREE} x={26} y={-8} size={50} />
        <Drawn art={TREE} x={-30} y={6} size={52} />
        <Drawn art={TREE} x={6} y={22} size={56} />
      </>
    );
  else if (kind === 'meadow')
    body = (
      <>
        <ellipse className="h-meadow" rx="60" ry="44" cy="6" />
        <Drawn art={ART.meadow!} x={-24} y={-4} />
        <Drawn art={ART.meadow!} x={22} y={-12} size={40} />
        <Drawn art={ART.meadow!} x={4} y={20} size={42} />
      </>
    );
  else if (kind === 'fish')
    body = (
      <>
        <path className="h-ripple" d={`${ripple(-6, 32)}${ripple(18, -26)}`} />
        {body}
      </>
    );
  else if (kind === 'lake')
    body = (
      <>
        <path className="h-ripple" d={`${ripple(-22, -18)}${ripple(20, 4)}${ripple(-12, 26)}`} />
        <path className="h-pad" d="M30 -24l14-6a15 12 0 1 0 1 10z" />
      </>
    );
  else if (kind === 'dock')
    body = (
      <g transform={`rotate(${angle(way ?? [0, 1])})`} className="h-planks">
        <path d="M-6 -13H74V13H-6z" />
        <path className="h-grain" d="M10 -13v26M26 -13v26M42 -13v26M58 -13v26" />
        <circle cx="74" cy="-13" r="5" />
        <circle cx="74" cy="13" r="5" />
      </g>
    );
  else if (kind === 'bridge')
    body = (
      <g transform={`rotate(${angle(way ?? [1, 0])})`} className="h-planks">
        <path d="M-40 -16H40V16H-40z" />
        <path className="h-grain" d="M-24 -16v32M-12 -16v32M0 -16v32M12 -16v32M24 -16v32" />
        <path className="h-rail" d="M-46 -17H46M-46 17H46" />
        <circle cx="-40" cy="-17" r="5" />
        <circle cx="-40" cy="17" r="5" />
        <circle cx="40" cy="-17" r="5" />
        <circle cx="40" cy="17" r="5" />
      </g>
    );
  return (
    <g transform={`translate(${at[0]} ${at[1]})`} data-place={kind}>
      {body}
    </g>
  );
}

const landOf = (m: Landscape) =>
  m.land.length
    ? m.land.map((c) => pathOf(outline(c))).join('')
    : `M-10 -10H${SIZE + 10}V${SIZE + 10}H-10Z`;

/** Faint tufts of grass and ripples in the open spaces. */
function texture(m: Landscape) {
  const land = m.land.map((c) => outline(c, 2));
  const lakes = m.lakes.map((c) => outline(c, 2));
  const river = m.river.length ? riverLine(m.river, 2) : [];
  const seed = m.spots[0]?.at[0] ?? 0;
  let grass = '';
  let water = '';
  for (let i = 0; i < 36; i++) {
    const p: Point = [
      Math.round(50 + (i % 6) * 100 + (whim(seed, i) - 0.5) * 60),
      Math.round(50 + Math.floor(i / 6) * 100 + (whim(seed, i, 1) - 0.5) * 60),
    ];
    if (whim(seed, i, 2) < 0.6 || nearestSpot(m, p, 95)) continue;
    if ([...land, ...lakes].some((o) => distanceToPath(p, o) < 30)) continue;
    if (river.length && distanceToPath(p, river, false) < 45) continue;
    const inside = (o: Point[]) => inPolygon(o, p[0], p[1]);
    if ((!land.length || land.some(inside)) && !lakes.some(inside))
      grass += `M${p[0] - 9} ${p[1] - 6}l5 10M${p[0]} ${p[1] - 10}v14M${p[0] + 9} ${p[1] - 6}l-5 10`;
    else water += ripple(p[0], p[1]);
  }
  return { grass, water };
}

function Ground({ map }: { map: Landscape }) {
  const river = map.river.length ? pathOf(riverLine(map.river), false) : '';
  const spots = map.spots.slice().sort((a, b) => a.at[1] - b.at[1]);
  const { grass, water } = useMemo(() => texture(map), [map]);
  const beach = spots.find((s) => s.kind === 'beach');
  return (
    <svg className="h-layer" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
      {beach && (
        <>
          <clipPath id="h-land">
            <path d={landOf(map)} />
          </clipPath>
          <circle
            className="h-sand"
            cx={beach.at[0]}
            cy={beach.at[1]}
            r="62"
            clipPath="url(#h-land)"
          />
        </>
      )}
      <path className="h-grass" d={grass} />
      <path className="h-ripple h-faint" d={water} />
      {river && (
        <>
          <path className="h-bank" d={river} strokeWidth={RIVER_WIDTH + 6} />
          <path className="h-river" d={river} strokeWidth={RIVER_WIDTH} />
        </>
      )}
      {spots.map((s) => (
        <Landmark key={s.kind} spot={s} />
      ))}
    </svg>
  );
}

/** Eases pins that sit on top of each other apart, so each can be seen. */
function loosen(pins: readonly Point[]): Point[] {
  const out = pins.map((p): Point => [p[0], p[1]]);
  for (let pass = 0; pass < 6; pass++)
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        let d = apart(a, b);
        if (d >= 26) continue;
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        if (d < 1) {
          dx = Math.cos(j * 2.4);
          dy = Math.sin(j * 2.4);
          d = 1;
        }
        const push = (26 - d) / 2 / d;
        a[0] -= dx * push;
        a[1] -= dy * push;
        b[0] += dx * push;
        b[1] += dy * push;
      }
  return out;
}

/** Joins every pin to the rest by the shortest links. */
function links(pins: readonly Point[]): string {
  const joined = pins.slice(0, 1);
  const left = pins.slice(1);
  let d = '';
  while (left.length) {
    let best = Infinity;
    let from = joined[0];
    let k = 0;
    for (const a of joined)
      left.forEach((b, i) => {
        const e = apart(a, b);
        if (e < best) [best, from, k] = [e, a, i];
      });
    const [to] = left.splice(k, 1);
    joined.push(to);
    d += `M${from[0]} ${from[1]}L${to[0]} ${to[1]}`;
  }
  return d;
}

/** Leans a pin near an edge inward so its head stays on the map. */
function lean([x, y]: Point) {
  const inward = x < SIZE / 2 ? 1 : -1;
  if (y < 58) return inward * (y < 24 ? 130 : 90);
  if (x < 22) return 30;
  if (x > SIZE - 22) return -30;
  return 0;
}

function Pin({ at, own, order = 0 }: { at: Point; own?: boolean; order?: number }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(${lean(at)})`}>
      <g
        className="h-pin z-rise"
        data-own={own || undefined}
        style={{ animationDelay: `${order * 70}ms` }}
      >
        <ellipse className="h-shadow" rx="9" ry="4" />
        <path d="M0 0C-7-12-18-23-18-35a18 18 0 0 1 36 0C18-23 7-12 0 0z" />
        <circle cy="-35" r="7" />
      </g>
    </g>
  );
}

/** A landscape to pin. `pins` are everyone's revealed pins, `own` the viewer's. */
export function HunchMap({
  map,
  scene,
  pins,
  own,
  onPick,
  label,
  ref,
}: {
  map: Landscape;
  scene: number;
  pins?: readonly Point[];
  own?: Point | null;
  onPick?: (at: Point) => void;
  label: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const id = JSON.stringify(map);
  const kept = useMemo(() => map, [id]);
  const chart = useMemo<MapChart>(
    () => ({
      west: 0,
      north: SIZE,
      kx: 1,
      ky: 1,
      width: SIZE,
      height: SIZE,
      land: landOf(kept),
      lakes: kept.lakes.map((c) => pathOf(outline(c))).join(''),
    }),
    [kept],
  );
  const places = kept.spots
    .map((s) => PLACES[s.kind].name)
    .sort()
    .join(', ');
  const shown = pins ? loosen(pins) : [];
  return (
    <div className="h-map" ref={ref} data-shown={pins ? true : undefined}>
      <RegionMap
        chart={chart}
        label={`${label} Places: ${places}.`}
        cursor={own ? toChart(own) : null}
        onPick={onPick && ((p) => onPick([clamp(p.lon), clamp(SIZE - p.lat)]))}
      />
      <div className="h-over">
        <Ground map={kept} />
        <svg
          key={`${scene}:${!!pins}`}
          className="h-layer"
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          aria-hidden="true"
        >
          {shown.length > 1 && <path className="h-links z-rise" d={links(shown)} />}
          {shown
            .map((p, i) => ({ p, i }))
            .sort((a, b) => a.p[1] - b.p[1])
            .map(({ p, i }) => (
              <Pin key={i} at={p} order={i} own={!!own && apart(own, pins![i]) === 0} />
            ))}
          {!pins && own && <Pin key={`${own[0]},${own[1]}`} at={own} own />}
        </svg>
      </div>
    </div>
  );
}
